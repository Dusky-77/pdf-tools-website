"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Download,
  FileArchive,
  FileText,
  FolderTree,
  Globe2,
  Info,
  ListChecks,
  Loader2,
  Play,
  Search,
  Shield,
  Square,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { AnimatedCollapse } from "@/components/animated-collapse";
import { ThemedSelect } from "@/components/themed-select";
import { cn } from "@/lib/utils";
import {
  LARGE_BATCH_SESSIONS,
  MAX_PAST_PAPER_SESSIONS,
  MAX_PAST_PAPER_SUBJECTS,
  PAST_PAPER_KINDS,
  PAST_PAPER_LAYOUTS,
  PAST_PAPER_LEVELS,
  PAST_PAPER_NAMINGS,
  PAST_PAPER_SEASONS,
  PAST_PAPER_SOURCES,
  PAST_PAPER_SUBJECTS,
  PAST_PAPER_YEARS,
  planPastPaperJobs,
  type PastPaperJob,
  type PastPaperKind,
  type PastPaperLayout,
  type PastPaperNaming,
  type PastPaperOptions,
  type PastPaperSeason,
  type PastPaperSource,
  type PastPaperSubject,
} from "@/lib/past-papers";
import {
  buildPastPapersZip,
  buildYearlyMerges,
  fetchPastPaperSession,
  formatPastPaperBytes,
  PastPaperRequestError,
  zipFileName,
  type PastPaperFile,
  type PastPaperLogFile,
} from "@/lib/past-papers-runner";
import { createDoneChime, type DoneChime } from "@/lib/past-papers-chime";

// ---------------------------------------------------------------------------
// Types & small helpers
// ---------------------------------------------------------------------------

type JobStatus = "queued" | "running" | "done" | "empty" | "error" | "cancelled";
type RunState = "idle" | "running" | "merging" | "done" | "cancelled" | "error";

type JobState = {
  status: JobStatus;
  files: number;
  bytes: number;
  message?: string;
};

type LogLine = { id: number; line: string };

const MAX_LOG_LINES = 600;
const DEFAULT_OPTIONS: PastPaperOptions = {
  subjects: ["0610"],
  yearFrom: 2024,
  yearTo: 2024,
  seasons: ["s"],
  kinds: ["qp", "ms"],
  source: "auto",
  naming: "technical",
  layout: "folders",
};

/**
 * Errors that mean "stop the whole batch": the server is busy, we are being
 * rate limited, the connection is gone or Python is missing. Per-series
 * problems (a timeout, a scraper failure, a broken stream) only mark that one
 * series as failed and the queue carries on.
 */
const BATCH_STOP_CODES = new Set([
  "RATE_LIMITED",
  "BUSY",
  "NETWORK",
  "PYTHON_MISSING",
  "TEMP_FAILED",
]);

const YEAR_OPTIONS = PAST_PAPER_YEARS.map((year) => ({
  value: String(year),
  label: String(year),
}));

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === "AbortError") ||
    (error instanceof Error && error.name === "AbortError")
  );
}

function seasonShort(id: PastPaperSeason): string {
  return PAST_PAPER_SEASONS.find((s) => s.id === id)?.short ?? id;
}

function subjectLabel(subject: PastPaperSubject): string {
  return `${subject.code} ${subject.name}`;
}

// ---------------------------------------------------------------------------
// Small presentational pieces
// ---------------------------------------------------------------------------

function RunStatusPill({ state }: { state: RunState }) {
  if (state === "running") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Fetching
      </span>
    );
  }
  if (state === "merging") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Merging yearlies
      </span>
    );
  }
  if (state === "done") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success">
        <CheckCircle2 className="h-3.5 w-3.5" />
        Finished
      </span>
    );
  }
  if (state === "cancelled") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning/10 px-2.5 py-1 text-xs font-medium text-warning">
        <Square className="h-3 w-3" />
        Stopped
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
        <AlertCircle className="h-3.5 w-3.5" />
        Needs attention
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground">
      <Info className="h-3.5 w-3.5" />
      Not started
    </span>
  );
}

function JobStatusIcon({ status }: { status: JobStatus }) {
  if (status === "running") {
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-primary" />;
  }
  if (status === "done") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />;
  }
  if (status === "empty") {
    return <Info className="h-4 w-4 shrink-0 text-muted-foreground" />;
  }
  if (status === "error") {
    return <AlertCircle className="h-4 w-4 shrink-0 text-destructive" />;
  }
  if (status === "cancelled") {
    return <Square className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />;
  }
  return <Clock className="h-4 w-4 shrink-0 text-muted-foreground/60" />;
}

function SegmentedOption({
  active,
  disabled,
  tooltip,
  onClick,
  title,
  subtitle,
  check = true,
}: {
  active: boolean;
  disabled?: boolean;
  tooltip: string;
  onClick: () => void;
  title: string;
  subtitle: string;
  check?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-tooltip={tooltip}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "rounded-xl border px-3 py-2.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98]",
        active
          ? "border-primary/55 bg-primary/10 shadow-sm"
          : "border-border/60 bg-muted/20 hover:border-primary/30 hover:bg-muted/40",
        disabled && "cursor-not-allowed opacity-60"
      )}
    >
      <span className="flex items-center justify-between gap-2 text-sm font-medium">
        <span className="truncate">{title}</span>
        {check && active && <Check className="h-4 w-4 shrink-0 text-primary" />}
      </span>
      <span className="mt-0.5 block truncate font-mono text-[11px] text-muted-foreground">
        {subtitle}
      </span>
    </button>
  );
}

