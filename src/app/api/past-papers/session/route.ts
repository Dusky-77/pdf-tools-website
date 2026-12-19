import { NextRequest } from "next/server";
import { spawn, type ChildProcess } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import {
  PAST_PAPER_MAX_YEAR,
  PAST_PAPER_MIN_YEAR,
  PAST_PAPER_SOURCES,
  PAST_PAPER_KINDS,
  type PastPaperSource,
} from "@/lib/past-papers";
import { PAST_PAPER_SUBJECTS } from "@/lib/past-papers-catalog";

/**
 * Past Paper Fetcher — one exam series per request.
 *
 * The browser asks for one subject + year + exam series (e.g. 0610, 2024,
 * May/June). src/scripts/past_papers_bridge.py runs the copied fetcher for
 * that series and streams newline-delimited JSON events back:
 *
 *   {"type":"log", ...}           live activity lines
 *   {"type":"session_start", ...} series started
 *   {"type":"file", ...}          a PDF (base64) with its zip path + metadata
 *   {"type":"logfile", ...}       coverage report (missing.log)
 *   {"type":"done", ...}          finished
 *   {"type":"error", ...}         failed
 *
 * Nothing persists: PDFs are written only inside a throw-away OS temp folder
 * for the lifetime of this request. Closing the tab aborts the fetch, which
 * kills the Python process and removes the folder in `finally`.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const JOB_TIMEOUT_MS = 285_000;
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_KINDS = PAST_PAPER_KINDS.length;
const KNOWN_SUBJECTS = new Set(PAST_PAPER_SUBJECTS.map((s) => s.code));
const VALID_SOURCES = new Set<string>(PAST_PAPER_SOURCES.map((s) => s.id));
const VALID_KINDS = new Set<string>(PAST_PAPER_KINDS.map((k) => k.id));
const NEWLINE = Buffer.from("\n");

type JobConfig = {
  code: string;
  year: number;
  season: "m" | "s" | "w";
  kinds: string[];
  source: string | null;
  naming: "technical" | "friendly";
  layout: "folders" | "flat";
};

// ---------------------------------------------------------------------------
// Small per-instance queue (same idea as /api/latex). A Node container should
// not run an unbounded number of Python scrapers at the same time. Requests
// that cannot get a slot quickly receive a JSON 429 instead of queueing for
// minutes and burning provisioned memory.
// ---------------------------------------------------------------------------

const MAX_ACTIVE = 2;
const MAX_WAITING = 6;
const WAIT_TIMEOUT_MS = 12_000;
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
    return Promise.reject(new BusyError("The fetcher is busy."));
  }
  return new Promise((resolve, reject) => {
    const entry: (typeof waiting)[number] = {
      resolve,
      timer: undefined as unknown as NodeJS.Timeout,
    };
    entry.timer = setTimeout(() => {
      const index = waiting.indexOf(entry);
      if (index >= 0) waiting.splice(index, 1);
      reject(new BusyError("The fetcher is busy."));
    }, WAIT_TIMEOUT_MS);
    waiting.push(entry);
  });
}

// Light per-IP throttle so a single client cannot loop the endpoint endlessly.
// (In-memory per instance; a best-effort guard, not an account system.)
const RATE_WINDOW_MS = 5 * 60_000;
const RATE_LIMIT = 40;
const rateBuckets = new Map<string, number[]>();

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]?.trim() || "unknown";
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const bucket = (rateBuckets.get(ip) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (bucket.length >= RATE_LIMIT) {
    rateBuckets.set(ip, bucket);
    return true;
  }
  bucket.push(now);
  rateBuckets.set(ip, bucket);
  if (rateBuckets.size > 500) {
    for (const [key, times] of rateBuckets) {
      if (!times.some((t) => now - t < RATE_WINDOW_MS)) rateBuckets.delete(key);
    }
  }
  return false;
}

function jsonError(status: number, code: string, error: string, extra?: Record<string, unknown>) {
  return new Response(JSON.stringify({ ok: false, code, error, ...extra }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

function parseConfig(raw: unknown): { ok: true; cfg: JobConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Invalid request body." };
  const body = raw as Record<string, unknown>;
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!KNOWN_SUBJECTS.has(code)) return { ok: false, error: "Choose a supported subject." };
  const year = typeof body.year === "number" ? body.year : Number(body.year);
  if (
    !Number.isInteger(year) ||
    year < PAST_PAPER_MIN_YEAR ||
    year > PAST_PAPER_MAX_YEAR
  ) {
    return { ok: false, error: `Year must be between ${PAST_PAPER_MIN_YEAR} and ${PAST_PAPER_MAX_YEAR}.` };
  }
  const season = typeof body.season === "string" ? body.season : "";
  if (season !== "m" && season !== "s" && season !== "w") {
    return { ok: false, error: "Choose a valid exam series." };
  }
  if (!Array.isArray(body.kinds) || body.kinds.length === 0) {
    return { ok: false, error: "Choose at least one paper type." };
  }
  const kinds: string[] = [];
  for (const item of body.kinds) {
    if (typeof item !== "string" || !VALID_KINDS.has(item)) {
      return { ok: false, error: "Choose valid paper types." };
    }
    if (!kinds.includes(item)) kinds.push(item);
  }
  if (kinds.length > MAX_KINDS) return { ok: false, error: "Too many paper types." };
  const rawSource = body.source === undefined || body.source === null ? "auto" : body.source;
  if (typeof rawSource !== "string" || !VALID_SOURCES.has(rawSource)) {
    return { ok: false, error: "Choose a valid source." };
  }
  const naming = body.naming === "friendly" ? "friendly" : body.naming === "technical" ? "technical" : null;
  if (!naming) return { ok: false, error: "Choose a valid naming style." };
  // "friendly" and "technical" are inferred as the literal union here.
  const layout = body.layout === "flat" ? "flat" : body.layout === "folders" ? "folders" : null;
  if (!layout) return { ok: false, error: "Choose a valid layout." };
  return {
    ok: true,
    cfg: {
      code,
      year,
      season,
      kinds,
      source: rawSource === "auto" ? null : (rawSource as PastPaperSource),
      naming,
      layout,
    },
  };
}

// ---------------------------------------------------------------------------
// Byte stream plumbing
// ---------------------------------------------------------------------------

/** Splits arbitrary child-stdout chunks into complete lines without O(n²) copies. */
class LineSplitter {
  private segments: Buffer[] = [];
  onLine: (line: Buffer) => void;

