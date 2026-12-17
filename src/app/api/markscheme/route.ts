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
 * Cambridge Markscheme Guideline Extractor.
 *
 * Accepts either a multipart upload (`file`) or JSON `{ blobUrl, name }` where
 * the PDF was uploaded directly to Vercel Blob (bypasses Vercel's 4.5 MB
 * request-body limit). Returns the structured extraction produced by
 * scripts/ms_extractor.py (PyMuPDF). Non-Cambridge PDFs are rejected with
 * `code: "NOT_CAMBRIDGE"`.
 */

const MAX_BYTES = 200 * 1024 * 1024;
const PYTHON_TIMEOUT_MS = 240_000;

export async function POST(req: NextRequest) {
  let workDir: string | null = null;
  let input: PdfRequestInput | null = null;
  try {
    try {
      input = await readPdfRequest(req, MAX_BYTES, "200 MB");
    } catch (error) {
      if (error instanceof PdfInputError) {
        return NextResponse.json(
          { ok: false, code: error.code, error: error.message },
          { status: error.status }
        );
      }
      throw error;
    }

    const { name, buffer, fields } = input;
    const fileName = fields.name || name;

    const scriptPath = path.join(process.cwd(), "scripts", "ms_extractor.py");
    try {
      await fs.access(scriptPath);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          code: "SCRIPT_MISSING",
          error: "Extractor script missing (scripts/ms_extractor.py).",
        },
        { status: 500 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "ms-extract-"));
    const pdfPath = path.join(workDir, name);
    await fs.writeFile(pdfPath, buffer);

    const { stdout, stderr, timedOut } = await runPython(
      [scriptPath, pdfPath, fileName],
      PYTHON_TIMEOUT_MS
    );

    if (timedOut) {
      return NextResponse.json(
        {
          ok: false,
          code: "TIMEOUT",
          error: "Extraction timed out. The PDF may be unusually large or complex.",
          fileName,
        },
        { status: 504 }
      );
    }

    const parsed = parseJsonFromStdout(stdout);
    if (!parsed) {
      const missingPyMuPDF = /No module named ['"]?pymupdf|No module named ['"]?fitz/i.test(
        stderr || stdout
      );
      return NextResponse.json(
        {
          ok: false,
          code: missingPyMuPDF ? "PYMUPDF_MISSING" : "EXTRACTOR_FAILED",
          error: missingPyMuPDF
            ? "PyMuPDF is not installed for the Python interpreter used by this app. Run: pip install pymupdf"
            : "Extractor failed to return a result.",
          detail: (stderr || stdout || "").slice(0, 800),
          fileName,
        },
        { status: 500 }
      );
    }

    if (!parsed.ok) {
      const codeStr = typeof parsed.code === "string" ? parsed.code : "EXTRACTION_FAILED";
      // 422 for documents that are readable but not acceptable Cambridge mark schemes
      const status =
        codeStr === "NOT_CAMBRIDGE" || codeStr === "NO_QUESTIONS" ? 422 : 500;
      return NextResponse.json(parsed, { status });
    }

    // Stream the JSON so large multi-paper bundles are not cut off by
    // Vercel's 4.5 MB non-streamed response limit.
    return streamJson(parsed, {
      status: 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (e) {
    console.error("[api/markscheme]", e);
    return NextResponse.json(
      {
        ok: false,
        code: "SERVER_ERROR",
        error: e instanceof Error ? e.message : "Server error",
      },
      { status: 500 }
    );
  } finally {
    await deletePdfBlob(input?.blobUrl);
    if (workDir) {
      fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** Python may print harmless diagnostics before the JSON payload; grab the JSON object. */
function parseJsonFromStdout(stdout: string): Record<string, unknown> | null {
  const text = (stdout || "").trim();
  if (!text) return null;
  try {
    const direct = JSON.parse(text);
    if (direct && typeof direct === "object") return direct as Record<string, unknown>;
  } catch {
    // fall through to substring extraction
  }
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const sliced = text.slice(start, end + 1);
    const obj = JSON.parse(sliced);
    if (obj && typeof obj === "object") return obj as Record<string, unknown>;
  } catch {
    return null;
  }
  return null;
}

function runPython(
  args: string[],
  timeoutMs: number
): Promise<{ code: number | null; stdout: string; stderr: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const tryCmds =
      process.platform === "win32"
        ? ["python", "py", "python3"]
        : ["python3", "python"];
    let idx = 0;
    let settled = false;

    const finish = (r: { code: number | null; stdout: string; stderr: string; timedOut: boolean }) => {
      if (settled) return;
      settled = true;
      resolve(r);
    };

    const attempt = () => {
      if (idx >= tryCmds.length) {
        finish({ code: 1, stdout: "", stderr: "Python not found on PATH.", timedOut: false });
        return;
      }
      const cmd = tryCmds[idx++];
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let child;
      try {
        child = spawn(cmd, args, {
          env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
          windowsHide: true,
        });
      } catch {
        attempt();
        return;
      }
      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        finish({ code: null, stdout, stderr, timedOut: true });
      }, timeoutMs);

      child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
      child.stderr.on("data", (d) => (stderr += d.toString("utf8")));

      // If the interpreter could not be launched at all, try the next candidate.
      child.on("error", () => {
        clearTimeout(timer);
        if (!stdout && !stderr && !timedOut) {
          attempt();
        }
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) return;
        const missingModule = /No module named ['"]?(pymupdf|fitz)['"]?/i.test(stderr);
        // If this interpreter exists but lacks PyMuPDF, try the next candidate
        // before giving up (another Python install may have it).
        if (code !== 0 && missingModule && idx < tryCmds.length) {
          attempt();
          return;
        }
        finish({ code, stdout, stderr, timedOut: false });
      });
    };
    attempt();
  });
}
