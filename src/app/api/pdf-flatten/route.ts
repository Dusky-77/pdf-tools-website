import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";

/**
 * PDF Flattener using scripts/flattener.py.
 * Supports:
 * - mode: "outlines" (Ghostscript PDF 1.7 writer, vector text outlines,
 *   preserving embedded images and transparency soft masks)
 * - mode: "raster" (pdftoppm / Ghostscript + Pillow at chosen DPI & optional pages)
 */
export async function POST(req: NextRequest) {
  let workDir: string | null = null;
  try {
    const form = await req.formData();
    const file = form.get("file");
    const modeRaw = form.get("mode");
    const mode = modeRaw === "raster" ? "raster" : "outlines";

    const dpiRaw = Number(form.get("dpi") ?? 300);
    const dpi = Number.isFinite(dpiRaw)
      ? Math.min(600, Math.max(72, Math.round(dpiRaw)))
      : 300;

    const pagesRaw = String(form.get("pages") ?? "").trim();
    if (pagesRaw && !/^\d+(-\d+)?$/.test(pagesRaw)) {
      return NextResponse.json(
        { error: "Invalid page range. Use a single page (e.g. 2) or range (e.g. 1-3)." },
        { status: 400 }
      );
    }

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "Missing PDF file" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "The PDF is empty" }, { status: 400 });
    }
    if (file.size > 100 * 1024 * 1024) {
      return NextResponse.json(
        { error: "PDF files must be 100 MB or smaller" },
        { status: 413 }
      );
    }

    const name = (file as File).name || "document.pdf";
    if (!name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { error: "Only PDF files are supported" },
        { status: 400 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-flatten-"));
    const safeName = name.replace(/[\x00-\x1f<>:"/\\|?*]/g, "_");
    const inputPath = path.join(workDir, safeName);
    const base = safeName.replace(/\.pdf$/i, "") || "document";
    const outName = `${base}_${mode}.pdf`;
    const outputPath = path.join(workDir, outName);

    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(inputPath, buf);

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

    return new NextResponse(new Uint8Array(outBuf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${outName}"`,
        "X-Output-Filename": outName,
        "X-Input-Bytes": String(buf.length),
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
