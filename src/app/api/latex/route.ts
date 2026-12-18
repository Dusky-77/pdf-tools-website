import { NextRequest, NextResponse } from "next/server";
import { spawn } from "child_process";
import { promises as fs } from "fs";
import path from "path";
import os from "os";
import { PDFDocument } from "pdf-lib";
import {
  LATEX_ENGINES,
  MAX_LATEX_ASSETS,
  MAX_LATEX_ASSET_BYTES,
  MAX_LATEX_ASSETS_TOTAL_BYTES,
  formatLatexMegabytes,
  latexEngineLabel,
  sanitizeLatexAssetName,
  uniqueLatexAssetName,
  type LatexCompileResponse,
  type LatexEngine,
} from "@/lib/latex-types";
import {
  logNeedsBibliography,
  logSuggestsRerun,
  parseLatexLog,
} from "@/lib/latex-log";

/**
 * LaTeX compile service.
 *
 * Accepts JSON `{ code, engine, stopOnError }`, writes the document to a
 * throwaway directory, runs XeLaTeX / pdfLaTeX / LaTeX (+ dvipdfmx) with shell
 * escape disabled, and returns the PDF plus parsed errors, warnings and the
 * raw log.
 */

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_CODE_BYTES = 400 * 1024;
const MAX_PDF_BYTES = 12 * 1024 * 1024;
const RUN_TIMEOUT_MS = 30_000;
const TOTAL_TIMEOUT_MS = 48_000;
const MAX_OUTPUT_CHARS = 600_000;

const TEX_CACHE_DIR = path.join(os.tmpdir(), "pdf-tools-texmf");