  constructor(onLine: (line: Buffer) => void) {
    this.onLine = onLine;
  }

  push(chunk: Buffer) {
    let start = 0;
    let index = chunk.indexOf(0x0a, start);
    while (index !== -1) {
      const piece = chunk.subarray(start, index);
      if (this.segments.length === 0) {
        this.onLine(piece);
      } else {
        this.onLine(Buffer.concat([...this.segments, piece]));
        this.segments = [];
      }
      start = index + 1;
      index = chunk.indexOf(0x0a, start);
    }
    if (start < chunk.length) {
      // Copy the remainder because the parent chunk buffer may be reused.
      this.segments.push(Buffer.from(chunk.subarray(start)));
    }
  }

  flush() {
    if (this.segments.length > 0) {
      const tail = Buffer.concat(this.segments);
      this.segments = [];
      if (tail.length > 0) this.onLine(tail);
    }
  }
}

type StreamController = ReadableStreamDefaultController<Uint8Array>;

const PYTHON_CANDIDATES =
  process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];

function spawnPython(
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv
): Promise<{ child: ChildProcess; command: string }> {
  return new Promise((resolve, reject) => {
    let index = 0;
    const attempt = () => {
      if (index >= PYTHON_CANDIDATES.length) {
        reject(new Error("Python is not available on this server."));
        return;
      }
      const command = PYTHON_CANDIDATES[index++];
      let child: ChildProcess;
      try {
        child = spawn(command, args, {
          cwd,
          env,
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
        });
      } catch {
        attempt();
        return;
      }
      const onSpawn = () => {
        child.removeListener("error", onError);
        resolve({ child, command });
      };
      const onError = () => {
        child.removeListener("spawn", onSpawn);
        attempt();
      };
      child.once("spawn", onSpawn);
      child.once("error", onError);
    };
    attempt();
  });
}

