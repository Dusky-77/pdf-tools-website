import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import {
  pastPaperSpecRuns,
  type PastPaperJob,
  type PastPaperOptions,
} from "@/lib/past-papers";

export type PastPaperFileMeta = {
  code: string;
  season: string | null;
  year: number | null;
  kind: string;
  paper: string | null;
};

export type PastPaperFile = {
  id: string;
  /** File name only, e.g. "0610_s24_qp_12.pdf". */
  name: string;
  /** Path inside the downloaded ZIP, e.g. "0610_IGCSE_Biology/2024-May-June/…". */
  path: string;
  size: number;
  bytes: Uint8Array;
  session: string;
  root: string;
  meta: PastPaperFileMeta;
  /** Included in a yearly merge rather than fetched as its own file. */
  merged?: boolean;
  /** Client-side grouping only (not sent by the server). */
  jobId?: string;
  requestedCode?: string;
  /** Requested exam year / series for yearly merge grouping. */
  mergeGroup?: string;
};

export type PastPaperLogFile = {
  /** Path inside the ZIP, e.g. "0610_IGCSE_Biology/missing.log". */
  path: string;
  text: string;
  jobId?: string;
};

export class PastPaperRequestError extends Error {
  code: string;
  constructor(message: string, code = "REQUEST_FAILED") {
    super(message);
    this.name = "PastPaperRequestError";
    this.code = code;
  }
}

type DonePayload = {
  outDirs: string[];
  files: number;
  bytes: number;
  matched: boolean;
};

export type SessionFetchResult = {
  empty: boolean;
  emptyMessage?: string;
  done?: DonePayload;
};

type RawEvent =
  | { type: "ready"; code?: string }
  | { type: "session_start"; code: string; label: string; root: string }
  | { type: "session_done"; code: string; label: string }
  | { type: "log"; line: string }
  | {
      type: "file";
      name: string;
      path: string;
      size: number;
      session: string;
      root: string;
      data: string;
      meta: PastPaperFileMeta;
    }
  | { type: "logfile"; path: string; text: string }
  | { type: "empty"; message?: string }
  | { type: "done"; outDirs?: string[]; files?: number; bytes?: number; matched?: boolean }
  | { type: "error"; code?: string; message?: string; detail?: string };

export type SessionStreamHandlers = {
  onLog?: (line: string) => void;
  onFile?: (file: Omit<PastPaperFile, "id" | "jobId" | "requestedCode">) => void;
  onLogFile?: (file: PastPaperLogFile) => void;
  onSessionStart?: (info: { code: string; label: string; root: string }) => void;
};

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

/**
 * Fetch one exam series. Reads the NDJSON stream from
 * /api/past-papers/session, decodes PDF payloads as they arrive and throws
 * PastPaperRequestError (or AbortError when the caller cancelled).
 */
