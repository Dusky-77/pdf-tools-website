import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { streamBinary } from "@/lib/http-stream";
import {
  deletePdfBlob,
  PdfInputError,
  readPdfRequest,
  type PdfRequestInput,
} from "@/lib/server-pdf-input";

/**
 * PDF Flattener using scripts/flattener.py.
 * Supports:
 * - mode: "outlines" (Ghostscript PDF 1.7 writer, vector text outlines,
 *   preserving embedded images and transparency soft masks)
 * - mode: "raster" (pdftoppm / Ghostscript + Pillow at chosen DPI & optional pages)
 *
 * Accepts a multipart `file` or JSON `{ blobUrl, name, mode, dpi, pages }`.
 */
export async function POST(req: NextRequest) {
  let workDir: string | null = null;
  let input: PdfRequestInput | null = null;
  try {
    try {
      input = await readPdfRequest(req, 200 * 1024 * 1024, "200 MB");
    } catch (error) {
      if (error instanceof PdfInputError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: error.status }
        );
      }
      throw error;
    }

    const { name, buffer, fields } = input;
    const mode = fields.mode === "raster" ? "raster" : "outlines";

    const dpiRaw = Number(fields.dpi ?? 300);
    const dpi = Number.isFinite(dpiRaw)
      ? Math.min(600, Math.max(72, Math.round(dpiRaw)))
      : 300;

    const pagesRaw = String(fields.pages ?? "").trim();
    if (pagesRaw && !/^\d+(-\d+)?$/.test(pagesRaw)) {
      return NextResponse.json(
        { error: "Invalid page range. Use a single page (e.g. 2) or range (e.g. 1-3)." },
        { status: 400 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-flatten-"));
    const inputPath = path.join(workDir, name);
    const base = name.replace(/\.pdf$/i, "") || "document";
    const outName = `${base}_${mode}.pdf`;
    const outputPath = path.join(workDir, outName);

    await fs.writeFile(inputPath, buffer);

    const scriptPath = path.join(process.cwd(), "scripts", "flattener.py");
    try {
      await fs.access(scriptPath);
    } catch {
      return NextResponse.json(
        { error: "Flattener script missing (scripts/flattener.py)." },
        { status: 500 }
      );
    }

    const args = [scriptPath, inputPath, "-o", outputPath, "--mode", mode];
    if (mode === "raster") {
      args.push("--dpi", String(dpi));
      if (pagesRaw) {
        args.push("--pages", pagesRaw);
      }
    }

    const { code, stdout, stderr } = await runPython(args);
    if (code !== 0) {
      const msg = (stderr || stdout || "Python flattener failed").slice(0, 1000);
      return NextResponse.json(
        { error: "Flattening failed", detail: msg },
        { status: 500 }
      );
    }

    let outBuf: Buffer;
    try {
      outBuf = await fs.readFile(outputPath);
    } catch {
      return NextResponse.json(
        { error: "Flattened PDF was not produced", detail: stdout.slice(0, 500) },
        { status: 500 }
      );
    }

    if (outBuf.length === 0) {
      return NextResponse.json(
        { error: "Flattened PDF is empty" },
        { status: 500 }
      );
    }

    // Stream the PDF so large outputs are not cut off by Vercel's 4.5 MB
    // non-streamed response limit.
    return streamBinary(new Uint8Array(outBuf), "application/pdf", {
      status: 200,
      headers: {
        "Content-Disposition": `attachment; filename="${outName}"`,
        "X-Output-Filename": outName,
        "X-Input-Bytes": String(buffer.length),
        "X-Output-Bytes": String(outBuf.length),
      },
    });
  } catch (e) {
    console.error(e);
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Server error" },
      { status: 500 }
    );
  } finally {
    await deletePdfBlob(input?.blobUrl);
    if (workDir) {
      fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

function runPython(
  args: string[]
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const tryCmds =
      process.platform === "win32"
        ? ["python", "py", "python3"]
        : ["python3", "python"];
    let idx = 0;

    const attempt = () => {
      if (idx >= tryCmds.length) {
        resolve({
          code: 1,
          stdout: "",
          stderr: "Python not found on PATH.",
        });
        return;
      }
      const cmd = tryCmds[idx++];
      const child = spawn(cmd, args, { env: process.env });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => (stdout += d.toString()));
      child.stderr.on("data", (d) => (stderr += d.toString()));
      child.on("error", () => attempt());
      child.on("close", (code) => {
        resolve({ code, stdout, stderr });
      });
    };
    attempt();
  });
}