const SNIPPET_PREAMBLE = String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}
\usepackage{xcolor}
\usepackage{hyperref}
`;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** The file contents must actually match the extension we will write. */
function assetMatchesExtension(ext: string, data: Buffer): boolean {
  if (ext === "png") {
    return data.length >= 8 && data.subarray(0, 8).equals(PNG_SIGNATURE);
  }
  if (ext === "jpg" || ext === "jpeg") {
    return (
      data.length >= 3 &&
      data[0] === 0xff &&
      data[1] === 0xd8 &&
      data[2] === 0xff
    );
  }
  if (ext === "pdf") {
    return data.length >= 5 && data.subarray(0, 5).toString("latin1") === "%PDF-";
  }
  return false;
}

type ParsedAsset = { name: string; data: Buffer };

/** Validate and decode the optional `assets` array from the request body. */
function parseAssets(
  rawAssets: unknown
): { ok: true; assets: ParsedAsset[] } | { ok: false; status: number; error: string } {
  if (rawAssets === undefined || rawAssets === null) {
    return { ok: true, assets: [] };
  }
  if (!Array.isArray(rawAssets)) {
    return { ok: false, status: 400, error: "Invalid images payload." };
  }
  if (rawAssets.length > MAX_LATEX_ASSETS) {
    return {
      ok: false,
      status: 400,
      error: `Too many images — attach at most ${MAX_LATEX_ASSETS} per document.`,
    };
  }

  const assets: ParsedAsset[] = [];
  const taken: string[] = [];
  let totalBytes = 0;

  for (const item of rawAssets) {
    const record = item as { name?: unknown; data?: unknown } | null;
    if (
      !record ||
      typeof record.name !== "string" ||
      typeof record.data !== "string"
    ) {
      return { ok: false, status: 400, error: "Invalid image upload." };
    }
    const cleanName = sanitizeLatexAssetName(record.name);
    if (!cleanName) {
      return {
        ok: false,
        status: 400,
        error: `"${record.name.slice(0, 80)}" is not a PNG, JPG or PDF image.`,
      };
    }
    // Reject oversized base64 before decoding it into memory.
    const maxBase64Chars = Math.ceil(MAX_LATEX_ASSET_BYTES / 3) * 4 + 16;
    if (record.data.length > maxBase64Chars) {
      return {
        ok: false,
        status: 413,
        error: `"${cleanName}" is larger than ${formatLatexMegabytes(
          MAX_LATEX_ASSET_BYTES
        )} MB.`,
      };
    }
    const base64 = record.data.replace(/\s+/g, "");
    if (base64.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) {
      return {
        ok: false,
        status: 400,
        error: `"${cleanName}" could not be decoded.`,
      };
    }
    const data = Buffer.from(base64, "base64");
    if (data.length === 0) {
      return { ok: false, status: 400, error: `"${cleanName}" is empty.` };
    }
    if (data.length > MAX_LATEX_ASSET_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `"${cleanName}" is larger than ${formatLatexMegabytes(
          MAX_LATEX_ASSET_BYTES
        )} MB.`,
      };
    }
    totalBytes += data.length;
    if (totalBytes > MAX_LATEX_ASSETS_TOTAL_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `Images are too large — keep the total under ${formatLatexMegabytes(
          MAX_LATEX_ASSETS_TOTAL_BYTES
        )} MB.`,
      };
    }
    const ext = cleanName.slice(cleanName.lastIndexOf(".") + 1);
    if (!assetMatchesExtension(ext, data)) {
      return {
        ok: false,
        status: 400,
        error: `"${cleanName}" does not look like a valid ${ext.toUpperCase()} file.`,
      };
    }
    const uniqueName = uniqueLatexAssetName(cleanName, taken);
    taken.push(uniqueName);
    assets.push({ name: uniqueName, data });
  }
  return { ok: true, assets };
}

type Engine = LatexEngine;

function isEngine(value: unknown): value is Engine {
  return (
    typeof value === "string" &&
    LATEX_ENGINES.some((engine) => engine.id === value)
  );
}

/** Wrap a bare snippet so pasting a few lines still produces a document. */
function prepareDocument(code: string): { code: string; wrapped: boolean } {
  if (/\\documentclass\b/.test(code)) return { code, wrapped: false };
  if (/\\begin\s*\{document\}/.test(code)) {
    return { code: SNIPPET_PREAMBLE + code, wrapped: true };
  }
  return {
    code: `${SNIPPET_PREAMBLE}\\begin{document}\n${code}\n\\end{document}\n`,
    wrapped: true,
  };
}

type RunResult = {
  code: number | null;
  missing: boolean;
  timedOut: boolean;
  output: string;
};

function runProcess(
  bin: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<RunResult> {
  return new Promise((resolve) => {
    let settled = false;
    let output = "";
    let child: ReturnType<typeof spawn> | null = null;
    try {
      child = spawn(bin, args, {
        cwd,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          TEXMFVAR: TEX_CACHE_DIR,
          TEXMFCACHE: TEX_CACHE_DIR,
          MIKTEX_AUTOINSTALL: "0",
        },
      });
    } catch (error) {
      resolve({
        code: null,
        missing: true,
        timedOut: false,
        output: String(error),
      });
      return;
    }
    if (!child) {
      resolve({
        code: null,
        missing: true,
        timedOut: false,
        output: "Failed to start the TeX engine.",
      });
      return;
    }

    const append = (chunk: Buffer) => {
      if (output.length >= MAX_OUTPUT_CHARS) return;
      output += chunk.toString("utf8");
    };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);

    const finish = (result: RunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(result);
    };

    const stop = () => {
      try {
        child.kill();
      } catch {
        // already gone
      }
    };

    const onAbort = () => {
      stop();
      finish({ code: null, missing: false, timedOut: true, output });
    };

    const timer = setTimeout(() => {
      stop();
      finish({ code: null, missing: false, timedOut: true, output });
    }, timeoutMs);

    signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", (error) => {
      const code = (error as NodeJS.ErrnoException).code;
      finish({
        code: null,
        missing: code === "ENOENT",
        timedOut: false,
        output: `${output}${String(error)}`,
      });
    });
    child.on("close", (code) => {
      finish({ code, missing: false, timedOut: false, output });
    });
  });
}

// ---------------------------------------------------------------------------
// Small in-process queue: a single container should not run ten TeX jobs at
// once. Extra requests wait briefly, then receive a friendly 429.
// ---------------------------------------------------------------------------

const MAX_ACTIVE = 2;
const MAX_WAITING = 8;
let active = 0;
const waiting: {
  resolve: (release: () => void) => void;
  timer: NodeJS.Timeout;
}[] = [];

class BusyError extends Error {}

function makeRelease(): () => void {
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active -= 1;
    const next = waiting.shift();
    if (next) {
      clearTimeout(next.timer);
      active += 1;
      next.resolve(makeRelease());
    }
  };
}

function acquireSlot(): Promise<() => void> {
  if (active < MAX_ACTIVE) {
    active += 1;
    return Promise.resolve(makeRelease());
  }
  if (waiting.length >= MAX_WAITING) {
    return Promise.reject(new BusyError("The compiler is busy."));
  }
  return new Promise((resolve, reject) => {
    const entry: (typeof waiting)[number] = {
      resolve,
      timer: undefined as unknown as NodeJS.Timeout,
    };
    entry.timer = setTimeout(() => {
      const index = waiting.indexOf(entry);
      if (index >= 0) waiting.splice(index, 1);
      reject(new BusyError("The compiler is busy."));
    }, 20_000);
    waiting.push(entry);
  });
}

// ---------------------------------------------------------------------------

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON body." },
      { status: 400 }
    );
  }

  const payload = body as {
    code?: unknown;
    engine?: unknown;
    stopOnError?: unknown;
    assets?: unknown;
  };
  if (typeof payload?.code !== "string" || payload.code.trim() === "") {
    return NextResponse.json(
      { ok: false, error: "Nothing to compile — the document is empty." },
      { status: 400 }
    );
  }
  if (Buffer.byteLength(payload.code, "utf8") > MAX_CODE_BYTES) {
    return NextResponse.json(
      { ok: false, error: "The document is too large (400 KB maximum)." },
      { status: 413 }
    );
  }
  if (!isEngine(payload.engine)) {
    return NextResponse.json(
      { ok: false, error: "Choose a supported engine." },
      { status: 400 }
    );
  }

  const assetsResult = parseAssets(payload.assets);
  if (!assetsResult.ok) {
    return NextResponse.json(
      { ok: false, error: assetsResult.error },
      { status: assetsResult.status }
    );
  }
  const assets = assetsResult.assets;

  const engine: Engine = payload.engine;
  const stopOnError = payload.stopOnError === true;
  const startedAt = Date.now();

  let release: (() => void) | null = null;
  try {
    release = await acquireSlot();
  } catch (error) {
    if (error instanceof BusyError) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "The compiler is busy right now. Wait a few seconds and try again.",
        },
        { status: 429, headers: { "Retry-After": "5" } }
      );
    }
    throw error;
  }

  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "pdf-tools-tex-"));
  const controller = new AbortController();
  const onRequestAbort = () => controller.abort();
  req.signal.addEventListener("abort", onRequestAbort, { once: true });
  const totalTimer = setTimeout(() => controller.abort(), TOTAL_TIMEOUT_MS);

  try {
    await fs.mkdir(TEX_CACHE_DIR, { recursive: true }).catch(() => undefined);
    // Keep TeX's cache inside a writable directory on read-only serverless
    // filesystems; failures here are non-fatal.
    const prepared = prepareDocument(payload.code);
    const mainFile = "main.tex";
    const mainPath = path.join(workDir, mainFile);
    await fs.writeFile(mainPath, prepared.code, "utf8");

    // Images attached in the editor live only in this throwaway directory,
    // next to main.tex, so \includegraphics{photo.png} just works. The whole
    // directory is removed in `finally` right after the compile finishes.
    for (const asset of assets) {
      await fs.writeFile(path.join(workDir, asset.name), asset.data);
    }

    const engineArgs = [
      "-interaction=nonstopmode",
      "-file-line-error",
      "-no-shell-escape",
    ];
    if (stopOnError) engineArgs.push("-halt-on-error");
    engineArgs.push(mainFile);

    let runs = 0;
    let missingEngine = false;
    let timedOut = false;
    const terminalChunks: string[] = [];

    const runEngine = async (): Promise<RunResult | null> => {
      if (controller.signal.aborted) return null;
      const result = await runProcess(
        engine,
        engineArgs,
        workDir,
        RUN_TIMEOUT_MS,
        controller.signal
      );
      runs += 1;
      terminalChunks.push(`$ ${engine} ${engineArgs.join(" ")}\n${result.output}`);
      if (result.missing) missingEngine = true;
      if (result.timedOut) timedOut = true;
      return result;
    };

    const first = await runEngine();
    if (!first) {
      throw new Error("Compilation was cancelled.");
    }
    if (first.missing) {
      return NextResponse.json(
        {
          ok: false,
          error: `${latexEngineLabel(engine)} is not installed on this server.`,
        },
        { status: 503 }
      );
    }

    const readLog = async (): Promise<string> => {
      try {
        return await fs.readFile(path.join(workDir, "main.log"), "utf8");
      } catch {
        return "";
      }
    };

    let log = await readLog();

    // Bibliography + rerun pass. Only when the first pass got far enough to
    // write an .aux and the user asked us to keep going after errors.
    if (!stopOnError && !timedOut && !controller.signal.aborted) {
      const bib = logNeedsBibliography(log, prepared.code);
      if (bib) {
        const bibResult = await runProcess(
          bib,
          ["main"],
          workDir,
          15_000,
          controller.signal
        );
        terminalChunks.push(`$ ${bib} main\n${bibResult.output}`);
        await runEngine();
        log = await readLog();
      }
      if (logSuggestsRerun(log)) {
        await runEngine();
        log = await readLog();
      }
    }

    // LaTeX (DVI) engine: convert to PDF once all passes are done.
    if (engine === "latex" && !missingEngine) {
      const dviExists = await fs
        .stat(path.join(workDir, "main.dvi"))
        .then(() => true)
        .catch(() => false);
      if (dviExists) {
        const dviResult = await runProcess(
          "dvipdfmx",
          ["main.dvi"],
          workDir,
          RUN_TIMEOUT_MS,
          controller.signal
        );
        terminalChunks.push(`$ dvipdfmx main.dvi\n${dviResult.output}`);
        if (dviResult.missing) missingEngine = true;
        if (dviResult.timedOut) timedOut = true;
      }
    }

    const parsed = parseLatexLog(log || terminalChunks.join("\n"), mainFile);

    let pdfBytes: Buffer | null = null;
    try {
      const stat = await fs.stat(path.join(workDir, "main.pdf"));
      if (stat.size > 0 && stat.size <= MAX_PDF_BYTES) {
        pdfBytes = await fs.readFile(path.join(workDir, "main.pdf"));
      }
    } catch {
      pdfBytes = null;
    }
    if (pdfBytes && pdfBytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
      pdfBytes = null;
    }

    let pages: number | undefined;
    if (pdfBytes) {
      try {
        const doc = await PDFDocument.load(pdfBytes, {
          ignoreEncryption: true,
          updateMetadata: false,
        });
        pages = doc.getPageCount();
      } catch {
        pages = undefined;
      }
    }

    const logOut =
      log.length > 80_000 ? `[earlier output trimmed]\n${log.slice(-80_000)}` : log;

    const status: LatexCompileResponse["status"] = !pdfBytes
      ? "failed"
      : parsed.errors.length > 0
        ? "errors"
        : parsed.warnings.length > 0
          ? "warnings"
          : "success";

    let message: string | undefined;
    if (missingEngine) {
      message = `${latexEngineLabel(engine)} is not installed on this server.`;
    } else if (timedOut) {
      message =
        "Compilation timed out. Very large documents or heavy TikZ pictures can exceed the time limit.";
    } else if (!pdfBytes) {
      message =
        parsed.errors.length > 0
          ? "No PDF was produced — fix the errors below and compile again."
          : "No PDF was produced. Check the log below for details.";
    } else if (parsed.errors.length > 0) {
      message =
        "A PDF was produced, but LaTeX reported errors. The preview may be incomplete.";
    }

    const response: LatexCompileResponse = {
      ok: !!pdfBytes && parsed.errors.length === 0,
      engine,
      engineLabel: latexEngineLabel(engine),
      status,
      pdfBase64: pdfBytes ? pdfBytes.toString("base64") : undefined,
      pdfBytes: pdfBytes?.byteLength,
      pages,
      wrapped: prepared.wrapped,
      errors: parsed.errors,
      warnings: parsed.warnings,
      log:
        logOut ||
        terminalChunks.join("\n").slice(-80_000) ||
        "The engine produced no log output.",
      durationMs: Date.now() - startedAt,
      runs,
      message,
    };

    return NextResponse.json(response, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("latex compile failed", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : "The compiler crashed unexpectedly.",
      },
      { status: 500 }
    );
  } finally {
    clearTimeout(totalTimer);
    req.signal.removeEventListener("abort", onRequestAbort);
    release?.();
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
