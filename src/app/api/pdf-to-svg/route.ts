import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { streamJson } from "@/lib/http-stream";
import {
  deletePdfBlob,
  PdfInputError,
  readPdfRequest,
  type PdfRequestInput,
} from "@/lib/server-pdf-input";

/**
 * PDF -> SVG using scripts/ptos.py (PyMuPDF).
 * Accepts a multipart `file` or JSON `{ blobUrl, name, textAsPath }`.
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
    const textAsPath = fields.textAsPath === "true" || fields.textAsPath === "1";

    const scriptPath = path.join(process.cwd(), "scripts", "ptos.py");
    try {
      await fs.access(scriptPath);
    } catch {
      return NextResponse.json(
        { error: "Converter script missing (scripts/ptos.py)." },
        { status: 500 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-svg-"));
    const pdfPath = path.join(workDir, name);
    await fs.writeFile(pdfPath, buffer);

    const args = [scriptPath, workDir];
    if (textAsPath) args.push("--paths");

    const { code, stdout, stderr } = await runPython(args);
    if (code !== 0) {
      const msg = (stderr || stdout || "Python converter failed").slice(0, 800);
      return NextResponse.json(
        { error: "Conversion failed", detail: msg },
        { status: 500 }
      );
    }

    const files = await fs.readdir(workDir);
    const svgs = files
      .filter((f) => f.toLowerCase().endsWith(".svg"))
      .sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
      );
    if (svgs.length === 0) {
      return NextResponse.json(
        { error: "No SVG files produced", detail: stdout.slice(0, 800) },
        { status: 500 }
      );
    }

    const pages: { name: string; svg: string }[] = [];
    for (const f of svgs) {
      const svg = await fs.readFile(path.join(workDir, f), "utf-8");
      pages.push({ name: f, svg });
    }

    // Stream the JSON response so large page sets are not cut off by
    // Vercel's 4.5 MB non-streamed response limit.
    return streamJson({ pages, textAsPath }, { status: 200 });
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