export async function fetchPastPaperSession(
  job: Pick<PastPaperJob, "code" | "year" | "season">,
  options: Pick<PastPaperOptions, "kinds" | "source" | "naming" | "layout">,
  handlers: SessionStreamHandlers,
  signal: AbortSignal
): Promise<SessionFetchResult> {
  let response: Response;
  try {
    response = await fetch("/api/past-papers/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: job.code,
        year: job.year,
        season: job.season,
        kinds: options.kinds,
        source: options.source,
        naming: options.naming,
        layout: options.layout,
      }),
      signal,
      cache: "no-store",
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new PastPaperRequestError(
      "Could not reach the server. Check your connection and try again.",
      "NETWORK"
    );
  }

  if (!response.ok) {
    let message = `The fetcher responded with HTTP ${response.status}.`;
    let code = "HTTP_ERROR";
    try {
      const body = (await response.json()) as { error?: string; code?: string };
      if (typeof body.error === "string" && body.error) message = body.error;
      if (typeof body.code === "string" && body.code) code = body.code;
    } catch {
      // keep the status-based message
    }
    throw new PastPaperRequestError(message, code);
  }
  if (!response.body) {
    throw new PastPaperRequestError("This browser did not expose a response stream.", "NO_STREAM");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let terminal = false;
  let empty = false;
  let emptyMessage: string | undefined;
  let done: DonePayload | undefined;

  const handleLine = (line: string) => {
    if (!line.trim()) return;
    let event: RawEvent;
    try {
      event = JSON.parse(line) as RawEvent;
    } catch {
      return;
    }
    switch (event.type) {
      case "log":
        if (typeof event.line === "string") handlers.onLog?.(event.line);
        break;
      case "session_start":
        handlers.onSessionStart?.({
          code: event.code,
          label: event.label,
          root: event.root,
        });
        break;
      case "session_done":
        break;
      case "file": {
        if (typeof event.data !== "string" || typeof event.path !== "string") break;
        let bytes: Uint8Array;
        try {
          bytes = decodeBase64(event.data);
        } catch {
          handlers.onLog?.(`Could not decode ${event.name}; skipped.`);
          break;
        }
        handlers.onFile?.({
          name: event.name,
          path: event.path,
          size: bytes.byteLength,
          bytes,
          session: event.session,
          root: event.root,
          meta: event.meta,
        });
        break;
      }
      case "logfile":
        if (typeof event.path === "string" && typeof event.text === "string") {
          handlers.onLogFile?.({ path: event.path, text: event.text });
        }
        break;
      case "empty":
        empty = true;
        emptyMessage = event.message;
        break;
      case "done":
        terminal = true;
        done = {
          outDirs: Array.isArray(event.outDirs) ? event.outDirs : [],
          files: typeof event.files === "number" ? event.files : 0,
          bytes: typeof event.bytes === "number" ? event.bytes : 0,
          matched: event.matched !== false,
        };
        break;
      case "error":
        terminal = true;
        throw new PastPaperRequestError(
          event.message || "The past paper fetcher failed.",
          event.code || "FETCH_FAILED"
        );
      default:
        break;
    }
  };

  try {
    while (true) {
      const { done: streamDone, value } = await reader.read();
      if (streamDone) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        handleLine(line);
        newline = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) handleLine(buffer);
  } catch (error) {
    if (error instanceof PastPaperRequestError) throw error;
    if (isAbortError(error) || signal.aborted) {
      throw new DOMException("Aborted", "AbortError");
    }
    throw new PastPaperRequestError(
      "The connection ended before this series finished. Try again.",
      "STREAM_ERROR"
    );
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // already released
    }
  }

  if (!terminal && !signal.aborted) {
    throw new PastPaperRequestError(
      "The connection closed before this series finished. Try again.",
      "INCOMPLETE"
    );
  }
  return { empty, emptyMessage, done };
}

// ---------------------------------------------------------------------------
// Client-side yearly merges (mirrors common/files/merge.py)
// ---------------------------------------------------------------------------

const INSERT_KINDS = new Set(["in", "in1", "in2", "i2"]);

function compareZipPath(a: PastPaperFile, b: PastPaperFile): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

function paperMatches(paper: string | null, wanted: number): boolean {
  if (!paper) return false;
  return paper.startsWith(String(wanted)) || paper.startsWith(`0${wanted}`);
}

