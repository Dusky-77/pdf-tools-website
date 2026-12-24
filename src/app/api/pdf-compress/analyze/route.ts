import { NextRequest, NextResponse } from "next/server";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import {
  deletePdfBlob,
  PdfInputError,
  readPdfRequest,
  type PdfRequestInput,
} from "@/lib/server-pdf-input";
import { parseJsonFromStdout, runPython } from "@/lib/run-python";

/**
 * Sampled PDF structure analysis for Compress PDF auto-recommendations.
 *
 * Accepts the same multipart `file` / JSON `{ blobUrl, name }` shapes as the
 * compressor. Returns `{ ok: true, analysis }` where `analysis` includes
 * page/text/image statistics and `recommended_profile` (null when encrypted).
 * Never returns PDF bytes and never modifies the uploaded file.
 */

const MAX_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 60_000;

type JsonResult =
  | { ok: true; analysis: Record<string, unknown> }
  | { ok: false; code?: string; error?: string; detail?: string };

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

    const script = path.join(process.cwd(), "scripts", "analyze_pdf.py");
    try {
      await fs.access(script);
    } catch {
      return NextResponse.json(
        { ok: false, code: "SCRIPT_MISSING", error: "Analyzer script missing (scripts/analyze_pdf.py)." },
        { status: 500 }
      );
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-analyze-"));
    const inputPath = path.join(workDir, input.name);
    await fs.writeFile(inputPath, input.buffer);

    const { code, stdout, stderr, timedOut } = await runPython([script, inputPath], TIMEOUT_MS);
    if (timedOut) {
      return NextResponse.json(
        {
          ok: false,
          code: "ANALYSIS_TIMEOUT",
          error: "Analysis timed out. Balanced will be used as a safe default.",
        },
        { status: 504 }
      );
    }

    const parsed = parseJsonFromStdout<JsonResult>(stdout);
    if (!parsed) {
      const missing = /No module named ['"]?pymupdf['"]?/i.exec(stderr || stdout);
      console.error("[api/pdf-compress/analyze]", code, stderr.slice(0, 800));
      return NextResponse.json(
        {
          ok: false,
          code: missing ? "PYTHON_DEP_MISSING" : "ANALYSIS_FAILED",
          error: missing
            ? "Python dependency missing (pymupdf). Run: pip install -r requirements.txt"
            : "Analyzer failed to return a result.",
          detail: (stderr || stdout || "").slice(0, 500),
        },
        { status: 500 }
      );
    }

    if (!parsed.ok) {
      const errCode = parsed.code || "ANALYSIS_FAILED";
      const userError = ["BAD_PDF", "EMPTY_FILE", "ENCRYPTED", "INVALID_INPUT", "NOT_PDF"].includes(
        errCode
      );
      return NextResponse.json(
        {
          ok: false,
          code: errCode,
          error: parsed.error || "Could not analyze this PDF.",
          ...(parsed.detail ? { detail: parsed.detail } : {}),
        },
        { status: userError ? 422 : 500 }
      );
    }

    return NextResponse.json(
      { ok: true, analysis: parsed.analysis },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("[api/pdf-compress/analyze]", error);
    return NextResponse.json(
      {
        ok: false,
        code: "SERVER_ERROR",
        error: error instanceof Error ? error.message : "Server error",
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