function FileRow({
  file,
  onDownload,
}: {
  file: PastPaperFile;
  onDownload: (file: PastPaperFile) => void;
}) {
  return (
    <div className="group flex items-center gap-2 rounded-xl px-2 py-1.5 transition-colors hover:bg-background/70">
      <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      <span
        className="min-w-0 flex-1 truncate font-mono text-[11px] sm:text-xs"
        title={file.path}
      >
        {file.name}
      </span>
      {file.merged && (
        <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
          MERGED
        </span>
      )}
      <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
        {formatPastPaperBytes(file.size)}
      </span>
      <button
        type="button"
        onClick={() => onDownload(file)}
        aria-label={`Download ${file.name}`}
        data-tooltip="Download this PDF"
        className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Download className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function PastPapersPage() {
  const [options, setOptions] = useState<PastPaperOptions>(DEFAULT_OPTIONS);
  const [query, setQuery] = useState("");

  // Run state
  const [runState, setRunState] = useState<RunState>("idle");
  const [runJobs, setRunJobs] = useState<PastPaperJob[]>([]);
  const [runOptions, setRunOptions] = useState<PastPaperOptions | null>(null);
  const [jobStates, setJobStates] = useState<Record<string, JobState>>({});
  const [files, setFiles] = useState<PastPaperFile[]>([]);
  const [logFiles, setLogFiles] = useState<PastPaperLogFile[]>([]);
  const [logs, setLogs] = useState<LogLine[]>([]);
  const [runError, setRunError] = useState<string | null>(null);
  const [mergeLabel, setMergeLabel] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(true);
  const [zipBusy, setZipBusy] = useState(false);
  const [zipProgress, setZipProgress] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const chimeRef = useRef<DoneChime | null>(null);
  const logIdRef = useRef(0);
  const logPanelRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);

  const busy = runState === "running" || runState === "merging";
  const locked = busy;

  // ---------------------------------------------------------------------
  // Plan
  // ---------------------------------------------------------------------
  const jobs = useMemo(() => planPastPaperJobs(options), [options]);

  const selectedSubjects = useMemo(
    () =>
      options.subjects
        .map((code) => PAST_PAPER_SUBJECTS.find((s) => s.code === code))
        .filter((s): s is PastPaperSubject => Boolean(s)),
    [options.subjects]
  );

  const searchGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matching = q
      ? PAST_PAPER_SUBJECTS.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.code.includes(q) ||
            s.level.toLowerCase().includes(q)
        )
      : PAST_PAPER_SUBJECTS;
    return PAST_PAPER_LEVELS.map((level) => ({
      level,
      items: matching.filter((s) => s.level === level),
    })).filter((group) => group.items.length > 0);
  }, [query]);

  const perSubjectCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const job of jobs) counts.set(job.code, (counts.get(job.code) ?? 0) + 1);
    return counts;
  }, [jobs]);

  const tooManySessions = jobs.length > MAX_PAST_PAPER_SESSIONS;
  const largeBatch = jobs.length >= LARGE_BATCH_SESSIONS;
  const canStart =
    !busy &&
    !zipBusy &&
    options.subjects.length > 0 &&
    jobs.length > 0 &&
    !tooManySessions;

  const selectedSource =
    PAST_PAPER_SOURCES.find((s) => s.id === options.source) ?? PAST_PAPER_SOURCES[0];
  const selectedNaming =
    PAST_PAPER_NAMINGS.find((n) => n.id === options.naming) ?? PAST_PAPER_NAMINGS[0];
  const selectedLayout =
    PAST_PAPER_LAYOUTS.find((l) => l.id === options.layout) ?? PAST_PAPER_LAYOUTS[0];

  // ---------------------------------------------------------------------
  // Cleanup: abort in-flight work when the tab is hidden/closed or when the
  // page unmounts. The browser frees everything held in memory on unload; the
  // abort tells the server to kill the fetch and delete its temp folder now.
  // ---------------------------------------------------------------------
  useEffect(() => {
    // Coming back to the tab (or focusing its window) silences the rest of a
    // "finished" chime alert.
    const onVisibility = () => {
      if (document.visibilityState === "visible") chimeRef.current?.stop();
    };
    const onFocus = () => chimeRef.current?.stop();
    const onPageHide = () => {
      chimeRef.current?.stop();
      abortRef.current?.abort();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", onPageHide);
      chimeRef.current?.dispose();
      chimeRef.current = null;
      abortRef.current?.abort();
    };
  }, []);

  // Only chime when the tab is in the background — if the user is already
  // looking at the page there is nothing to alert them about.
  const alertRunFinished = () => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      chimeRef.current?.start();
    }
  };

  // Keep the log pinned to the newest line, but never fight the user if they
  // scrolled up to read something.
  useEffect(() => {
    const el = logPanelRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < 90) el.scrollTop = el.scrollHeight;
  }, [logs, logOpen]);

  // ---------------------------------------------------------------------
  // Option handlers
  // ---------------------------------------------------------------------
  const patchOptions = (patch: Partial<PastPaperOptions>) => {
    setOptions((prev) => ({ ...prev, ...patch }));
  };

  const toggleSubject = (code: string) => {
    if (locked) return;
    if (options.subjects.includes(code)) {
      patchOptions({ subjects: options.subjects.filter((c) => c !== code) });
      return;
    }
    if (options.subjects.length >= MAX_PAST_PAPER_SUBJECTS) {
      toast.message(`You can fetch up to ${MAX_PAST_PAPER_SUBJECTS} subjects per batch.`);
      return;
    }
    patchOptions({ subjects: [...options.subjects, code] });
  };

  const toggleSeason = (season: PastPaperSeason) => {
    if (locked) return;
    if (options.seasons.includes(season)) {
      if (options.seasons.length === 1) {
        toast.message("Keep at least one exam series selected.");
        return;
      }
      patchOptions({ seasons: options.seasons.filter((s) => s !== season) });
      return;
    }
    const next = [...options.seasons, season];
    next.sort(
      (a, b) =>
        PAST_PAPER_SEASONS.findIndex((s) => s.id === a) -
        PAST_PAPER_SEASONS.findIndex((s) => s.id === b)
    );
    patchOptions({ seasons: next });
  };

  const toggleKind = (kind: PastPaperKind) => {
    if (locked) return;
    if (options.kinds.includes(kind)) {
      if (options.kinds.length === 1) {
        toast.message("Keep at least one paper type selected.");
        return;
      }
      patchOptions({ kinds: options.kinds.filter((k) => k !== kind) });
      return;
    }
    const next = [...options.kinds, kind];
    next.sort(
      (a, b) =>
        PAST_PAPER_KINDS.findIndex((k) => k.id === a) -
        PAST_PAPER_KINDS.findIndex((k) => k.id === b)
    );
    patchOptions({ kinds: next });
  };

  const changeYearFrom = (value: string) => {
    if (locked) return;
    const year = Number(value);
    setOptions((prev) => ({
      ...prev,
      yearFrom: year,
      yearTo: Math.max(prev.yearTo, year),
    }));
  };

  const changeYearTo = (value: string) => {
    if (locked) return;
    const year = Number(value);
    setOptions((prev) => ({
      ...prev,
      yearTo: year,
      yearFrom: Math.min(prev.yearFrom, year),
    }));
  };

  // ---------------------------------------------------------------------
  // Running a batch
  // ---------------------------------------------------------------------
  const appendLog = (line: string) => {
    const cleaned = line.replace(/\s+$/, "");
    if (!cleaned) return;
    const entry: LogLine = { id: logIdRef.current++, line: cleaned };
    setLogs((prev) => [...prev.slice(-(MAX_LOG_LINES - 1)), entry]);
  };

  const mergeLogFile = (incoming: PastPaperLogFile, jobId: string) => {
    setLogFiles((prev) => {
      const existing = prev.find((item) => item.path === incoming.path);
      if (!existing) return [...prev, { ...incoming, jobId }];
      const lines = new Set(
        existing.text
          .split(/\r?\n/)
          .map((l) => l.trimEnd())
          .filter((l) => l.trim().length > 0)
      );
      for (const line of incoming.text.split(/\r?\n/)) {
        if (line.trim()) lines.add(line.trimEnd());
      }
      return prev.map((item) =>
        item.path === incoming.path
          ? { ...item, text: `${Array.from(lines).join("\n")}\n` }
          : item
      );
    });
  };

  const startRun = async () => {
    if (!canStart || abortRef.current) return;
    // Unlock audio inside the click gesture so the finished alert can play even
    // after this tab has been hidden for a while.
    chimeRef.current ??= createDoneChime();
    chimeRef.current.stop();
    chimeRef.current.arm();
    const planned = planPastPaperJobs(options);
    if (planned.length === 0) return;
    const snapshot: PastPaperOptions = {
      ...options,
      subjects: [...options.subjects],
      seasons: [...options.seasons],
      kinds: [...options.kinds],
    };

    const controller = new AbortController();
    abortRef.current = controller;
    const signal = controller.signal;

    const collected: PastPaperFile[] = [];
    setFiles([]);
    setLogFiles([]);
    setLogs([]);
    setRunError(null);
    setMergeLabel(null);
    setZipProgress(0);
    setLogOpen(true);
    setRunOptions(snapshot);
    setRunJobs(planned);
    setRunState("running");
    setJobStates(
      Object.fromEntries(
        planned.map((job) => [job.id, { status: "queued", files: 0, bytes: 0 }])
      )
    );

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      progressRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    let stopReason: string | null = null;

    for (const job of planned) {
      if (signal.aborted) break;
      setJobStates((prev) => ({
        ...prev,
        [job.id]: { ...prev[job.id], status: "running" },
      }));

      try {
        const result = await fetchPastPaperSession(
          job,
          snapshot,
          {
            onLog: appendLog,
            onSessionStart: (info) => {
              appendLog(`== ${info.label} ==`);
            },
            onFile: (incoming) => {
              const file: PastPaperFile = {
                ...incoming,
                id: `${job.id}:${incoming.path}`,
                jobId: job.id,
                requestedCode: job.code,
              };
              collected.push(file);
              setFiles((prev) => [...prev, file]);
              setJobStates((prev) => {
                const current = prev[job.id] ?? {
                  status: "running" as JobStatus,
                  files: 0,
                  bytes: 0,
                };
                return {
                  ...prev,
                  [job.id]: {
                    ...current,
                    files: current.files + 1,
                    bytes: current.bytes + file.size,
                  },
                };
              });
            },
            onLogFile: (incoming) => mergeLogFile(incoming, job.id),
          },
          signal
        );

        if (result.empty) {
          const message =
            result.emptyMessage ?? "No matching exam series exists for this subject.";
          appendLog(`-- ${job.code} ${job.year} ${seasonShort(job.season)}: ${message}`);
          setJobStates((prev) => ({
            ...prev,
            [job.id]: { ...prev[job.id], status: "empty", message },
          }));
        } else {
          setJobStates((prev) => ({
            ...prev,
            [job.id]: { ...prev[job.id], status: "done" },
          }));
        }
      } catch (error) {
        if (isAbortError(error) || signal.aborted) {
          // This was the series that was in flight when Stop was pressed.
          setJobStates((prev) => ({
            ...prev,
            [job.id]: { ...prev[job.id], status: "cancelled", message: "Cancelled" },
          }));
          break;
        }
        const message =
          error instanceof Error ? error.message : "This series could not be fetched.";
        const code = error instanceof PastPaperRequestError ? error.code : "FETCH_FAILED";
        appendLog(`!! ${job.code} ${job.year} ${seasonShort(job.season)}: ${message}`);
        setJobStates((prev) => ({
          ...prev,
          [job.id]: { ...prev[job.id], status: "error", message },
        }));
        if (BATCH_STOP_CODES.has(code)) {
          stopReason = message;
          break;
        }
      }
    }

    // Anything still queued when the loop ends early is cancelled, not left
    // spinning forever.
    setJobStates((prev) => {
      const next: Record<string, JobState> = {};
      for (const [id, state] of Object.entries(prev)) {
        next[id] =
          state.status === "queued"
            ? { ...state, status: "cancelled", message: "Skipped" }
            : state;
      }
      return next;
    });

    if (signal.aborted) {
      setRunState("cancelled");
      appendLog("-- Stopped. Files already received stay available below.");
      abortRef.current = null;
      alertRunFinished();
      return;
    }

    if (stopReason) {
      setRunError(stopReason);
      setRunState("error");
      abortRef.current = null;
      alertRunFinished();
      return;
    }

    // Folder-wise layout: merge the collected PDFs exactly like the CLI's
    // Yearlies PDFs, right here in the browser.
    if (snapshot.layout === "folders" && collected.length > 0) {
      setRunState("merging");
      appendLog("-- Building yearly merges in your browser…");
      try {
        const merged = await buildYearlyMerges({
          options: snapshot,
          files: collected,
          onLog: appendLog,
          onProgress: (name) => setMergeLabel(name),
          signal,
        });
        if (merged.length > 0) {
          setFiles((prev) => [
            ...prev.filter((file) => !file.merged),
            ...merged,
          ]);
          appendLog(`-- Built ${merged.length} merged yearly PDF${merged.length === 1 ? "" : "s"}.`);
        }
      } catch (error) {
        if (isAbortError(error) || signal.aborted) {
          setRunState("cancelled");
          appendLog("-- Stopped while merging yearlies. Raw PDFs are still available.");
          abortRef.current = null;
          alertRunFinished();
          return;
        }
        appendLog(
          `!! Yearly merges failed: ${error instanceof Error ? error.message : String(error)}`
        );
        setRunError(
          "The papers were fetched, but building the merged yearly PDFs failed. The individual PDFs are still available."
        );
        setRunState("error");
        abortRef.current = null;
        alertRunFinished();
        return;
      } finally {
        setMergeLabel(null);
      }
    }

    setRunState("done");
    abortRef.current = null;
    alertRunFinished();
  };

  const stopRun = () => {
    abortRef.current?.abort();
  };

  const clearResults = () => {
    if (busy || zipBusy) return;
    setFiles([]);
    setLogFiles([]);
    setLogs([]);
    setJobStates({});
    setRunJobs([]);
    setRunOptions(null);
    setRunState("idle");
    setRunError(null);
    setMergeLabel(null);
    setZipProgress(0);
  };

  // ---------------------------------------------------------------------
  // Downloads
  // ---------------------------------------------------------------------
  const downloadFile = (file: PastPaperFile) => {
    // slice() yields a plain ArrayBuffer-backed view, which Blob accepts.
    saveAs(new Blob([file.bytes.slice()], { type: "application/pdf" }), file.name);
  };

  const downloadZip = async () => {
    if (files.length === 0 || zipBusy || !runOptions) return;
    setZipBusy(true);
    setZipProgress(0);
    try {
      // Merged yearlies exist only for a completed run. For a stopped or
      // partly failed batch, zip just the real papers that did arrive.
      const includeMerged = runState === "done";
      const zipFiles = includeMerged ? files : files.filter((file) => !file.merged);
      const blob = await buildPastPapersZip(zipFiles, logFiles, setZipProgress);
      saveAs(blob, zipFileName(runOptions));
      toast.success(
        `ZIP ready — ${zipFiles.length} PDF${zipFiles.length === 1 ? "" : "s"}`
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? `Could not build the ZIP: ${error.message}` : "Could not build the ZIP."
      );
    } finally {
      setZipBusy(false);
      setZipProgress(0);
    }
  };

  const copyLog = async () => {
    if (logs.length === 0) return;
    try {
      await navigator.clipboard.writeText(logs.map((entry) => entry.line).join("\n"));
      toast.success("Activity log copied");
    } catch {
      toast.error("Could not copy the log");
    }
  };

  const downloadLog = () => {
    const fullLog = logFiles.find((file) => {
      const name = file.path.split("/").pop() ?? "";
      return name.startsWith("fetch_") && name.toLowerCase().endsWith(".txt");
    });
    const text =
      fullLog?.text ??
      (logs.length > 0 ? `${logs.map((entry) => entry.line).join("\n")}\n` : "");
    if (!text.trim()) return;
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    const filename =
      fullLog?.path.split("/").pop() ?? `past-papers-log-${stamp}.txt`;
    saveAs(new Blob([text], { type: "text/plain;charset=utf-8" }), filename);
    toast.success("Activity log saved as .txt");
  };

  // ---------------------------------------------------------------------
  // Derived views
  // ---------------------------------------------------------------------
  const rawFiles = useMemo(() => files.filter((file) => !file.merged), [files]);
  const mergedFiles = useMemo(() => files.filter((file) => file.merged), [files]);

  const resultGroups = useMemo(() => {
    const roots = new Map<
      string,
      { merged: PastPaperFile[]; sessions: Map<string, PastPaperFile[]> }
    >();
    for (const file of files) {
      let root = roots.get(file.root);
      if (!root) {
        root = { merged: [], sessions: new Map() };
        roots.set(file.root, root);
      }
      if (file.merged) {
        root.merged.push(file);
      } else {
        const list = root.sessions.get(file.session) ?? [];
        list.push(file);
        root.sessions.set(file.session, list);
      }
    }
    return Array.from(roots.entries()).map(([rootName, group]) => ({
      root: rootName,
      merged: group.merged
        .slice()
        .sort((a, b) => a.name.localeCompare(b.name)),
      sessions: Array.from(group.sessions.entries())
        .map(([session, list]) => ({
          session,
          files: list.slice().sort((a, b) => a.name.localeCompare(b.name)),
        }))
        .sort((a, b) => a.session.localeCompare(b.session)),
    }));
  }, [files]);

  const finishedJobs = runJobs.filter((job) => {
    const state = jobStates[job.id];
    return state && state.status !== "queued" && state.status !== "running";
  }).length;
  const progressPercent =
    runJobs.length === 0 ? 0 : Math.round((finishedJobs / runJobs.length) * 100);

  const failedJobs = runJobs.filter((job) => jobStates[job.id]?.status === "error");
  const emptyJobs = runJobs.filter((job) => jobStates[job.id]?.status === "empty");

  const yearsLabel =
    options.yearFrom === options.yearTo
      ? `${options.yearFrom}`
      : `${Math.min(options.yearFrom, options.yearTo)}–${Math.max(options.yearFrom, options.yearTo)}`;
  const estimateLow = Math.max(1, Math.round(jobs.length * 0.5));
  const estimateHigh = Math.max(estimateLow + 1, Math.round(jobs.length * 1.2));

  // ---------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------
  return (
    <div className="mx-auto max-w-7xl overflow-x-clip px-4 py-8 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Past paper fetcher</h1>
          <p className="mt-2 max-w-3xl text-muted-foreground">
            Pull Cambridge IGCSE, O-Level and A-Level papers straight from the
            original multi-source fetcher: question papers, mark schemes, examiner
            reports and inserts, with the same fallback order, naming and yearly
            merges. Everything is fetched on demand and discarded when you close
            this tab.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <RunStatusPill state={runState} />
        </div>
      </motion.div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)] lg:items-start xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
        {/* ================================================================
            Left column — what to fetch
        ================================================================ */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.04 }}
          className="min-w-0 space-y-5"
        >
          {/* Subjects -------------------------------------------------- */}
          <Card className="min-w-0 overflow-hidden">
            <CardHeader className="space-y-1.5 pb-4">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BookOpen className="h-4 w-4 text-primary" />
                  Subjects
                </CardTitle>
                <span className="rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                  {options.subjects.length}/{MAX_PAST_PAPER_SUBJECTS} selected
                </span>
              </div>
              <CardDescription>
                Pick up to {MAX_PAST_PAPER_SUBJECTS} subjects. The list matches the
                original fetcher&apos;s subject modules one-for-one.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <AnimatePresence initial={false}>
                {selectedSubjects.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden"
                  >
                    <div className="flex flex-wrap gap-1.5 pb-0.5">
                      {selectedSubjects.map((subject) => (
                        <span
                          key={subject.code}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 py-1 pl-2.5 pr-1 text-xs font-medium text-primary"
                        >
                          <span className="truncate">{subjectLabel(subject)}</span>
                          <button
                            type="button"
                            onClick={() => toggleSubject(subject.code)}
                            disabled={locked}
                            aria-label={`Remove ${subject.name}`}
                            className="shrink-0 rounded-full p-0.5 transition-colors hover:bg-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search by subject or code…"
                  aria-label="Search subjects"
                  className="h-10 w-full rounded-xl border border-border/60 bg-background/60 pl-9 pr-9 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear subject search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="scroll-panel max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-border/50 bg-muted/10 p-1">
                {searchGroups.length === 0 ? (
                  <p className="px-3 py-8 text-center text-sm text-muted-foreground">
                    No subjects match &ldquo;{query.trim()}&rdquo;.
                  </p>
                ) : (
                  searchGroups.map((group) => (
                    <div key={group.level} className="mb-1 last:mb-0">
                      <p className="px-2.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        {group.level}
                      </p>
                      <div className="space-y-0.5">
                        {group.items.map((subject) => {
                          const selected = options.subjects.includes(subject.code);
                          const atMax =
                            options.subjects.length >= MAX_PAST_PAPER_SUBJECTS;
                          return (
                            <button
                              key={subject.code}
                              type="button"
                              aria-pressed={selected}
                              disabled={locked || (!selected && atMax)}
                              onClick={() => toggleSubject(subject.code)}
                              className={cn(
                                "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                selected
                                  ? "bg-primary/10 text-foreground"
                                  : "hover:bg-muted/60",
                                !selected && atMax && "cursor-not-allowed opacity-45",
                                locked && "cursor-not-allowed opacity-60"
                              )}
                            >
                              <span
                                className={cn(
                                  "flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors",
                                  selected
                                    ? "border-primary bg-primary text-primary-foreground"
                                    : "border-border/80 bg-background"
                                )}
                              >
                                {selected && <Check className="h-3 w-3" />}
                              </span>
                              <span className="min-w-0 flex-1 truncate">
                                {subject.name}
                              </span>
                              <span className="shrink-0 rounded-md bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                                {subject.code}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {/* Years, series & paper types -------------------------------- */}
          <Card className="min-w-0">
            <CardHeader className="space-y-1.5 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <ListChecks className="h-4 w-4 text-primary" />
                Years &amp; papers
              </CardTitle>
              <CardDescription>
                Every chosen year and exam series becomes one request, so you can
                stop a long batch at any time and still keep what arrived.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Years
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-muted-foreground">
                      From
                    </label>
                    <ThemedSelect
                      value={String(options.yearFrom)}
                      onChange={changeYearFrom}
                      options={YEAR_OPTIONS}
                      ariaLabel="Year from"
                      tooltip="Earliest exam year to include."
                      disabled={locked}
                      className="w-full"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-[11px] font-medium text-muted-foreground">
                      To
                    </label>
                    <ThemedSelect
                      value={String(options.yearTo)}
                      onChange={changeYearTo}
                      options={YEAR_OPTIONS}
                      ariaLabel="Year to"
                      tooltip="Latest exam year to include."
                      disabled={locked}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Exam series
                </p>
                <div
                  className="flex flex-wrap gap-2"
                  role="group"
                  aria-label="Exam series"
                >
                  {PAST_PAPER_SEASONS.map((season) => {
                    const active = options.seasons.includes(season.id);
                    return (
                      <button
                        key={season.id}
                        type="button"
                        aria-pressed={active}
                        data-tooltip={season.tip}
                        disabled={locked}
                        onClick={() => toggleSeason(season.id)}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60",
                          active
                            ? "border-primary/50 bg-primary/12 text-primary shadow-sm"
                            : "border-border/60 bg-muted/20 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 items-center justify-center rounded-md border transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border/80 bg-background"
                          )}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                        {season.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Paper types
                </p>
                <div
                  className="grid grid-cols-2 gap-2"
                  role="group"
                  aria-label="Paper types"
                >
                  {PAST_PAPER_KINDS.map((kind) => {
                    const active = options.kinds.includes(kind.id);
                    return (
                      <button
                        key={kind.id}
                        type="button"
                        aria-pressed={active}
                        data-tooltip={kind.tip}
                        disabled={locked}
                        onClick={() => toggleKind(kind.id)}
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60",
                          active
                            ? "border-primary/50 bg-primary/10 shadow-sm"
                            : "border-border/60 bg-muted/20 text-muted-foreground hover:border-primary/30 hover:text-foreground"
                        )}
                      >
                        <span
                          className={cn(
                            "flex h-4 w-4 shrink-0 items-center justify-center rounded-md border transition-colors",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border/80 bg-background"
                          )}
                        >
                          {active && <Check className="h-3 w-3" />}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {kind.label}
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                          {kind.short}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                  Examiner reports and inserts exist only for some subjects and
                  series; unavailable files are simply skipped and listed in{" "}
                  <span className="font-mono">missing.log</span>. A full run log
                  is also saved as a <span className="font-mono">.txt</span> file
                  you can download or find in the ZIP.
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Source, naming & layout ------------------------------------ */}
          <Card className="min-w-0">
            <CardHeader className="space-y-1.5 pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Globe2 className="h-4 w-4 text-primary" />
                Source, naming &amp; layout
              </CardTitle>
              <CardDescription>
                Defaults reproduce the fetcher&apos;s normal run; the single-source
                options mirror its &ldquo;one specific source&rdquo; mode.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Source
                </p>
                <ThemedSelect
                  value={options.source}
                  onChange={(value) =>
                    patchOptions({ source: value as PastPaperSource })
                  }
                  options={PAST_PAPER_SOURCES.map((source) => ({
                    value: source.id,
                    label: source.label,
                  }))}
                  ariaLabel="Paper source"
                  tooltip={selectedSource.hint}
                  icon={<Globe2 className="h-4 w-4" />}
                  disabled={locked}
                  className="w-full"
                />
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                  {selectedSource.hint}
                </p>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  File naming
                </p>
                <div
                  className="grid gap-2 sm:grid-cols-2"
                  role="group"
                  aria-label="File naming"
                >
                  {PAST_PAPER_NAMINGS.map((entry) => (
                    <SegmentedOption
                      key={entry.id}
                      active={options.naming === entry.id}
                      disabled={locked}
                      tooltip={entry.tip}
                      onClick={() =>
                        patchOptions({ naming: entry.id as PastPaperNaming })
                      }
                      title={entry.label}
                      subtitle={entry.example}
                    />
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-2 text-xs font-medium text-muted-foreground">
                  Folder layout
                </p>
                <div
                  className="grid gap-2 sm:grid-cols-2"
                  role="group"
                  aria-label="Folder layout"
                >
                  {PAST_PAPER_LAYOUTS.map((entry) => (
                    <SegmentedOption
                      key={entry.id}
                      active={options.layout === entry.id}
                      disabled={locked}
                      tooltip={entry.tip}
                      onClick={() =>
                        patchOptions({ layout: entry.id as PastPaperLayout })
                      }
                      title={entry.label}
                      subtitle={
                        entry.id === "folders"
                          ? "2024-May-June/ + Yearlies.pdf"
                          : "0610 IGCSE Biology/*.pdf"
                      }
                    />
                  ))}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                  {selectedLayout.tip}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Plan + start ----------------------------------------------- */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
            className="space-y-3"
          >
            <div className="rounded-2xl border border-border/60 bg-card/70 p-4 shadow-sm backdrop-blur-md">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 text-sm font-medium">
                  <ListChecks className="h-4 w-4 text-primary" />
                  Fetch plan
                </span>
                <span
                  className={cn(
                    "text-xs font-semibold tabular-nums",
                    tooManySessions ? "text-destructive" : "text-muted-foreground"
                  )}
                >
                  {jobs.length} series
                </span>
              </div>

              <div className="mt-2 flex flex-wrap gap-1.5">
                {selectedSubjects.map((subject) => (
                  <span
                    key={subject.code}
                    className="inline-flex items-center gap-1 rounded-lg border border-border/50 bg-muted/30 px-2 py-1 text-[11px] text-muted-foreground"
                  >
                    <span className="font-medium text-foreground">
                      {subject.code}
                    </span>
                    {subject.name.replace(`${subject.level} `, "")}
                    <span className="tabular-nums text-muted-foreground/80">
                      · {perSubjectCounts.get(subject.code) ?? 0}
                    </span>
                  </span>
                ))}
              </div>

              <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
                {yearsLabel} ·{" "}
                {options.seasons.map((s) => seasonShort(s)).join(", ")} ·{" "}
                {options.kinds.map((k) => k.toUpperCase()).join(" + ")} ·{" "}
                {selectedSource.id === "auto" ? "all sources" : selectedSource.label}{" "}
                · {selectedNaming.label.toLowerCase()} naming ·{" "}
                {selectedLayout.label.toLowerCase()}
              </p>

              {tooManySessions && (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs leading-relaxed text-destructive">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    That is {jobs.length} series. Keep each batch to{" "}
                    {MAX_PAST_PAPER_SESSIONS} series or fewer — narrow the years,
                    exam series or subjects.
                  </span>
                </p>
              )}
              {!tooManySessions && largeBatch && (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-xs leading-relaxed text-warning">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    Large batch: roughly {estimateLow}–{estimateHigh} minutes and{" "}
                    {jobs.length} server requests. The original fetcher pauses 3 s
                    after every download, so this is normal — you can stop halfway.
                  </span>
                </p>
              )}
              {jobs.length === 0 && options.subjects.length > 0 && (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    No exam series match these choices (for example March before
                    2015, or Oct/Nov 2026 while those papers are still unreleased).
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="glow"
                size="lg"
                onClick={() => void startRun()}
                disabled={!canStart}
                className="min-w-40 flex-1"
              >
                {busy && runState !== "merging" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Fetching…
                  </>
                ) : runState === "merging" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Merging yearlies…
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Fetch papers
                  </>
                )}
              </Button>
              {busy && (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={stopRun}
                  data-tooltip="Stop the current request and cancel the remaining series. Papers already received stay available to download."
                >
                  <Square className="h-4 w-4" />
                  Stop
                </Button>
              )}
            </div>
          </motion.div>
        </motion.div>

        {/* ================================================================
            Right column — progress, log, results
        ================================================================ */}
        <div className="min-w-0 space-y-5">
          <motion.div
            ref={progressRef}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.06 }}
            className="scroll-mt-24"
          >
            <Card className="min-w-0 overflow-hidden">
              <CardHeader className="space-y-1.5 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Terminal className="h-4 w-4 text-primary" />
                    Fetch progress
                  </CardTitle>
                  <RunStatusPill state={runState} />
                </div>
                <CardDescription>
                  {runState === "idle"
                    ? "Nothing has been fetched yet. Choose your papers on the left and press Fetch papers."
                    : runState === "running"
                      ? `Series ${Math.min(finishedJobs + 1, runJobs.length)} of ${runJobs.length} · ${rawFiles.length} PDF${rawFiles.length === 1 ? "" : "s"} received so far.`
                      : runState === "merging"
                        ? "All series finished. Merging the collected PDFs into yearly files in your browser…"
                        : runState === "done"
                          ? "Every series has been requested. Your papers are ready below."
                          : runState === "cancelled"
                            ? "The batch was stopped before it finished. Papers that already arrived are kept below."
                            : "The batch stopped early. Papers that already arrived are kept below."}
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {runState === "idle" && runJobs.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border/70 bg-muted/15 px-4 py-8 text-center">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                      <FileText className="h-5 w-5" />
                    </div>
                    <p className="mt-3 text-sm font-medium">
                      Your papers will appear here
                    </p>
                    <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-muted-foreground">
                      Each series streams its PDFs to this tab as soon as it
                      finishes. Keep this tab open while a batch runs — closing it
                      cancels the request and clears the temporary files.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Progress bar */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                        <span className="truncate">
                          {runState === "merging"
                            ? mergeLabel
                              ? `Merging ${mergeLabel}`
                              : "Merging yearly PDFs…"
                            : `${finishedJobs} of ${runJobs.length} series finished`}
                        </span>
                        <span className="shrink-0 font-medium tabular-nums text-foreground">
                          {runState === "merging" ? "100%" : `${progressPercent}%`}
                        </span>
                      </div>
                      <div
                        className="h-2 overflow-hidden rounded-full bg-muted/70"
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={runState === "merging" ? 100 : progressPercent}
                      >
                        <motion.div
                          className="h-full rounded-full bg-primary"
                          initial={false}
                          animate={{
                            width: `${runState === "merging" ? 100 : progressPercent}%`,
                          }}
                          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                        <span>
                          <span className="font-medium text-foreground">
                            {rawFiles.length}
                          </span>{" "}
                          PDF{rawFiles.length === 1 ? "" : "s"}
                        </span>
                        <span>
                          <span className="font-medium text-foreground">
                            {formatPastPaperBytes(
                              rawFiles.reduce((sum, file) => sum + file.size, 0)
                            )}
                          </span>{" "}
                          received
                        </span>
                        {mergedFiles.length > 0 && (
                          <span>
                            <span className="font-medium text-foreground">
                              {mergedFiles.length}
                            </span>{" "}
                            merged{" "}
                            {mergedFiles.length === 1 ? "yearly" : "yearlies"}
                          </span>
                        )}
                        {failedJobs.length > 0 && (
                          <span className="text-destructive">
                            {failedJobs.length} failed
                          </span>
                        )}
                        {emptyJobs.length > 0 && (
                          <span>{emptyJobs.length} empty</span>
                        )}
                      </div>
                    </div>

                    {runError && (
                      <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-xs leading-relaxed text-destructive">
                        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                        <div className="min-w-0">
                          <p className="font-medium">{runError}</p>
                          <p className="mt-0.5 text-destructive/85">
                            {runState === "cancelled"
                              ? "Remaining series were skipped."
                              : "Remaining series were skipped. You can try again, or narrow the batch."}
                          </p>
                        </div>
                      </div>
                    )}

                    {runState === "done" &&
                      rawFiles.length === 0 &&
                      failedJobs.length === 0 && (
                        <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/25 px-3.5 py-3 text-xs leading-relaxed text-muted-foreground">
                          <Info className="mt-0.5 h-4 w-4 shrink-0" />
                          <span>
                            No papers were returned for these choices. The exam
                            series may not exist yet or the sources may not list
                            them — try another series, year or paper type.
                          </span>
                        </div>
                      )}

                    {/* Per-series list */}
                    <div className="scroll-panel max-h-72 space-y-1 overflow-y-auto pr-1">
                      {runJobs.map((job) => {
                        const state = jobStates[job.id];
                        if (!state) return null;
                        return (
                          <div
                            key={job.id}
                            className={cn(
                              "rounded-xl px-2.5 py-2 transition-colors",
                              state.status === "running"
                                ? "bg-primary/10"
                                : "bg-muted/20"
                            )}
                          >
                            <div className="flex items-center gap-2.5">
                              <JobStatusIcon status={state.status} />
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium">
                                  {job.code} {job.subjectName}
                                </p>
                                <p className="truncate text-[11px] text-muted-foreground">
                                  {job.year} · {seasonShort(job.season)} ·{" "}
                                  {job.level}
                                </p>
                              </div>
                              <div className="shrink-0 text-right text-[11px] text-muted-foreground">
                                {state.status === "queued" && "Queued"}
                                {state.status === "running" && "Fetching…"}
                                {state.status === "done" &&
                                  `${state.files} PDF${state.files === 1 ? "" : "s"} · ${formatPastPaperBytes(state.bytes)}`}
                                {state.status === "empty" && "No match"}
                                {state.status === "cancelled" &&
                                  (state.message ?? "Skipped")}
                                {state.status === "error" && (
                                  <span className="font-medium text-destructive">
                                    Failed
                                  </span>
                                )}
                              </div>
                            </div>
                            {state.status === "error" && state.message && (
                              <p className="mt-1 pl-6 text-[11px] leading-relaxed text-destructive">
                                {state.message}
                              </p>
                            )}
                            {state.status === "empty" && state.message && (
                              <p className="mt-1 pl-6 text-[11px] leading-relaxed text-muted-foreground">
                                {state.message}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Activity log */}
                <div className="rounded-2xl border border-border/60 bg-muted/15">
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setLogOpen((open) => !open)}
                      aria-expanded={logOpen}
                      aria-controls="past-papers-log"
                      className="flex min-w-0 items-center gap-2 rounded-lg px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Terminal className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        Activity log
                        {logs.length > 0 ? ` · ${logs.length} line${logs.length === 1 ? "" : "s"}` : ""}
                      </span>
                      <motion.span
                        animate={{ rotate: logOpen ? 0 : -90 }}
                        transition={{ duration: 0.18 }}
                        className="flex shrink-0"
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </motion.span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={downloadLog}
                        disabled={logs.length === 0 && logFiles.length === 0}
                        data-tooltip="Download the full run log as a .txt file"
                        aria-label="Download activity log as .txt"
                        className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span className="font-mono">.txt</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void copyLog()}
                        disabled={logs.length === 0}
                        data-tooltip="Copy the activity log"
                        aria-label="Copy activity log"
                        className="flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-background/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </button>
                    </div>
                  </div>

                  <AnimatedCollapse
                    open={logOpen}
                    id="past-papers-log"
                    className="border-t border-border/50"
                  >
                    <div
                      ref={logPanelRef}
                      className="scroll-panel console-log h-56 overflow-y-auto overscroll-contain px-3 py-2.5 font-mono text-[11px] leading-relaxed"
                    >
                      {logs.length === 0 ? (
                        <p className="console-muted">
                          {busy
                            ? "Waiting for the fetcher to report…"
                            : "No activity yet. Log lines from the fetcher will stream here while it runs."}
                        </p>
                      ) : (
                        logs.map((entry) => (
                          <p
                            key={entry.id}
                            className={cn(
                              "whitespace-pre-wrap break-words",
                              entry.line.startsWith("!!")
                                ? "text-red-300"
                                : entry.line.startsWith("==")
                                  ? "text-sky-300"
                                  : entry.line.startsWith("--")
                                    ? "text-emerald-300"
                                    : entry.line.startsWith("get")
                                      ? "text-emerald-300/90"
                                      : entry.line.startsWith("bad")
                                        ? "text-amber-300"
                                        : undefined
                            )}
                          >
                            {entry.line}
                          </p>
                        ))
                      )}
                    </div>
                  </AnimatedCollapse>
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Results ---------------------------------------------------- */}
          <AnimatePresence initial={false}>
            {files.length > 0 && (
              <motion.div
                key="results"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
              >
                <Card className="min-w-0 overflow-hidden">
                  <CardHeader className="space-y-3 pb-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <CardTitle className="flex items-center gap-2 text-base">
                          <FolderTree className="h-4 w-4 text-primary" />
                          Your papers
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {rawFiles.length} PDF{rawFiles.length === 1 ? "" : "s"}
                          {mergedFiles.length > 0
                            ? ` + ${mergedFiles.length} merged ${mergedFiles.length === 1 ? "yearly" : "yearlies"}`
                            : ""}{" "}
                          · {formatPastPaperBytes(rawFiles.reduce((sum, file) => sum + file.size, 0))}
                          {runState === "merging" ? " · building merges…" : ""}
                        </CardDescription>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={clearResults}
                          disabled={busy || zipBusy}
                          data-tooltip="Discard every PDF from this tab's memory."
                        >
                          <Trash2 className="h-4 w-4" />
                          Clear
                        </Button>
                        <Button
                          variant="default"
                          size="sm"
                          onClick={() => void downloadZip()}
                          disabled={zipBusy || busy || !runOptions}
                        >
                          {zipBusy ? (
                            <>
                              <Loader2 className="h-4 w-4 animate-spin" />
                              Building ZIP {zipProgress}%
                            </>
                          ) : (
                            <>
                              <FileArchive className="h-4 w-4" />
                              {runState === "done"
                                ? "Download ZIP"
                                : "Download partial ZIP"}
                            </>
                          )}
                        </Button>
                      </div>
                    </div>
                    {runState === "merging" && (
                      <div className="flex items-center gap-2 rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs text-primary">
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        <span className="min-w-0 truncate">
                          Merging yearly PDFs in your browser
                          {mergeLabel ? ` — ${mergeLabel}` : "…"}
                        </span>
                      </div>
                    )}
                    {(runState === "cancelled" || runState === "error") && (
                      <p className="flex items-start gap-2 rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-[11px] leading-relaxed text-warning">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          Partial batch: yearly merges are only built after every
                          series finishes. Downloading now zips the individual PDFs
                          that already arrived.
                        </span>
                      </p>
                    )}
                  </CardHeader>

                  <CardContent className="pt-0">
                    <div className="scroll-panel max-h-[32rem] space-y-4 overflow-y-auto pr-1">
                      {resultGroups.map((group) => (
                        <div
                          key={group.root}
                          className="rounded-2xl border border-border/50 bg-muted/10 p-3"
                        >
                          <p className="mb-2 flex items-center gap-2 px-1 font-mono text-xs font-semibold text-foreground/90">
                            <FolderTree className="h-3.5 w-3.5 shrink-0 text-primary" />
                            <span className="truncate">{group.root}</span>
                          </p>

                          {group.merged.length > 0 && (
                            <div className="mb-3 space-y-1">
                              <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-primary/80">
                                Merged yearlies
                              </p>
                              {group.merged.map((file) => (
                                <FileRow
                                  key={file.id}
                                  file={file}
                                  onDownload={downloadFile}
                                />
                              ))}
                            </div>
                          )}

                          {group.sessions.map((session) => (
                            <div key={session.session} className="mt-2 space-y-1">
                              <p className="px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                {session.session}
                              </p>
                              {session.files.map((file) => (
                                <FileRow
                                  key={file.id}
                                  file={file}
                                  onDownload={downloadFile}
                                />
                              ))}
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>

                    <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-muted-foreground">
                      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>
                        These files live only in this tab&apos;s memory. Closing the
                        tab (or pressing Clear) discards them and aborts any request
                        still running. Anything you download is saved by your browser
                        to your own Downloads folder.
                      </span>
                    </p>
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Honest notes ---------------------------------------------- */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            <Card className="min-w-0">
              <CardHeader className="space-y-1.5 pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Shield className="h-4 w-4 text-primary" />
                  Before you fetch
                </CardTitle>
                <CardDescription>
                  How this feature behaves, what it costs, and what happens to
                  your files.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-xs leading-relaxed text-muted-foreground">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      Nothing is stored.
                    </span>{" "}
                    On the server each series writes only into a throw-away temp
                    folder that is deleted the moment the request finishes, fails
                    or is stopped. In the browser the PDFs stay in this tab&apos;s
                    memory — no database, no blob storage, no index.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      Same rules as the original fetcher.
                    </span>{" "}
                    Identical subject list, paper ranges, source fallback order,
                    retry and 3-second pacing, naming and yearly merges. March
                    series only exist from 2015 and not for O-Level subjects;
                    Oct/Nov 2026 is skipped until those papers are released.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      One series per request, ~4.5 minutes max.
                    </span>{" "}
                    A series with many paper types can run long; if one times out,
                    everything it already sent is kept. Try fewer paper types or a
                    single subject.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      Vercel Hobby usage.
                    </span>{" "}
                    Fetching is request-driven and free while idle, but every
                    series uses function invocations, active CPU, provisioned
                    memory and data transfer. A 36-PDF series is roughly 35–40 MB
                    in and out. Big batches are therefore capped at{" "}
                    {MAX_PAST_PAPER_SESSIONS} series — for whole-archive downloads,
                    run the original fetcher locally instead. Hobby blocks overage
                    rather than billing it, so the site would simply refuse new
                    requests for a while.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      Chime when a background tab finishes.
                    </span>{" "}
                    If you switch tabs while a batch runs, a gentle chime plays
                    three times — at 0, 5 and 10 seconds once everything is
                    done. Coming back to the tab stops the remaining chimes.
                    Switch tabs rather than closing the tab: closing it cancels
                    the batch and discards the files.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                  <p>
                    <span className="font-medium text-foreground">
                      Availability is up to the sources.
                    </span>{" "}
                    Papers come from third-party sites through the same fallback
                    chain; missing files are skipped and recorded in{" "}
                    <span className="font-mono">missing.log</span> inside the ZIP.
                  </p>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
