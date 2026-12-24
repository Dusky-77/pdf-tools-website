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
 * PDF Compressor using scripts/shrink_pdf.py (ported pdfshrink engine:
 * pikepdf/qpdf structural optimization + Pillow image recompression +
 * optional Ghostscript pdfwrite profiles).
 *
 * Accepts multipart `file` or JSON `{ blobUrl, name, ...fields }`.
 * Returns the compressed PDF stream plus size/profile headers. If compression
 * would not make the file smaller, the original PDF is returned with
 * `X-Reverted: true` so the UI can show that the original was kept.
 */

const MAX_BYTES = 200 * 1024 * 1024;
const TIMEOUT_MS = 300_000;
const PROFILES = new Set(["lossless", "balanced", "aggressive", "screen", "printer"]);
const PAGE_SPEC_RE = /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*$/;

type JsonResult =
  | { ok: true; summary: Record<string, unknown> }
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

    const { name, buffer, fields } = input;

    const profile = (fields.profile || "balanced").trim().toLowerCase();
    if (!PROFILES.has(profile)) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_PROFILE",
          error: `Unknown profile "${profile}". Choose lossless, balanced, aggressive, screen or printer.`,
        },
        { status: 400 }
      );
    }

    const args = [
      path.join(process.cwd(), "scripts", "shrink_pdf.py"),
      "",
      "-o",
      "",
      "--profile",
      profile,
      "--json",
    ];

    try {
      await fs.access(args[0]);
    } catch {
      return NextResponse.json(
        { ok: false, code: "SCRIPT_MISSING", error: "Compressor script missing (scripts/shrink_pdf.py)." },
        { status: 500 }
      );
    }

    const jpegRaw = fields.jpegQuality ?? fields["jpeg-quality"] ?? "";
    if (jpegRaw !== "") {
      const n = Number(jpegRaw);
      if (!Number.isInteger(n) || n < 1 || n > 100) {
        return NextResponse.json(
          { ok: false, code: "INVALID_QUALITY", error: "JPEG quality must be a whole number between 1 and 100." },
          { status: 400 }
        );
      }
      args.push("--jpeg-quality", String(n));
    }

    const dpiRaw = fields.maxDpi ?? fields.max_image_dpi ?? "";
    if (dpiRaw !== "") {
      const n = Number(dpiRaw);
      if (!Number.isInteger(n) || n < 24 || n > 1200) {
        return NextResponse.json(
          { ok: false, code: "INVALID_DPI", error: "Max DPI must be a whole number between 24 and 1200." },
          { status: 400 }
        );
      }
      args.push("--max-dpi", String(n));
    }

    const parseBoolField = (key: string, label: string): boolean | null => {
      const raw = fields[key];
      if (raw === undefined || raw === "") return null;
      const v = String(raw).trim().toLowerCase();
      if (["true", "1", "on", "yes"].includes(v)) return true;
      if (["false", "0", "off", "no"].includes(v)) return false;
      throw new PdfInputError(`${label} must be true or false.`, 400, "INVALID_OPTION");
    };

    let grayscale: boolean | null = null;
    let stripMetadata: boolean | null = null;
    let stripAttachments: boolean | null = null;
    let linearize: boolean | null = null;
    try {
      grayscale = parseBoolField("grayscale", "grayscale");
      stripMetadata = parseBoolField("stripMetadata", "stripMetadata");
      stripAttachments = parseBoolField("stripAttachments", "stripAttachments");
      linearize = parseBoolField("linearize", "linearize");
    } catch (error) {
      if (error instanceof PdfInputError) {
        return NextResponse.json(
          { ok: false, code: error.code, error: error.message },
          { status: error.status }
        );
      }
      throw error;
    }

    if (grayscale) args.push("--grayscale");
    if (stripMetadata === true) args.push("--strip-metadata");
    if (stripMetadata === false) args.push("--no-strip-metadata");
    if (stripAttachments === true) args.push("--strip-attachments");
    if (stripAttachments === false) args.push("--no-strip-attachments");
    if (linearize === true) args.push("--linearize");
    if (linearize === false) args.push("--no-linearize");

    const pagesRaw = (fields.pages || "").trim();
    if (pagesRaw) {
      if (!PAGE_SPEC_RE.test(pagesRaw)) {
        return NextResponse.json(
          {
            ok: false,
            code: "INVALID_PAGES",
            error: "Invalid page range. Use e.g. 2, 1-3 or 1-2,4.",
          },
          { status: 400 }
        );
      }
      args.push("--pages", pagesRaw);
    }

    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-shrink-"));
    const inputPath = path.join(workDir, name);
    const base = name.replace(/\.pdf$/i, "") || "document";
    const outName = `${base}_shrunk.pdf`;
    const outputPath = path.join(workDir, outName);
    await fs.writeFile(inputPath, buffer);

    args[1] = inputPath;
    args[3] = outputPath;

    const { code, stdout, stderr, timedOut } = await runPython(args, TIMEOUT_MS);

    if (timedOut) {
      return NextResponse.json(
        {
          ok: false,
          code: "TIMEOUT",
          error: "Compression timed out. Try a smaller file or a lighter profile.",
        },
        { status: 504 }
      );
    }

    const parsed = parseJsonFromStdout<JsonResult>(stdout);
    if (!parsed) {
      const missing = /No module named ['"]?(pikepdf|PIL)['"]?/i.exec(stderr || stdout);
      const msg = missing
        ? `Python dependency missing (${missing[1]}). Run: pip install -r requirements.txt`
        : "Compressor failed to return a result.";
      console.error("[api/pdf-compress]", code, stderr.slice(0, 1000));
      return NextResponse.json(
        {
          ok: false,
          code: missing ? "PYTHON_DEP_MISSING" : "COMPRESSOR_FAILED",
          error: msg,
          detail: (stderr || stdout || "").slice(0, 800),
        },
        { status: 500 }
      );
    }

    if (!parsed.ok) {
      const errCode = parsed.code || "COMPRESS_FAILED";
      const userError =
        errCode === "BAD_PDF" ||
        errCode === "ENCRYPTED" ||
        errCode === "INVALID_INPUT" ||
        errCode === "INVALID_PROFILE" ||
        errCode === "INVALID_QUALITY" ||
        errCode === "INVALID_DPI" ||
        errCode === "INVALID_PAGES";
      const status = userError ? 422 : 500;
      return NextResponse.json(
        {
          ok: false,
          code: errCode,
          error: parsed.error || "Compression failed",
          ...(parsed.detail ? { detail: parsed.detail } : {}),
        },
        { status }
      );
    }

    let outBuf: Buffer;
    try {
      outBuf = await fs.readFile(outputPath);
    } catch {
      return NextResponse.json(
        { ok: false, code: "OUTPUT_MISSING", error: "Compressed PDF was not produced." },
        { status: 500 }
      );
    }
    if (outBuf.length === 0) {
      return NextResponse.json(
        { ok: false, code: "OUTPUT_EMPTY", error: "Compressed PDF is empty." },
        { status: 500 }
      );
    }

    const summary = parsed.summary || {};
    const outBytes = Number(summary.output_bytes ?? outBuf.length);
    const inBytes = Number(summary.input_bytes ?? buffer.length);
    const ratio = Number(summary.ratio ?? (inBytes ? outBytes / inBytes : 1));
    const reverted = Boolean(summary.reverted);
    const gsUsed = Boolean(summary.gs_used);
    const imagesTouched = Number(summary.images_touched ?? 0);
    const pages = Number(summary.pages ?? 0);

    const headerName = outName.replace(/[^\x20-\x7E]/g, "_");
    const disposition = `attachment; filename="${headerName.replace(/["\\]/g, "_")}"; filename*=UTF-8''${encodeURIComponent(outName)}`;

    return streamBinary(new Uint8Array(outBuf), "application/pdf", {
      status: 200,
      headers: {
        "Content-Disposition": disposition,
        "Cache-Control": "no-store",
        "X-Output-Filename": headerName,
        "X-Profile": profile,
        "X-Input-Bytes": String(inBytes),
        "X-Output-Bytes": String(outBytes),
        "X-Reverted": reverted ? "true" : "false",
        "X-GS-Used": gsUsed ? "true" : "false",
        "X-Images-Touched": String(imagesTouched),
        "X-Pages": String(pages),
        "X-Ratio": ratio.toFixed(6),
      },
    });
  } catch (e) {
    console.error("[api/pdf-compress]", e);
    return NextResponse.json(
      { ok: false, code: "SERVER_ERROR", error: e instanceof Error ? e.message : "Server error" },
      { status: 500 }
    );
  } finally {
    await deletePdfBlob(input?.blobUrl);
    if (workDir) {
      fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

/** Python logging goes to stderr; stdout contains one JSON object. */
function parseJsonFromStdout<T>(stdout: string): T | null {
  const text = (stdout || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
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

      child.on("error", () => {
        clearTimeout(timer);
        if (!stdout && !stderr && !timedOut) {
          attempt();
        }
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) return;
        finish({ code, stdout, stderr, timedOut: false });
      });
    };
    attempt();
  });
}