async function mergeSelection(
  selected: PastPaperFile[],
  outName: string,
  root: string,
  meta: PastPaperFileMeta,
  requestedCode: string,
  jobId: string,
  onLog?: (line: string) => void,
  signal?: AbortSignal
): Promise<PastPaperFile | null> {
  if (selected.length === 0) return null;
  if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
  const merged = await PDFDocument.create();
  for (const file of selected) {
    try {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      const source = await PDFDocument.load(file.bytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch (error) {
      if (isAbortError(error)) throw error;
      onLog?.(`skip ${file.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (merged.getPageCount() === 0) {
    onLog?.(`Skipped ${outName} — no readable pages.`);
    return null;
  }
  const bytes = await merged.save({ useObjectStreams: false });
  return {
    id: `merged:${root}:${outName}`,
    name: outName,
    path: `${root}/${outName}`,
    size: bytes.byteLength,
    bytes,
    session: "",
    root,
    meta,
    merged: true,
    jobId,
    requestedCode,
  };
}

/**
 * Reproduce the CLI's folder-wise yearly merges in the browser:
 *   {yearFrom}-{yearTo} {code} P{n} QP|MS Yearlies.pdf
 *   {yearFrom}-{yearTo} {code} ER Yearlies.pdf
 *   {yearFrom}-{yearTo} {code} IN Yearlies.pdf
 * Only used for the "folders" layout; the flat layout never merges, exactly
 * like common/runner.py.
 */
export async function buildYearlyMerges(args: {
  options: PastPaperOptions;
  files: PastPaperFile[];
  onLog?: (line: string) => void;
  onProgress?: (message: string) => void;
  signal?: AbortSignal;
}): Promise<PastPaperFile[]> {
  const { options, files, onLog, onProgress, signal } = args;
  if (options.layout !== "folders") return [];
  const outputs: PastPaperFile[] = [];
  const low = Math.min(options.yearFrom, options.yearTo);
  const high = Math.max(options.yearFrom, options.yearTo);

  for (const requestedCode of options.subjects) {
    const specs = pastPaperSpecRuns(requestedCode, low, high, options.layout);
    for (const spec of specs) {
      const real = files
        .filter(
          (file) =>
            !file.merged && file.root === spec.root && file.meta.code === spec.code
        )
        .sort(compareZipPath);
      if (real.length === 0) continue;

      const baseMeta = (kind: string, paper: string | null): PastPaperFileMeta => ({
        code: spec.code,
        season: null,
        year: null,
        kind,
        paper,
      });
      const prefix = `${spec.yearFrom}-${spec.yearTo} ${spec.code}`;
      const jobId = `merged:${spec.requestedCode}:${spec.root}:${spec.yearFrom}-${spec.yearTo}`;

      for (const kind of options.kinds) {
        if (kind === "qp" || kind === "ms") {
          for (const paper of spec.papers) {
            const selected = real.filter(
              (file) => file.meta.kind === kind && paperMatches(file.meta.paper, paper)
            );
            if (selected.length === 0) continue;
            const outName = `${prefix} P${paper} ${kind.toUpperCase()} Yearlies.pdf`;
            onProgress?.(outName);
            const merged = await mergeSelection(
              selected,
              outName,
              spec.root,
              baseMeta(kind, String(paper)),
              requestedCode,
              jobId,
              onLog,
              signal
            );
            if (merged) outputs.push(merged);
          }
        } else if (kind === "er") {
          const selected = real.filter((file) => file.meta.kind === "er");
          if (selected.length === 0) continue;
          const outName = `${prefix} ER Yearlies.pdf`;
          onProgress?.(outName);
          const merged = await mergeSelection(
            selected,
            outName,
            spec.root,
            baseMeta("er", null),
            requestedCode,
            jobId,
            onLog,
            signal
          );
          if (merged) outputs.push(merged);
        } else if (kind === "in") {
          const selected = real.filter((file) => INSERT_KINDS.has(file.meta.kind));
          if (selected.length === 0) continue;
          const outName = `${prefix} IN Yearlies.pdf`;
          onProgress?.(outName);
          const merged = await mergeSelection(
            selected,
            outName,
            spec.root,
            baseMeta("in", null),
            requestedCode,
            jobId,
            onLog,
            signal
          );
          if (merged) outputs.push(merged);
        }
      }
    }
  }
  return outputs;
}

// ---------------------------------------------------------------------------
// ZIP + helpers
// ---------------------------------------------------------------------------

export function formatPastPaperBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function zipFileName(options: {
  subjects: string[];
  yearFrom: number;
  yearTo: number;
}): string {
  const low = Math.min(options.yearFrom, options.yearTo);
  const high = Math.max(options.yearFrom, options.yearTo);
  const codes = options.subjects.join("-") || "papers";
  const years = low === high ? `${low}` : `${low}-${high}`;
  return `past-papers_${codes}_${years}.zip`;
}

export async function buildPastPapersZip(
  files: PastPaperFile[],
  logFiles: PastPaperLogFile[],
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const zip = new JSZip();
  for (const file of files) {
    zip.file(file.path, file.bytes, { binary: true });
  }
  for (const log of logFiles) {
    zip.file(log.path, log.text);
  }
  return zip.generateAsync(
    { type: "blob", compression: "STORE", streamFiles: true },
    (metadata) => {
      onProgress?.(Math.min(100, Math.round(metadata.percent)));
    }
  );
}
