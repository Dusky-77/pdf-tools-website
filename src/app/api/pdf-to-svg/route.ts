import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";

/**
 * PDF → SVG using scripts/ptos.py (PyMuPDF).
 * Same logic as the original CLI including --paths.
 * Do not export `runtime` / `maxDuration` when cacheComponents is enabled (Next 16).
 */
export async function POST(req: NextRequest) {
  let workDir: string | null = null;
  try {
    const form = await req.formData();
    const file = form.get("file");
    const textAsPath =
      form.get("textAsPath") === "true" || form.get("textAsPath") === "1";

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: "Missing PDF file" }, { status: 400 });
    }

    const name = (file as File).name || "document.pdf";
    if (!name.toLowerCase().endsWith(".pdf")) {
      return NextResponse.json(
        { error: "Only PDF files are supported" },
        { status: 400 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-svg-"));
    const safeName = name.replace(/[<>:"/\\|?*]/g, "_");
    const pdfPath = path.join(workDir, safeName);
    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(pdfPath, buf);

    const scriptPath = path.join(process.cwd(), "scripts", "ptos.py");
    try {
      await fs.access(scriptPath);
    } catch {
      return NextResponse.json(
        { error: "Converter script missing (scripts/ptos.py)." },
        { status: 500 }
      );
    }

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
        { error: "No SVG files produced", detail: stdout },
        { status: 500 }
      );
    }

    const pages: { name: string; svg: string }[] = [];
    for (const f of svgs) {
      const svg = await fs.readFile(path.join(workDir, f), "utf-8");
      pages.push({ name: f, svg });
    }

    return NextResponse.json({ pages, textAsPath });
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
        if (code === 0 || idx >= tryCmds.length) {
          resolve({ code, stdout, stderr });
        } else {
          resolve({ code, stdout, stderr });
        }
      });
    };
    attempt();
  });
}