export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  if (rateLimited(ip)) {
    return jsonError(429, "RATE_LIMITED", "Too many fetch requests. Wait a few minutes and try again.", {
      retryAfter: 120,
    });
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return jsonError(413, "TOO_LARGE", "Request body is too large.");
  }
  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonError(400, "BAD_JSON", "Invalid JSON body.");
  }
  const parsed = parseConfig(rawBody);
  if (!parsed.ok) return jsonError(400, "BAD_REQUEST", parsed.error);
  const cfg = parsed.cfg;

  let release: () => void;
  try {
    release = await acquireSlot();
  } catch (error) {
    if (error instanceof BusyError) {
      return jsonError(429, "BUSY", "The fetcher is busy right now. Wait a few seconds and try again.", {
        retryAfter: 8,
      });
    }
    throw error;
  }

  const bridgePath = path.join(process.cwd(), "scripts", "past_papers_bridge.py");
  const fetcherDir = path.join(process.cwd(), "past_paper_fetcher");
  try {
    await fs.access(bridgePath);
    await fs.access(path.join(fetcherDir, "main.py"));
  } catch {
    release();
    return jsonError(500, "SCRIPT_MISSING", "The past paper fetcher scripts are missing from this deployment.");
  }

  let workDir: string | null = null;
  try {
    workDir = await fs.mkdtemp(path.join(os.tmpdir(), "past-papers-"));
  } catch {
    release();
    return jsonError(500, "TEMP_FAILED", "Could not create a temporary work folder.");
  }

  const encoder = new TextEncoder();
  let controller: StreamController | null = null;
  let streamClosed = false;
  let cleaned = false;
  let aborted = false;
  let timedOut = false;
  let sawTerminal = false;
  let child: ChildProcess | null = null;
  let childExited = false;
  let timeoutTimer: NodeJS.Timeout | null = null;
  let killEscalation: NodeJS.Timeout | null = null;
  let stderrTail = "";
  let stderrBuffer = "";
  let lastChunkEndedWithNewline = true;

  const enqueueRaw = (bytes: Uint8Array): boolean => {
    if (!controller || streamClosed) return false;
    try {
      controller.enqueue(bytes);
      return true;
    } catch {
      streamClosed = true;
      return false;
    }
  };

  const emitEvent = (event: Record<string, unknown>) => {
    if (streamClosed) return;
    if (!lastChunkEndedWithNewline) {
      enqueueRaw(NEWLINE);
      lastChunkEndedWithNewline = true;
    }
    enqueueRaw(encoder.encode(JSON.stringify(event) + "\n"));
  };

  const maybeApplyBackpressure = () => {
    if (!child) return;
    const full = controller && controller.desiredSize !== null && controller.desiredSize <= 0;
    if (full) {
      child.stdout?.pause();
      child.stderr?.pause();
    }
  };

  const killChild = () => {
    if (!child || childExited) return;
    try {
      child.kill();
    } catch {
      // already gone
    }
    if (!killEscalation) {
      killEscalation = setTimeout(() => {
        if (child && !childExited) {
          try {
            child.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
      }, 2500);
    }
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    if (timeoutTimer) clearTimeout(timeoutTimer);
    if (killEscalation) clearTimeout(killEscalation);
    req.signal.removeEventListener("abort", onAbort);
    const dir = workDir;
    const finishFs = () => {
      if (dir) fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
      release();
    };
    if (child && !childExited) {
      killChild();
      child.once("close", finishFs);
      // Never hold the slot forever if the process refuses to exit.
      setTimeout(finishFs, 4000).unref?.();
    } else {
      finishFs();
    }
  };

  const onAbort = () => {
    aborted = true;
    killChild();
    cleanup();
  };
  req.signal.addEventListener("abort", onAbort, { once: true });

  const closeStream = () => {
    if (streamClosed) return;
    streamClosed = true;
    try {
      controller?.close();
    } catch {
      // stream was already cancelled by the client
    }
  };

  const fail = (code: string, message: string, detail?: string) => {
    if (sawTerminal) return;
    sawTerminal = true;
    emitEvent({ type: "error", code, message, ...(detail ? { detail } : {}) });
    closeStream();
  };

  const stream = new ReadableStream<Uint8Array>(
    {
      start(ctrl) {
        controller = ctrl;
        startPipeline();
      },
      pull() {
        if (child && !childExited) {
          child.stdout?.resume();
          child.stderr?.resume();
        }
      },
      cancel() {
        streamClosed = true;
        onAbort();
      },
    },
    { highWaterMark: 8 }
  );

  function handleStdoutLine(line: Buffer) {
    if (line.length === 0) return;
    if (line.length < 4096) {
      const text = line.toString("utf8");
      if (text.includes('"type":"done"') || text.includes('"type":"error"')) {
        sawTerminal = true;
      }
    }
    const ended = line[line.length - 1] === 0x0a;
    enqueueRaw(ended ? line : Buffer.concat([line, NEWLINE]));
    lastChunkEndedWithNewline = true;
    maybeApplyBackpressure();
  }

  function handleStderrText(text: string) {
    stderrTail = (stderrTail + text).slice(-6000);
    stderrBuffer += text;
    let index = stderrBuffer.indexOf("\n");
    while (index !== -1) {
      const rawLine = stderrBuffer.slice(0, index).replace(/\r$/, "");
      stderrBuffer = stderrBuffer.slice(index + 1);
      if (rawLine.trim()) {
        emitEvent({ type: "log", line: rawLine.length > 700 ? `${rawLine.slice(0, 699)}…` : rawLine });
      }
      index = stderrBuffer.indexOf("\n");
    }
    if (stderrBuffer.length > 8000) stderrBuffer = stderrBuffer.slice(-8000);
  }

  async function startPipeline() {
    let spawnResult: { child: ChildProcess; command: string };
    try {
      spawnResult = await spawnPython(
        [bridgePath, workDir as string],
        workDir as string,
        {
          ...process.env,
          PYTHONIOENCODING: "utf-8",
          PYTHONUTF8: "1",
          PYTHONDONTWRITEBYTECODE: "1",
          PYTHONUNBUFFERED: "1",
        }
      );
    } catch (error) {
      fail(
        "PYTHON_MISSING",
        "Python is not available on this server, so past papers cannot be fetched.",
        error instanceof Error ? error.message : undefined
      );
      cleanup();
      return;
    }
    if (aborted || streamClosed) {
      spawnResult.child.kill();
      cleanup();
      return;
    }
    child = spawnResult.child;
    stderrTail = "";
    // A child that exits before reading its config can close stdin early;
    // without a listener that surfaces as an unhandled 'error' event.
    child.stdin?.on("error", () => undefined);

    const splitter = new LineSplitter(handleStdoutLine);
    child.stdout?.on("data", (chunk: Buffer) => {
      splitter.push(chunk);
      maybeApplyBackpressure();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      handleStderrText(chunk.toString("utf8"));
      maybeApplyBackpressure();
    });
    child.on("error", (error) => {
      fail("SPAWN_FAILED", "The fetcher process could not be started.", String(error));
      cleanup();
    });
    child.on("close", (code) => {
      childExited = true;
      splitter.flush();
      if (!aborted && !timedOut) {
        if (!sawTerminal && code !== 0) {
          const detail = stderrTail.trim().split("\n").slice(-6).join(" | ").slice(0, 700);
          fail("FETCHER_FAILED", "The past paper fetcher stopped unexpectedly.", detail || undefined);
        } else if (!sawTerminal) {
          fail("INCOMPLETE", "The fetcher ended without returning a result.");
        }
      }
      closeStream();
      cleanup();
    });

    timeoutTimer = setTimeout(() => {
      if (childExited) return;
      timedOut = true;
      sawTerminal = true;
      emitEvent({
        type: "error",
        code: "TIMEOUT",
        message:
          "This series took too long to fetch and was stopped. Try one paper type at a time or a different year.",
      });
      killChild();
      closeStream();
    }, JOB_TIMEOUT_MS);

    try {
      child.stdin?.write(JSON.stringify(cfg));
      child.stdin?.end();
    } catch {
      fail("STDIN_FAILED", "Could not send the job to the fetcher.");
      killChild();
      closeStream();
    }
  }

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
    },
  });
}

export function GET() {
  return jsonError(405, "METHOD_NOT_ALLOWED", "Use POST to fetch past papers.");
}
