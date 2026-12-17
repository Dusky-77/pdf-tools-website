"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  FileText,
  X,
  Download,
  Package,
  Loader2,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Search,
  Copy,
  FileDown,
  GraduationCap,
  ShieldCheck,
  ChevronDown,
  ListChecks,
  Layers,
  Sparkles,
  Info,
  Hash,
  Tag,
  BookOpen,
  Clock,
  Check,
  FileArchive,
  FileJson,
  SlidersHorizontal,
  ArrowUpDown,
  FileCheck,
  ClipboardCopy,
  LayoutGrid,
  ScanText,
  RotateCcw,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ThemedSelect } from "@/components/themed-select";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { buildMarkSchemePdf, markSchemePdfFileName, type MsPdfExportOptions } from "@/lib/markscheme-pdf";
import { cn, formatBytes } from "@/lib/utils";
import {
  type MsResult,
  type MsError,
  type MsDocument,
  type MsQuestion,
  type MsFilters,
  type MsExportOptions,
  DEFAULT_FILTERS,
  filterQuestions,
  availableTagFilters,
  sortGuidanceTags,
  modeLabel,
  docFileStem,
  pageRangeLabel,
  questionClipboardText,
  documentToText,
  documentToMarkdown,
  documentToCsv,
  documentToJson,
  documentToFullJson,
  highlightParts,
  extractPdfPages,
} from "@/lib/markscheme";

/* -------------------------------------------------------------------------- */
/* Constants & types                                                          */
/* -------------------------------------------------------------------------- */

const MAX_FILE_BYTES = 150 * 1024 * 1024;
const PAGE_SIZE = 40;

type QueueItem = {
  id: string;
  file: File;
  status: "queued" | "extracting" | "done" | "error";
  error?: string;
  errorCode?: string;
  detail?: string;
  result?: MsResult;
};

type DoneItem = QueueItem & { result: MsResult };

type Options = {
  includeGuidance: boolean;
  includeMarks: boolean;
  includePages: boolean;
  groupByQuestion: boolean;
  mcqGrid: boolean;
  questionPdf: boolean;
};

const DEFAULT_OPTIONS: Options = {
  includeGuidance: true,
  includeMarks: true,
  includePages: true,
  groupByQuestion: true,
  mcqGrid: true,
  questionPdf: true,
};

function safeLabel(label: string): string {
  return label.replace(/[^\w()-]+/g, "_");
}

/** Clipboard API with a legacy execCommand fallback for restricted contexts. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the textarea fallback
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "0";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/* -------------------------------------------------------------------------- */
/* Small presentational helpers                                               */
/* -------------------------------------------------------------------------- */

function Chip({
  children,
  tone = "default",
  className,
}: {
  children: React.ReactNode;
  tone?: "default" | "primary" | "amber" | "emerald" | "rose" | "sky" | "muted";
  className?: string;
}) {
  const tones: Record<string, string> = {
    default: "border-border/70 bg-muted/60 text-foreground/80",
    primary: "border-primary/30 bg-primary/10 text-primary",
    amber:
      "border-amber-600/40 bg-amber-50 text-amber-900 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200",
    emerald:
      "border-emerald-700/35 bg-emerald-50 text-emerald-900 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-200",
    rose: "border-rose-600/35 bg-rose-50 text-rose-900 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-200",
    sky: "border-sky-700/35 bg-sky-50 text-sky-900 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-200",
    muted: "border-transparent bg-muted/70 text-muted-foreground",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-5 whitespace-nowrap",
        tones[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

function Marked({ text, query }: { text: string; query: string }) {
  const parts = useMemo(() => highlightParts(text, query), [text, query]);
  if (!query.trim()) return <>{text}</>;
  return (
    <>
      {parts.map((p, i) =>
        p.hit ? (
          <mark key={i} className="rounded bg-primary/20 px-0.5 text-foreground">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </>
  );
}

function OptionRow({
  icon: Icon,
  label,
  description,
  checked,
  onCheckedChange,
  supported,
  reason,
  disabled,
}: {
  icon: LucideIcon;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  supported: boolean;
  reason: string;
  disabled?: boolean;
}) {
  const off = !supported;
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border p-3 transition-colors",
        off
          ? "border-dashed border-border/60 bg-muted/20"
          : "border-border/60 bg-card/50 hover:border-primary/25"
      )}
      data-tooltip={off ? reason : undefined}
    >
      <div
        className={cn(
          "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
          off ? "bg-muted text-muted-foreground/60" : "bg-primary/10 text-primary"
        )}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <label
            htmlFor={`opt-${label.replace(/\s+/g, "-").toLowerCase()}`}
            className={cn(
              "text-sm font-medium leading-tight",
              off ? "text-muted-foreground" : "cursor-pointer"
            )}
          >
            {label}
          </label>
          {off && (
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Not in file
            </span>
          )}
        </div>
        <p className={cn("mt-1 text-xs leading-relaxed", off ? "text-muted-foreground/70" : "text-muted-foreground")}>
          {off ? reason : description}
        </p>
      </div>
      <Switch
        id={`opt-${label.replace(/\s+/g, "-").toLowerCase()}`}
        checked={!off && checked}
        disabled={off || disabled}
        onCheckedChange={onCheckedChange}
        aria-label={label}
        className="mt-1"
      />
    </div>
  );
}

function StatusPill({ item }: { item: QueueItem }) {
  if (item.status === "extracting") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-primary">
        <Loader2 className="h-3 w-3 animate-spin" /> Extracting…
      </span>
    );
  }
  if (item.status === "done" && item.result) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" />
        {item.result.documentCount > 1
          ? `${item.result.documentCount} papers detected`
          : `${item.result.documents[0]?.stats.questionCount ?? 0} questions`}
      </span>
    );
  }
  if (item.status === "error") {
    const notCambridge = item.errorCode === "NOT_CAMBRIDGE";
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-300">
        {notCambridge ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
        {notCambridge ? "Rejected · not Cambridge" : item.errorCode === "NO_QUESTIONS" ? "No questions found" : "Failed"}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
      <Clock className="h-3 w-3" /> Queued
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Question card                                                              */
/* -------------------------------------------------------------------------- */

function QuestionCard({
  q,
  options,
  query,
  onCopy,
  onPdf,
  pdfBusy,
}: {
  q: MsQuestion;
  options: Options;
  query: string;
  onCopy: (q: MsQuestion) => void;
  onPdf: (q: MsQuestion) => void;
  pdfBusy: string | null;
}) {
  const showMarks = options.includeMarks && q.marks != null;
  const showPages = options.includePages;
  const showGuidance = options.includeGuidance && q.hasGuidance;
  const tags = sortGuidanceTags(q.guidanceTags || []);
  const isPdfBusy = pdfBusy === `pdf:${q.id}`;
  const hasAnswer = Boolean(q.answer && q.answer.trim());

  return (
    <Card className="overflow-hidden border-border/50 bg-card/70 transition-colors hover:border-primary/25">
      <CardContent className="p-0">
        <div className="flex flex-wrap items-center gap-2 border-b border-border/40 bg-muted/25 px-4 py-2.5 sm:px-5">
          <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-primary/12 px-2 text-sm font-semibold text-primary">
            {q.label}
          </span>
          {showMarks && (
            <Chip tone="primary" className="font-semibold">
              {q.marks} {q.marks === 1 ? "mark" : "marks"}
              {q.marksEstimated && <span className="font-normal opacity-70">est.</span>}
            </Chip>
          )}
          {q.isMcq && q.mcqAnswer && <Chip tone="emerald">Key: {q.mcqAnswer}</Chip>}
          {q.section && (
            <Chip tone="sky">
              <BookOpen className="h-3 w-3" />
              {q.section}
            </Chip>
          )}
          {showGuidance &&
            tags.slice(0, 4).map((t) => (
              <Chip key={t} tone="amber" className="font-mono text-[10px] uppercase tracking-wide">
                {t}
              </Chip>
            ))}
          {showGuidance && tags.length > 4 && (
            <span className="text-[11px] text-muted-foreground">+{tags.length - 4}</span>
          )}
          <span className="ml-auto flex items-center gap-1.5">
            {showPages && (
              <span className="mr-1 inline-flex items-center gap-1 text-[11px] tabular-nums text-muted-foreground">
                <FileText className="h-3 w-3" />
                {pageRangeLabel(q)}
              </span>
            )}
            <button
              type="button"
              onClick={() => onCopy(q)}
              data-tooltip="Copy question"
              aria-label={`Copy question ${q.label}`}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {options.questionPdf && (
              <button
                type="button"
                onClick={() => onPdf(q)}
                disabled={isPdfBusy}
                data-tooltip="Download these pages as a PDF"
                aria-label={`Download question ${q.label} as PDF`}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isPdfBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileDown className="h-3.5 w-3.5" />}
              </button>
            )}
          </span>
        </div>

        <div className="space-y-3.5 px-4 py-4 sm:px-5">
          {q.isMcq ? (
            <div className="flex items-center gap-3">
              <span className="text-xs uppercase tracking-wide text-muted-foreground">Answer</span>
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-base font-bold text-emerald-700 dark:text-emerald-300">
                {q.mcqAnswer || q.answer || "–"}
              </span>
              {showGuidance && q.guidance && (
                <span className="text-sm text-muted-foreground">
                  <Marked text={q.guidance} query={query} />
                </span>
              )}
            </div>
          ) : hasAnswer ? (
            <p className="whitespace-pre-line break-words text-[0.925rem] leading-relaxed text-foreground/90">
              <Marked text={q.answer || ""} query={query} />
            </p>
          ) : (
            <p className="text-sm italic text-muted-foreground">No answer text extracted for this row.</p>
          )}

          {showGuidance && q.guidance && (
            <div className="rounded-xl border border-amber-600/40 bg-amber-50 px-3.5 py-3 dark:border-amber-400/25 dark:bg-amber-400/[0.07]">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-200">
                <Info className="h-3.5 w-3.5" />
                Guidance
              </div>
              <p className="whitespace-pre-line break-words text-sm leading-relaxed text-foreground/85">
                <Marked text={q.guidance} query={query} />
              </p>
            </div>
          )}

          {showGuidance && q.extra && (
            <div className="rounded-xl border border-sky-700/30 bg-sky-50 px-3.5 py-3 dark:border-sky-400/25 dark:bg-sky-400/[0.07]">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-800 dark:text-sky-200">
                <FileText className="h-3.5 w-3.5" />
                Additional notes
              </div>
              <p className="whitespace-pre-line break-word text-sm leading-relaxed text-foreground/85">
                <Marked text={q.extra} query={query} />
              </p>
            </div>
          )}

          {!options.includeGuidance && q.hasGuidance && (
            <p className="text-[11px] italic text-muted-foreground">
              Guidance hidden — turn on “Include guidance notes” to show it.
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Page                                                                       */
/* -------------------------------------------------------------------------- */

export default function MarkschemePage() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeDocIdx, setActiveDocIdx] = useState(0);
  const [running, setRunning] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [filters, setFilters] = useState<MsFilters>(DEFAULT_FILTERS);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [optionsOpenMobile, setOptionsOpenMobile] = useState(false);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  /* ----------------------------- derived data ---------------------------- */

  const doneItems = useMemo(
    () => items.filter((it): it is DoneItem => it.status === "done" && Boolean(it.result)),
    [items]
  );
  const activeDone: DoneItem | undefined =
    doneItems.find((it) => it.id === activeId) ?? doneItems[0];
  const docs: MsDocument[] = activeDone?.result.documents ?? [];
  const docIndex = Math.min(activeDocIdx, Math.max(0, docs.length - 1));
  const doc: MsDocument | undefined = docs[docIndex];

  const caps = doc?.capabilities;
  const capGuidance = Boolean(caps?.guidance && doc && doc.stats.withGuidance > 0);
  const capMarks = Boolean(caps?.marks && doc && doc.stats.withMarks > 0);
  const capPages = Boolean(doc && doc.questions.some((q) => q.pageStart >= 1));
  const capGroups = Boolean(caps?.groups && doc && doc.groups.length > 1);
  const capMcq = Boolean(doc && doc.kind === "mcq");
  const capQuestionPdf = Boolean(doc && capPages && activeDone?.file);
  const capBundle = docs.length > 1;

  const exportOpts: MsExportOptions = useMemo(
    () => ({
      includeGuidance: options.includeGuidance && capGuidance,
      includeMarks: options.includeMarks && capMarks,
      includePages: options.includePages && capPages,
    }),
    [options.includeGuidance, options.includeMarks, options.includePages, capGuidance, capMarks, capPages]
  );

  const effectiveFilters: MsFilters = useMemo(() => {
    const f = { ...filters };
    if (!capGuidance && f.guidance !== "all") f.guidance = "all";
    if (!capMarks && f.marks !== "all") f.marks = "all";
    if (!capMarks && f.sort !== "original") f.sort = "original";
    return f;
  }, [filters, capGuidance, capMarks]);

  const filtered = useMemo(
    () => (doc ? filterQuestions(doc, doc.questions, effectiveFilters) : []),
    [doc, effectiveFilters]
  );
  const shown = filtered.slice(0, visibleCount);
  const tagFilters = useMemo(() => (doc ? availableTagFilters(doc) : []), [doc]);
  const tagCounts = useMemo(() => doc?.stats.guidanceTags ?? {}, [doc]);
  const hasActiveFilters =
    effectiveFilters.query.trim() !== "" ||
    effectiveFilters.marks !== "all" ||
    effectiveFilters.guidance !== "all" ||
    effectiveFilters.sort !== "original";
  const useGroupHeaders =
    options.groupByQuestion && capGroups && effectiveFilters.sort === "original" && (doc?.kind ?? "structured") !== "mcq";
  const showMcqGrid = capMcq && options.mcqGrid;
  const groupInfoByLabel = useMemo(() => {
    const map = new Map<string, { marks: number | null; count: number }>();
    doc?.groups.forEach((g) => map.set(g.label, { marks: g.marks, count: g.count }));
    return map;
  }, [doc]);

  /* ------------------------------- effects ------------------------------- */

  // Filters and pagination are reset explicitly by the handlers that switch
  // document (selectDoc, queue click, extraction completion, removal) and by
  // patchFilters below — no state-syncing effects needed.

  /* ------------------------------- uploads ------------------------------- */

  const onFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const valid: QueueItem[] = [];
    const skipped: string[] = [];
    setItems((prev) => {
      const seen = new Set(prev.map((p) => `${p.file.name}:${p.file.size}`));
      for (const f of incoming) {
        if (!f.name.toLowerCase().endsWith(".pdf") && !f.type.includes("pdf")) {
          skipped.push(`"${f.name}" is not a PDF`);
          continue;
        }
        if (f.size > MAX_FILE_BYTES) {
          skipped.push(`"${f.name}" exceeds the 150 MB limit`);
          continue;
        }
        const key = `${f.name}:${f.size}`;
        if (seen.has(key)) {
          skipped.push(`"${f.name}" is already in the queue`);
          continue;
        }
        seen.add(key);
        valid.push({ id: crypto.randomUUID(), file: f, status: "queued" });
      }
      if (valid.length === 0) return prev;
      return [...prev, ...valid];
    });

    if (skipped.length > 0) {
      toast.error(skipped.length === 1 ? skipped[0] : `Skipped ${skipped.length} files`, {
        description: skipped.length > 1 ? skipped.slice(0, 3).join(" · ") : undefined,
      });
    }
    if (valid.length === 1) {
      toast.success(`Added: ${valid[0].file.name}`);
    } else if (valid.length > 1) {
      toast.success(`Added ${valid.length} PDFs to the queue`);
    }
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (running) return;
    if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files);
  };

  const resetView = () => {
    setFilters(DEFAULT_FILTERS);
    setVisibleCount(PAGE_SIZE);
  };

  const patchFilters = (patch: Partial<MsFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setVisibleCount(PAGE_SIZE);
  };

  const removeItem = (id: string) => {
    if (running) return;
    setItems((prev) => prev.filter((it) => it.id !== id));
    if (activeId === id) {
      setActiveId(null);
      setActiveDocIdx(0);
      resetView();
    }
  };

  const clearAll = () => {
    if (running) return;
    setItems([]);
    setActiveId(null);
    setActiveDocIdx(0);
    resetView();
  };

  const selectDoc = (idx: number) => {
    setActiveDocIdx(idx);
    resetView();
  };

  const selectQueueItem = (id: string) => {
    const target = items.find((it) => it.id === id);
    if (!target || target.status !== "done") return;
    setActiveId(id);
    setActiveDocIdx(0);
    resetView();
  };

  /* ------------------------------ extraction ----------------------------- */

  const extractAll = async () => {
    if (running) return;
    const queue = items.filter((it) => it.status === "queued" || it.status === "error");
    if (queue.length === 0) {
      toast.info("Nothing to extract — add a Cambridge mark scheme PDF first.");
      return;
    }
    setRunning(true);
    let success = 0;
    let rejected = 0;
    let notCambridge = 0;
    let firstSuccessId: string | null = null;

    try {
      for (const snap of queue) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === snap.id
              ? { ...it, status: "extracting", error: undefined, errorCode: undefined, detail: undefined }
              : it
          )
        );
        try {
          const form = new FormData();
          form.append("file", snap.file);
          const res = await fetch("/api/markscheme", { method: "POST", body: form });
          const raw = await res.text();
          let data: MsResult | MsError | null = null;
          try {
            data = JSON.parse(raw) as MsResult | MsError;
          } catch {
            data = null;
          }
          if (!data || typeof data !== "object") {
            if (res.status === 413) {
              throw new Error(
                "This PDF is larger than the 4.5 MB limit of this Vercel deployment. Try a smaller PDF, or run the app locally for large files."
              );
            }
            throw new Error(`Unexpected server response (HTTP ${res.status}).`);
          }
          if (res.ok && data.ok) {
            const result = data as MsResult;
            setItems((prev) =>
              prev.map((it) => (it.id === snap.id ? { ...it, status: "done", result } : it))
            );
            success++;
            if (!firstSuccessId) firstSuccessId = snap.id;
          } else {
            const err = data as MsError;
            if (err.code === "NOT_CAMBRIDGE") notCambridge++;
            rejected++;
            setItems((prev) =>
              prev.map((it) =>
                it.id === snap.id
                  ? {
                      ...it,
                      status: "error",
                      error: err.error || "Extraction failed",
                      errorCode: err.code,
                      detail: err.detail,
                    }
                  : it
              )
            );
          }
        } catch (e) {
          rejected++;
          setItems((prev) =>
            prev.map((it) =>
              it.id === snap.id
                ? {
                    ...it,
                    status: "error",
                    error: e instanceof Error ? e.message : "Network error while extracting.",
                    errorCode: "NETWORK",
                  }
                : it
            )
          );
        }
      }
    } finally {
      setRunning(false);
    }

    if (firstSuccessId) {
      const processedIds = new Set(queue.map((q) => q.id));
      const successId = firstSuccessId;
      setActiveId((prev) => (prev && !processedIds.has(prev) ? prev : successId));
      setActiveDocIdx(0);
      resetView();
      if (typeof window !== "undefined" && window.innerWidth < 1024) {
        window.setTimeout(() => resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
      }
    }

    if (success > 0 && rejected === 0) {
      toast.success(success === 1 ? "Extraction complete" : `Extracted ${success} PDFs`);
    } else if (success > 0 && rejected > 0) {
      toast.warning(`Extracted ${success}, rejected ${rejected}`, {
        description: notCambridge > 0 ? `${notCambridge} file(s) were not Cambridge mark schemes.` : undefined,
      });
    } else if (rejected > 0) {
      toast.error(
        notCambridge > 0 && notCambridge === rejected
          ? "Nothing extracted — only Cambridge mark schemes are accepted"
          : "Extraction failed",
        { description: "See the queue for the reason on each file." }
      );
    }
  };

  /* ------------------------------- actions ------------------------------- */

  const setOpt = <K extends keyof Options>(key: K, value: Options[K]) =>
    setOptions((prev) => ({ ...prev, [key]: value }));

  const copyQuestion = async (q: MsQuestion) => {
    if (await copyText(questionClipboardText(q))) {
      toast.success(`Copied question ${q.label}`);
    } else {
      toast.error("Could not access the clipboard", {
        description: "Your browser blocked clipboard access — use the TXT or Markdown download instead.",
      });
    }
  };

  const downloadQuestionPdf = async (q: MsQuestion) => {
    if (!activeDone || !doc) return;
    setBusyAction(`pdf:${q.id}`);
    try {
      const pages = q.pages.length ? q.pages : [q.pageStart, q.pageEnd];
      const blob = await extractPdfPages(activeDone.file, pages);
      saveAs(blob, `${docFileStem(doc)}_Q${safeLabel(q.label)}.pdf`);
    } catch (e) {
      toast.error("PDF export failed", {
        description: e instanceof Error ? e.message : "Could not read the source PDF.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const downloadQuestionPdfsZip = async () => {
    if (!activeDone || !doc) return;
    if (filtered.length === 0) {
      toast.error("No questions match the current filters.");
      return;
    }
    setBusyAction("zip-pdfs");
    try {
      const { PDFDocument } = await import("pdf-lib");
      const stem = docFileStem(doc);
      const zip = new JSZip();
      const folder = zip.folder(`${stem}_question-pdfs`);
      if (!folder) throw new Error("Could not create ZIP folder");
      const src = await PDFDocument.load(await activeDone.file.arrayBuffer(), {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      const total = src.getPageCount();
      const cache = new Map<string, Uint8Array>();
      let count = 0;

      for (const q of filtered) {
        const pages = [...new Set((q.pages.length ? q.pages : [q.pageStart, q.pageEnd]).filter((p) => p >= 1 && p <= total))].sort(
          (a, b) => a - b
        );
        if (pages.length === 0) continue;
        const key = pages.join(",");
        let bytes = cache.get(key);
        if (!bytes) {
          const out = await PDFDocument.create();
          const copied = await out.copyPages(src, pages.map((p) => p - 1));
          copied.forEach((p) => out.addPage(p));
          bytes = await out.save();
          cache.set(key, bytes);
        }
        folder.file(`${stem}_Q${safeLabel(q.label)}.pdf`, bytes);
        count++;
      }

      if (count === 0) {
        toast.error("None of the visible questions had usable page references.");
        return;
      }
      const blob = await zip.generateAsync({ type: "blob" });
      saveAs(blob, `${stem}_question-pdfs.zip`);
      toast.success(`Zipped ${count} question PDFs`);
    } catch (e) {
      toast.error("PDF bundle failed", {
        description: e instanceof Error ? e.message : "Could not read the source PDF.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const copyVisibleText = async () => {
    if (!doc) return;
    if (filtered.length === 0) {
      toast.error("No questions match the current filters.");
      return;
    }
    if (await copyText(documentToText(doc, filtered, exportOpts))) {
      toast.success(`Copied ${filtered.length} question${filtered.length === 1 ? "" : "s"} as text`);
    } else {
      toast.error("Could not access the clipboard", {
        description: "Your browser blocked clipboard access — use the TXT or Markdown download instead.",
      });
    }
  };

  const downloadDoc = (kind: "txt" | "md" | "json" | "csv") => {
    if (!doc) return;
    if (filtered.length === 0) {
      toast.error("No questions match the current filters.");
      return;
    }
    const stem = docFileStem(doc);
    let content = "";
    let mime = "text/plain;charset=utf-8";
    let suffix = "";
    let ext = kind;
    switch (kind) {
      case "txt":
        content = documentToText(doc, filtered, exportOpts);
        suffix = "guidelines";
        break;
      case "md":
        content = documentToMarkdown(doc, filtered, exportOpts);
        mime = "text/markdown;charset=utf-8";
        suffix = "guidelines";
        break;
      case "json":
        content = documentToJson(doc, filtered, exportOpts);
        mime = "application/json;charset=utf-8";
        suffix = "guidelines";
        break;
      case "csv":
        content = documentToCsv(doc, filtered, exportOpts);
        mime = "text/csv;charset=utf-8";
        suffix = "guidelines";
        ext = "csv";
        break;
    }
    saveAs(new Blob([content], { type: mime }), `${stem}_${suffix}.${ext}`);
    toast.success(`Downloaded ${kind.toUpperCase()}`);
  };

  const downloadDocPdf = async () => {
    if (!doc) return;
    if (filtered.length === 0) {
      toast.error("No questions match the current filters.");
      return;
    }
    setBusyAction("pdf-doc");
    try {
      const bytes = await buildMarkSchemePdf(doc, filtered, {
        ...exportOpts,
        mcqGrid: options.mcqGrid,
        groupByQuestion: options.groupByQuestion,
      });
      saveAs(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }), markSchemePdfFileName(doc));
      toast.success("Downloaded PDF", {
        description: `${filtered.length} question${filtered.length === 1 ? "" : "s"} with marks, guidance and MCQ key.`,
      });
    } catch (e) {
      toast.error("PDF export failed", {
        description: e instanceof Error ? e.message : "Could not build the PDF.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  /**
   * Download the PDF for one queued file only, honouring the Options panel
   * (marks / guidance / page references), as opposed to the ZIP-everything
   * button which exports every file with all content included.
   */
  const downloadItemPdf = async (it: DoneItem) => {
    const itemDocs = it.result.documents;
    if (itemDocs.length === 0) return;
    setBusyAction(`pdf-item-${it.id}`);
    try {
      const optsForDoc = (d: MsDocument): MsPdfExportOptions => ({
        includeGuidance:
          options.includeGuidance && Boolean(d.capabilities?.guidance) && d.stats.withGuidance > 0,
        includeMarks: options.includeMarks && Boolean(d.capabilities?.marks) && d.stats.withMarks > 0,
        includePages: options.includePages && d.questions.some((q) => q.pageStart >= 1),
        mcqGrid: options.mcqGrid,
        groupByQuestion: options.groupByQuestion && d.groups.length > 1,
      });

      if (itemDocs.length === 1) {
        const d = itemDocs[0];
        const bytes = await buildMarkSchemePdf(d, d.questions, optsForDoc(d));
        saveAs(new Blob([bytes as unknown as BlobPart], { type: "application/pdf" }), markSchemePdfFileName(d));
        toast.success("Downloaded PDF", {
          description: `${it.file.name} — ${d.questions.length} question${d.questions.length === 1 ? "" : "s"}, using your current options.`,
        });
      } else {
        const zip = new JSZip();
        const used = new Set<string>();
        for (const d of itemDocs) {
          const bytes = await buildMarkSchemePdf(d, d.questions, optsForDoc(d));
          const base = markSchemePdfFileName(d);
          let name = base;
          let n = 2;
          while (used.has(name.toLowerCase())) name = base.replace(/\.pdf$/i, `_${n++}.pdf`);
          used.add(name.toLowerCase());
          zip.file(name, bytes);
        }
        const blob = await zip.generateAsync({ type: "blob" });
        saveAs(blob, `${docFileStem(itemDocs[0])}_bundle_guidelines.zip`);
        toast.success("Downloaded bundle PDFs", {
          description: `${itemDocs.length} PDFs for ${it.file.name}, using your current options.`,
        });
      }
    } catch (e) {
      toast.error("PDF export failed", {
        description: e instanceof Error ? e.message : "Could not build the PDF.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const downloadEverythingZip = async () => {
    if (doneItems.length === 0) return;
    setBusyAction("zip-all");
    try {
      const { PDFDocument } = await import("pdf-lib");
      const zip = new JSZip();
      const fullOpts: MsExportOptions = { includeGuidance: true, includeMarks: true, includePages: true };
      const used = new Set<string>();
      const manifest = {
        generatedBy: "PDF Tools — Markscheme Extractor",
        exportedAt: new Date().toISOString(),
        formats: ["pdf", "source-pdf", "txt", "md", "csv", "json"],
        files: [] as Array<Record<string, unknown>>,
      };
      let pdfCount = 0;

      for (const item of doneItems) {
        let src: Awaited<ReturnType<typeof PDFDocument.load>> | null = null;
        try {
          src = await PDFDocument.load(await item.file.arrayBuffer(), {
            ignoreEncryption: true,
            updateMetadata: false,
          });
        } catch {
          src = null;
        }
        const sourcePages = src ? src.getPageCount() : 0;

        for (const d of item.result.documents) {
          const base = docFileStem(d);
          let folderName = base;
          let n = 2;
          while (used.has(folderName.toLowerCase())) folderName = `${base}_${n++}`;
          used.add(folderName.toLowerCase());
          const folder = zip.folder(folderName);
          if (!folder) continue;
          folder.file(`${folderName}.txt`, documentToText(d, d.questions, fullOpts));
          folder.file(`${folderName}.md`, documentToMarkdown(d, d.questions, fullOpts));
          folder.file(`${folderName}.csv`, documentToCsv(d, d.questions, fullOpts));
          folder.file(`${folderName}.json`, documentToFullJson(d));

          // Clean, print-ready guidelines PDF built from the extracted data
          let pdfName: string | null = null;
          try {
            const pdfBytes = await buildMarkSchemePdf(d, d.questions, fullOpts);
            pdfName = `${folderName}.pdf`;
            folder.file(pdfName, pdfBytes);
            pdfCount++;
          } catch {
            pdfName = null;
          }

          // The original mark scheme pages, split out of the uploaded PDF
          let sourceName: string | null = null;
          if (src) {
            const pageIdxs: number[] = [];
            for (let p = d.pageStart; p <= d.pageEnd; p++) {
              if (p >= 1 && p <= sourcePages) pageIdxs.push(p - 1);
            }
            if (pageIdxs.length > 0) {
              try {
                const out = await PDFDocument.create();
                const copied = await out.copyPages(src, pageIdxs);
                copied.forEach((p) => out.addPage(p));
                sourceName = `${folderName}_source.pdf`;
                folder.file(sourceName, await out.save());
                pdfCount++;
              } catch {
                sourceName = null;
              }
            }
          }

          manifest.files.push({
            folder: folderName,
            sourceFile: item.result.fileName,
            title: d.title,
            code: d.metadata.code,
            session: d.metadata.session,
            kind: d.kind,
            questions: d.questions.length,
            pages: [d.pageStart, d.pageEnd],
            guidelinesPdf: pdfName,
            sourcePdf: sourceName,
          });
        }
      }
      zip.file("manifest.json", JSON.stringify(manifest, null, 2));
      const blob = await zip.generateAsync({ type: "blob" });
      saveAs(blob, `cambridge-markschemes_${new Date().toISOString().slice(0, 10)}.zip`);
      toast.success(`ZIP downloaded — ${manifest.files.length} document${manifest.files.length === 1 ? "" : "s"}`, {
        description: `Includes ${pdfCount} PDF${pdfCount === 1 ? "" : "s"} plus TXT, Markdown, CSV and JSON.`,
      });
    } catch (e) {
      toast.error("ZIP export failed", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusyAction(null);
    }
  };

  const clearFilters = () => patchFilters(DEFAULT_FILTERS);

  /* ------------------------------ rendering ------------------------------ */

  const queuedOrErrored = items.filter((it) => it.status === "queued" || it.status === "error").length;

  return (
    <div className="mx-auto max-w-7xl px-4 pt-8 pb-10 sm:px-6 sm:pt-10">
      {/* ------------------------------- Hero ------------------------------ */}
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className="mb-7 flex flex-col gap-4 sm:mb-9 lg:flex-row lg:items-end lg:justify-between"
      >
        <div className="max-w-2xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
            <ShieldCheck className="h-3.5 w-3.5" />
            Cambridge (CAIE) mark schemes only
          </div>
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Markscheme{" "}
            <span className="bg-gradient-to-r from-primary to-[rgb(var(--primary)/0.65)] bg-clip-text text-transparent">
              Extractor
            </span>
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            Upload one or more Cambridge mark scheme PDFs to pull out every question, its marking guidelines, mark
            allocation and page reference. Options adapt to what each file actually contains — tables, flowing-text
            layouts, MCQ answer keys and multi-paper bundles.
          </p>
        </div>
        <div className="hidden shrink-0 items-center gap-2 text-xs text-muted-foreground lg:flex">
          <Chip tone="muted">
            <Sparkles className="h-3 w-3" /> PyMuPDF extraction
          </Chip>
          <Chip tone="muted">
            <ShieldCheck className="h-3 w-3" /> Files are temporary
          </Chip>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[370px_minmax(0,1fr)]">
        {/* ============================ LEFT COLUMN ======================== */}
        <div className="scroll-panel min-w-0 space-y-5 xl:sticky xl:top-20 xl:max-h-[calc(100vh-6rem)] xl:self-start xl:overflow-y-auto xl:pb-2 xl:pr-1.5">
          {/* Upload */}
          <Card className="overflow-hidden border-border/60">
            <CardContent className="p-4">
              <div
                role="button"
                tabIndex={0}
                aria-label="Upload Cambridge mark scheme PDFs"
                onClick={() => !running && inputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !running) {
                    e.preventDefault();
                    inputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!running) setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
                className={cn(
                  "group relative flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-8 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  dragOver
                    ? "border-primary bg-primary/10 scale-[1.01]"
                    : "border-border hover:border-primary/50 hover:bg-primary/[0.04]",
                  running && "cursor-not-allowed opacity-60"
                )}
              >
                <div
                  className={cn(
                    "mb-3 flex h-12 w-12 items-center justify-center rounded-2xl transition-transform",
                    dragOver ? "bg-primary text-primary-foreground scale-110" : "bg-primary/12 text-primary group-hover:scale-105"
                  )}
                >
                  <Upload className="h-5 w-5" />
                </div>
                <p className="text-sm font-semibold">
                  {dragOver ? "Drop to add to the queue" : "Drag & drop mark scheme PDFs"}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  or <span className="font-medium text-primary underline underline-offset-2">browse files</span> — multiple
                  PDFs welcome
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                  <Chip tone="muted" className="text-[10px]">PDF only</Chip>
                  <Chip tone="muted" className="text-[10px]">Up to 150 MB each</Chip>
                  <Chip tone="muted" className="text-[10px]">Bundles supported</Chip>
                </div>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept="application/pdf,.pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) onFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <p className="mt-3 flex items-start gap-1.5 px-1 text-[11px] leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
                Only Cambridge / UCLES mark schemes are accepted. Question papers, other exam boards and scanned
                image-only PDFs are rejected with a clear reason.
              </p>
            </CardContent>
          </Card>

          {/* Queue */}
          <AnimatePresence initial={false}>
            {items.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
              >
                <Card className="border-border/60">
                  <CardContent className="p-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-sm font-semibold">
                        <ListChecks className="h-4 w-4 text-primary" />
                        Queue
                        <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {items.length}
                        </span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(true)}
                        disabled={running}
                        className="text-[11px] font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-40"
                      >
                        Clear all
                      </button>
                    </div>

                    <ul className="space-y-2">
                      {items.map((it) => {
                        const isActive = it.status === "done" && activeDone?.id === it.id;
                        return (
                          <li
                            key={it.id}
                            className={cn(
                              "rounded-xl border transition-all duration-200",
                              isActive
                                ? "border-primary/45 bg-primary/[0.07] shadow-sm shadow-primary/10"
                                : "border-border/60 bg-card/40",
                              it.status === "done" && !isActive && "hover:border-primary/35 hover:bg-primary/[0.035]",
                              it.status === "done" && "cursor-pointer"
                            )}
                          >
                            <div
                              role={it.status === "done" ? "button" : undefined}
                              tabIndex={it.status === "done" ? 0 : undefined}
                              aria-current={isActive ? "true" : undefined}
                              aria-label={it.status === "done" ? `View results for ${it.file.name}` : undefined}
                              onClick={() => selectQueueItem(it.id)}
                              onKeyDown={(e) => {
                                if (it.status !== "done") return;
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  selectQueueItem(it.id);
                                }
                              }}
                              className="group flex items-start gap-2.5 rounded-xl px-3 py-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span
                                className={cn(
                                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-transform",
                                  it.status === "done"
                                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                    : it.status === "error"
                                      ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                      : it.status === "extracting"
                                        ? "bg-primary/12 text-primary"
                                        : "bg-muted text-muted-foreground",
                                  it.status === "done" && "group-hover:scale-105"
                                )}
                                aria-hidden="true"
                              >
                                {it.status === "done" ? (
                                  <FileCheck className="h-4 w-4" />
                                ) : it.status === "error" ? (
                                  <AlertTriangle className="h-4 w-4" />
                                ) : it.status === "extracting" ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <FileText className="h-4 w-4" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-medium" data-tooltip={it.file.name}>
                                  {it.file.name}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <StatusPill item={it} />
                                  <span className="text-[11px] text-muted-foreground">{formatBytes(it.file.size)}</span>
                                </div>
                                {it.status === "error" && (
                                  <div className="mt-2 rounded-lg border border-rose-500/25 bg-rose-500/[0.06] px-2.5 py-2">
                                    <p className="text-xs font-medium leading-snug text-rose-700 dark:text-rose-300">
                                      {it.error}
                                    </p>
                                    {it.detail && (
                                      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{it.detail}</p>
                                    )}
                                    {it.errorCode === "NOT_CAMBRIDGE" && (
                                      <p className="mt-1.5 text-[11px] leading-snug text-muted-foreground">
                                        This tool is intentionally Cambridge-only. Try an official CAIE mark scheme (e.g.
                                        0417, 0450, 0455, 5070…).
                                      </p>
                                    )}
                                  </div>
                                )}
                                {it.status === "done" && it.result && it.result.bundle && (
                                  <p className="mt-1 text-[11px] text-muted-foreground">
                                    Multi-paper bundle · {it.result.documentCount} mark schemes on {it.result.pageCount}{" "}
                                    pages
                                  </p>
                                )}
                              </div>
                              {it.status === "done" && it.result && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void downloadItemPdf(it as DoneItem);
                                  }}
                                  onKeyDown={(e) => e.stopPropagation()}
                                  disabled={running || busyAction !== null}
                                  aria-label={`Download PDF for ${it.file.name} using the current options`}
                                  data-tooltip="Download this file as PDF using the current options"
                                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-40"
                                >
                                  {busyAction === `pdf-item-${it.id}` ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <FileDown className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeItem(it.id);
                                }}
                                onKeyDown={(e) => e.stopPropagation()}
                                disabled={running}
                                aria-label={`Remove ${it.file.name}`}
                                data-tooltip={`Remove ${it.file.name}`}
                                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-40"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>

                    <div className="mt-3 flex flex-col gap-2">
                      <Button
                        onClick={extractAll}
                        disabled={running || queuedOrErrored === 0}
                        variant="default"
                        className="w-full"
                      >
                        {running ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            Extracting…
                          </>
                        ) : queuedOrErrored > 0 ? (
                          <>
                            <ScanText className="h-4 w-4" />
                            Extract {queuedOrErrored === 1 ? "mark scheme" : `${queuedOrErrored} mark schemes`}
                          </>
                        ) : (
                          <>
                            <Check className="h-4 w-4" />
                            All files extracted
                          </>
                        )}
                      </Button>
                      {doneItems.length > 0 && (
                        <Button
                          onClick={downloadEverythingZip}
                          disabled={busyAction !== null}
                          variant="outline"
                          size="sm"
                          className="w-full"
                          data-tooltip="ZIP with a clean PDF, the original pages PDF, TXT, Markdown, CSV and JSON for every extracted document"
                        >
                          {busyAction === "zip-all" ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <FileArchive className="h-4 w-4" />
                          )}
                          {busyAction === "zip-all" ? "Building ZIP with PDFs…" : "Download everything as ZIP (incl. PDFs)"}
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Options — always visible, disabled when the file can't support them */}
          <Card className="border-border/60">
            <CardContent className="p-4">
              <button
                type="button"
                onClick={() => setOptionsOpenMobile((v) => !v)}
                className="flex w-full items-center justify-between gap-2 text-left xl:pointer-events-none"
                aria-expanded={optionsOpenMobile}
              >
                <h2 className="flex items-center gap-2 text-sm font-semibold">
                  <SlidersHorizontal className="h-4 w-4 text-primary" />
                  Options
                </h2>
                <span className="flex items-center gap-2">
                  {doc && (
                    <span className="hidden text-[11px] text-muted-foreground sm:inline">
                      adapted to this file
                    </span>
                  )}
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-muted-foreground transition-transform xl:hidden",
                      optionsOpenMobile && "rotate-180"
                    )}
                  />
                </span>
              </button>

              <motion.div
                initial={false}
                animate={{ height: optionsOpenMobile ? "auto" : 0, opacity: optionsOpenMobile ? 1 : 0 }}
                transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                className="options-collapse overflow-hidden"
              >
                <div className="mt-3 space-y-2">
                {!doc ? (
                  <p className="rounded-xl border border-dashed border-border/60 bg-muted/20 px-3 py-3 text-xs leading-relaxed text-muted-foreground">
                    Extract a mark scheme to unlock its options. Every option is always listed — ones the file cannot
                    support stay visible but disabled, so you can see exactly what it contains.
                  </p>
                ) : (
                  <div className="mb-3 flex flex-wrap gap-1.5">
                    <Chip tone="muted" className="text-[10px]">
                      {modeLabel(doc.mode)}
                    </Chip>
                    {capGuidance && (
                      <Chip tone="amber" className="text-[10px]">
                        Guidance ×{doc.stats.withGuidance}
                      </Chip>
                    )}
                    {capMarks && (
                      <Chip tone="primary" className="text-[10px]">
                        Marks ×{doc.stats.withMarks}
                      </Chip>
                    )}
                    {capMcq && (
                      <Chip tone="emerald" className="text-[10px]">
                        MCQ key
                      </Chip>
                    )}
                    {capGroups && (
                      <Chip tone="sky" className="text-[10px]">
                        {doc.groups.length} groups
                      </Chip>
                    )}
                    {capBundle && (
                      <Chip tone="sky" className="text-[10px]">
                        Bundle ×{docs.length}
                      </Chip>
                    )}
                  </div>
                )}

                <p className="px-1 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Content
                </p>
                <OptionRow
                  icon={Hash}
                  label="Include marks"
                  description="Show mark allocations on each question and include them in exports."
                  checked={options.includeMarks}
                  onCheckedChange={(v) => setOpt("includeMarks", v)}
                  supported={Boolean(doc && capMarks)}
                  reason={doc ? "This file has no dedicated marks column or mark allocations." : "Extract a file first."}
                />
                <OptionRow
                  icon={Info}
                  label="Include guidance notes"
                  description="Show examiner guidance (ALLOW / REJECT / NOTE…) and include it in exports."
                  checked={options.includeGuidance}
                  onCheckedChange={(v) => setOpt("includeGuidance", v)}
                  supported={Boolean(doc && capGuidance)}
                  reason={
                    doc
                      ? capMcq
                        ? "Multiple-choice mark schemes only contain an answer key."
                        : "No question in this file has guidance or notes."
                      : "Extract a file first."
                  }
                />
                <OptionRow
                  icon={FileText}
                  label="Include page references"
                  description="Show source page numbers and enable per-question PDF splits."
                  checked={options.includePages}
                  onCheckedChange={(v) => setOpt("includePages", v)}
                  supported={Boolean(doc && capPages)}
                  reason={doc ? "No page references could be located in this file." : "Extract a file first."}
                />

                <p className="px-1 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  View &amp; export
                </p>
                <OptionRow
                  icon={LayoutGrid}
                  label="MCQ answer-key grid"
                  description="Show multiple-choice answers as a compact key grid; turn off for a question list."
                  checked={options.mcqGrid}
                  onCheckedChange={(v) => setOpt("mcqGrid", v)}
                  supported={Boolean(doc && capMcq)}
                  reason={doc ? "This is not a multiple-choice mark scheme." : "Extract a file first."}
                />
                <OptionRow
                  icon={Layers}
                  label="Group by question"
                  description="Add heading dividers between question groups (1, 2, 3…) with totals."
                  checked={options.groupByQuestion}
                  onCheckedChange={(v) => setOpt("groupByQuestion", v)}
                  supported={Boolean(doc && capGroups)}
                  reason={doc ? "Only one question group was detected in this file." : "Extract a file first."}
                />
                <OptionRow
                  icon={FileDown}
                  label="Per-question PDF split"
                  description="Add a PDF button on each question that extracts just its source pages."
                  checked={options.questionPdf}
                  onCheckedChange={(v) => setOpt("questionPdf", v)}
                  supported={Boolean(doc && capQuestionPdf)}
                  reason={doc ? "PDF splitting needs page references from the source file." : "Extract a file first."}
                />

                {doc?.stats.marksEstimated && capMarks && (
                  <p className="flex items-start gap-1.5 rounded-xl border border-amber-600/40 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/[0.07] dark:text-amber-200">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    Some marks in this file are estimated from flowing text — verify against the source before use.
                  </p>
                )}
                {!doc && (
                  <div className="rounded-xl border border-dashed border-border/60 px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                    <span className="font-medium text-foreground/80">Available once extracted:</span> marks, guidance
                    notes, page references, MCQ key grid, grouping and per-question PDF splitting.
                  </div>
                )}
                </div>
              </motion.div>
            </CardContent>
          </Card>
        </div>

        {/* ============================ RIGHT COLUMN ======================= */}
        <div ref={resultsRef} className="min-w-0 space-y-5 scroll-mt-20">
          {!doc || !activeDone ? (
            <EmptyState hasItems={items.length > 0} running={running} allFailed={items.length > 0 && items.every((i) => i.status === "error")} />
          ) : (
            <>
              {/* Bundle tabs */}
              {docs.length > 1 && (
                <Card className="border-border/60">
                  <CardContent className="p-3.5">
                    <div className="mb-2.5 flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 text-sm font-semibold">
                        <Layers className="h-4 w-4 text-primary" />
                        Multi-paper bundle
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-medium text-primary">
                          {docs.length} mark schemes
                        </span>
                      </h2>
                      <span className="hidden text-[11px] text-muted-foreground sm:inline">
                        {activeDone.result.pageCount} pages in {activeDone.file.name}
                      </span>
                    </div>
                    <div className="scroll-row flex gap-2">
                      {docs.map((d, i) => {
                        const active = i === docIndex;
                        return (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => selectDoc(i)}
                            className={cn(
                              "shrink-0 rounded-xl border px-3 py-2 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                              active
                                ? "border-primary/50 bg-primary/10 shadow-sm"
                                : "border-border/60 bg-card/40 hover:border-primary/30 hover:bg-primary/[0.04]"
                            )}
                            aria-pressed={active}
                          >
                            <span className={cn("block text-[13px] font-semibold", active ? "text-primary" : "")}>
                              {d.metadata.code || d.metadata.syllabusCode || `Document ${i + 1}`}
                            </span>
                            <span className="mt-0.5 block whitespace-nowrap text-[11px] text-muted-foreground">
                              {[d.metadata.session, `${d.stats.questionCount} Qs`].filter(Boolean).join(" · ")}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </CardContent>
                </Card>
              )}

              <DocumentHeader
                doc={doc}
                item={activeDone}
                docIndex={docIndex}
                docTotal={docs.length}
              />

              {/* Toolbar: search + filters */}
              <Card className="border-border/60">
                <CardContent className="space-y-3 p-3.5">
                  <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={filters.query}
                        onChange={(e) => patchFilters({ query: e.target.value })}
                        placeholder={
                          doc.kind === "mcq"
                            ? "Search question number or answer letter…"
                            : "Search answers, guidance, “ALLOW”, question numbers…"
                        }
                        aria-label="Search extracted questions"
                        className="h-10 rounded-xl pl-10 pr-9"
                      />
                      {filters.query && (
                        <button
                          type="button"
                          onClick={() => patchFilters({ query: "" })}
                          aria-label="Clear search"
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-0.5 text-muted-foreground hover:text-foreground"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ThemedSelect
                        value={effectiveFilters.guidance}
                        onChange={(v) => patchFilters({ guidance: v })}
                        disabled={!capGuidance}
                        ariaLabel="Filter by guidance"
                        tooltip={!capGuidance ? "No guidance in this file" : "Filter by guidance"}
                        icon={<Tag className="h-3.5 w-3.5" />}
                        options={[
                          { value: "all", label: "All guidance" },
                          { value: "with", label: "With guidance" },
                          { value: "without", label: "Without guidance" },
                          ...tagFilters.map((t) => ({
                            value: t,
                            label: `${t} (${tagCounts[t] ?? 0})`,
                            hint: "Guidance tag",
                          })),
                        ]}
                      />

                      <ThemedSelect
                        value={effectiveFilters.marks}
                        onChange={(v) => patchFilters({ marks: v as MsFilters["marks"] })}
                        disabled={!capMarks}
                        ariaLabel="Filter by marks"
                        tooltip={!capMarks ? "No marks in this file" : "Filter by marks"}
                        icon={<Hash className="h-3.5 w-3.5" />}
                        options={[
                          { value: "all", label: "All marks" },
                          { value: "1", label: "1 mark" },
                          { value: "2", label: "2 marks" },
                          { value: "3plus", label: "3+ marks" },
                          { value: "with", label: "Has marks" },
                          { value: "without", label: "No marks" },
                        ]}
                      />

                      <ThemedSelect
                        value={effectiveFilters.sort}
                        onChange={(v) => patchFilters({ sort: v as MsFilters["sort"] })}
                        disabled={!capMarks}
                        ariaLabel="Sort questions"
                        tooltip={!capMarks ? "Sorting by marks needs mark allocations" : "Sort questions"}
                        icon={<ArrowUpDown className="h-3.5 w-3.5" />}
                        options={[
                          { value: "original", label: "Question order", hint: "Keep the mark scheme sequence" },
                          { value: "marks-desc", label: "Marks: high → low", hint: "Longest answers first" },
                          { value: "marks-asc", label: "Marks: low → high", hint: "Shortest answers first" },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-3">
                    <p className="text-xs text-muted-foreground" aria-live="polite">
                      Showing <span className="font-semibold text-foreground">{Math.min(shown.length, filtered.length)}</span>{" "}
                      of <span className="font-semibold text-foreground">{filtered.length}</span>{" "}
                      {filtered.length === 1 ? "result" : "results"}
                      {filtered.length !== doc.questions.length && (
                        <span className="text-muted-foreground"> (from {doc.questions.length} extracted)</span>
                      )}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {hasActiveFilters && (
                        <Button variant="ghost" size="sm" onClick={clearFilters} className="h-8 rounded-lg px-2.5 text-xs">
                          <RotateCcw className="h-3.5 w-3.5" />
                          Clear filters
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={copyVisibleText}
                        disabled={filtered.length === 0}
                        className="h-8 rounded-lg px-2.5 text-xs"
                      >
                        <ClipboardCopy className="h-3.5 w-3.5" />
                        Copy {hasActiveFilters ? "visible" : "all"}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Export bar */}
              <Card className="border-border/60 bg-gradient-to-br from-card/80 to-primary/[0.04]">
                <CardContent className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Export this mark scheme</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Downloads respect your options &amp; filters ({filtered.length} question
                      {filtered.length === 1 ? "" : "s"}).
                      {doc.kind === "mcq" ? " MCQ exports contain the answer key." : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={downloadDocPdf}
                      disabled={busyAction !== null || filtered.length === 0}
                      className="rounded-xl border-primary/35 text-primary hover:border-primary/60 hover:bg-primary/10 hover:text-primary"
                      data-tooltip="Download a clean, print-ready PDF of the extracted guidelines (respects options & filters)"
                    >
                      {busyAction === "pdf-doc" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileDown className="h-3.5 w-3.5" />
                      )}
                      PDF
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => downloadDoc("txt")} disabled={filtered.length === 0} className="rounded-xl">
                      <Download className="h-3.5 w-3.5" /> TXT
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => downloadDoc("md")} disabled={filtered.length === 0} className="rounded-xl">
                      <Download className="h-3.5 w-3.5" /> Markdown
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => downloadDoc("csv")} disabled={filtered.length === 0} className="rounded-xl">
                      <Download className="h-3.5 w-3.5" /> CSV
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => downloadDoc("json")} disabled={filtered.length === 0} className="rounded-xl">
                      <FileJson className="h-3.5 w-3.5" /> JSON
                    </Button>
                    {capQuestionPdf && options.questionPdf && (
                      <Button
                        size="sm"
                        variant="default"
                        onClick={downloadQuestionPdfsZip}
                        disabled={busyAction !== null || filtered.length === 0}
                        className="rounded-xl"
                        data-tooltip="Download a ZIP containing one PDF per visible question, split from the original file"
                      >
                        {busyAction === "zip-pdfs" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Package className="h-3.5 w-3.5" />
                        )}
                        Question PDFs (ZIP)
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>

              {/* Results */}
              {filtered.length === 0 ? (
                <Card className="border-dashed">
                  <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                      <Search className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold">No questions match these filters</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Try a different search term or clear the marks / guidance filters.
                      </p>
                    </div>
                    {hasActiveFilters && (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        <RotateCcw className="h-3.5 w-3.5" /> Clear filters
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ) : showMcqGrid ? (
                <McqKeyGrid
                  questions={shown}
                  query={effectiveFilters.query}
                  onCopy={copyQuestion}
                />
              ) : (
                <div className="space-y-3">
                  {shown.map((q, i) => {
                    const prev = i > 0 ? shown[i - 1] : null;
                    const isNewGroup = !prev || prev.group !== q.group;
                    const gInfo = groupInfoByLabel.get(q.group);
                    return (
                      <div key={q.id} className="space-y-3">
                        {useGroupHeaders && isNewGroup && (
                          <div className="flex items-center gap-2.5 pt-2 first:pt-0">
                            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Question {q.group}
                            </span>
                            {gInfo && gInfo.count > 1 && (
                              <span className="text-[11px] text-muted-foreground">
                                {gInfo.count} parts
                                {gInfo.marks != null && gInfo.marks > 0 ? ` · ${gInfo.marks} marks` : ""}
                              </span>
                            )}
                            <div className="h-px flex-1 bg-border/60" />
                          </div>
                        )}
                        <QuestionCard
                          q={q}
                          options={{
                            ...options,
                            includeGuidance: options.includeGuidance && capGuidance,
                            includeMarks: options.includeMarks && capMarks,
                            includePages: options.includePages && capPages,
                            questionPdf: options.questionPdf && capQuestionPdf,
                          }}
                          query={effectiveFilters.query}
                          onCopy={copyQuestion}
                          onPdf={downloadQuestionPdf}
                          pdfBusy={busyAction}
                        />
                      </div>
                    );
                  })}

                  {filtered.length > shown.length && (
                    <div className="flex flex-col items-center gap-1.5 pt-2">
                      <Button variant="outline" onClick={() => setVisibleCount((c) => c + PAGE_SIZE)} className="rounded-xl">
                        <ChevronDown className="h-4 w-4" />
                        Show {Math.min(PAGE_SIZE, filtered.length - shown.length)} more
                      </Button>
                      <p className="text-[11px] text-muted-foreground">
                        {shown.length} of {filtered.length} shown
                      </p>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        onConfirm={clearAll}
        title="Clear the whole queue?"
        confirmLabel="Clear all files"
        cancelLabel="Keep files"
        icon={<RotateCcw className="h-5 w-5" />}
        description={
          <>
            This removes{" "}
            <span className="font-medium text-foreground">
              {items.length} file{items.length === 1 ? "" : "s"}
            </span>{" "}
            and their extracted results from this session. Downloaded exports are not affected.
          </>
        }
      />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Document header                                                            */
/* -------------------------------------------------------------------------- */

function DocumentHeader({
  doc,
  item,
  docIndex,
  docTotal,
}: {
  doc: MsDocument;
  item: DoneItem;
  docIndex: number;
  docTotal: number;
}) {
  const m = doc.metadata;
  const metaChips: { label: string; tone?: "primary" | "sky" | "emerald" | "amber" }[] = [];
  if (m.code) metaChips.push({ label: m.code, tone: "primary" });
  if (m.session) metaChips.push({ label: m.session });
  if (m.level) metaChips.push({ label: m.level });
  if (m.paperTitle) metaChips.push({ label: `Paper: ${m.paperTitle}` });
  if (m.maxMark != null) metaChips.push({ label: `Max mark ${m.maxMark}`, tone: "emerald" });
  metaChips.push({ label: modeLabel(doc.mode) });

  const stats: { label: string; value: string }[] = [
    { label: doc.kind === "mcq" ? "Questions" : "Rows", value: String(doc.stats.questionCount) },
  ];
  if (doc.kind !== "mcq") {
    stats.push({ label: "Question groups", value: String(doc.stats.groupCount) });
    if (doc.stats.withMarks > 0) {
      stats.push({
        label: doc.stats.marksEstimated ? "Marks (counted)" : "Total marks",
        value: String(doc.stats.totalMarksCounted),
      });
    }
    if (doc.stats.withGuidance > 0) stats.push({ label: "With guidance", value: String(doc.stats.withGuidance) });
  } else {
    stats.push({ label: "Answer key", value: `${doc.stats.mcqCount}` });
  }
  stats.push({ label: "Source pages", value: `${doc.pageStart}–${doc.pageEnd}` });

  return (
    <Card className="overflow-hidden border-border/60">
      <div className="h-1 w-full bg-gradient-to-r from-primary via-primary/60 to-transparent" />
      <CardContent className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold leading-tight tracking-tight sm:text-xl">
                {m.syllabusTitle || "Cambridge mark scheme"}
              </h2>
              {doc.kind === "mcq" && (
                <Chip tone="emerald">
                  <ListChecks className="h-3 w-3" /> Multiple choice
                </Chip>
              )}
              {docTotal > 1 && (
                <Chip tone="sky">
                  Paper {docIndex + 1} of {docTotal}
                </Chip>
              )}
            </div>
            <p className="mt-1 truncate text-xs text-muted-foreground" data-tooltip={doc.title}>
              {doc.title}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
            <FileText className="h-3.5 w-3.5" />
            <span className="max-w-[220px] truncate" data-tooltip={item.file.name}>
              {item.file.name}
            </span>
            <span>·</span>
            <span>{formatBytes(item.file.size)}</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {metaChips.map((c, i) => (
            <Chip key={`${c.label}-${i}`} tone={c.tone ?? "default"}>
              {c.label}
            </Chip>
          ))}
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {stats.map((s) => (
            <div key={s.label} className="rounded-xl border border-border/50 bg-muted/25 px-3 py-2">
              <dt className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{s.label}</dt>
              <dd className="mt-0.5 text-base font-semibold tabular-nums">{s.value}</dd>
            </div>
          ))}
        </dl>

        {(doc.warnings.length > 0 || (Boolean(item.result.identityInferred) && docTotal === 1)) && (
          <div className="mt-3 space-y-2">
            {item.result.identityInferred && docTotal === 1 && (
              <p className="flex items-start gap-2 rounded-xl border border-sky-700/30 bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-900 dark:border-sky-400/25 dark:bg-sky-400/[0.07] dark:text-sky-200">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Cambridge identity was inferred from the mark scheme structure — the cover page or running header was
                not present in this PDF.
              </p>
            )}
            {doc.warnings.map((w, i) => (
              <p
                key={i}
                className="flex items-start gap-2 rounded-xl border border-amber-600/40 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:border-amber-400/25 dark:bg-amber-400/[0.07] dark:text-amber-200"
              >
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {w}
              </p>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* MCQ key grid                                                               */
/* -------------------------------------------------------------------------- */

function McqKeyGrid({
  questions,
  query,
  onCopy,
}: {
  questions: MsQuestion[];
  query: string;
  onCopy: (q: MsQuestion) => void;
}) {
  return (
    <Card className="border-border/60">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <ListChecks className="h-4 w-4 text-primary" />
            Answer key
          </h3>
          <span className="text-[11px] text-muted-foreground">Click an answer to copy it</span>
        </div>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10">
          {questions.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => onCopy(q)}
              data-tooltip={`Copy question ${q.label}`}
              className="group flex flex-col items-center rounded-xl border border-border/60 bg-card/50 px-1 pb-2 pt-1.5 transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:bg-primary/[0.06] hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground">
                <Marked text={q.label} query={query} />
              </span>
              <span className="mt-0.5 inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-lg font-bold text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                {q.mcqAnswer || q.answer || "–"}
              </span>
            </button>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Empty state                                                                */
/* -------------------------------------------------------------------------- */

function EmptyState({
  hasItems,
  running,
  allFailed,
}: {
  hasItems: boolean;
  running: boolean;
  allFailed: boolean;
}) {
  const steps = [
    {
      icon: Upload,
      title: "Add Cambridge PDFs",
      desc: "Drag in one mark scheme or a whole folder. Multi-paper yearly bundles are split into separate documents automatically.",
    },
    {
      icon: ScanText,
      title: "Extract guidelines",
      desc: "Bordered tables, legacy flowing-text layouts and MCQ answer keys are all detected — non-Cambridge files are rejected clearly.",
    },
    {
      icon: Download,
      title: "Review & export",
      desc: "Filter by marks or guidance keywords, copy answers, export TXT / Markdown / CSV / JSON, or split per-question PDFs.",
    },
  ];

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden border-border/60">
        <div className="h-1 w-full bg-gradient-to-r from-primary via-primary/60 to-transparent" />
        <CardContent className="p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              {running ? <Loader2 className="h-6 w-6 animate-spin" /> : <GraduationCap className="h-7 w-7" />}
            </div>
            <h2 className="text-xl font-semibold tracking-tight">
              {running
                ? "Reading your mark schemes…"
                : allFailed
                  ? "No Cambridge mark scheme extracted yet"
                  : hasItems
                    ? "Ready to extract"
                    : "Your extracted guidelines will appear here"}
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted-foreground">
              {running
                ? "Parsing tables, answer keys and question rows. Large bundles can take up to a minute."
                : allFailed
                  ? "Every file in the queue was rejected. Check the reason shown next to each file — only Cambridge (CAIE) mark schemes are supported."
                  : hasItems
                    ? "Press “Extract” in the queue to parse the files you added."
                    : "Add a Cambridge mark scheme PDF on the left to get a structured, searchable list of every question with its answer, marks and examiner guidance."}
            </p>
          </div>

          <div className="mt-7 grid gap-3 sm:grid-cols-3">
            {steps.map((s, i) => {
              const Icon = s.icon;
              return (
                <div key={s.title} className="rounded-2xl border border-border/50 bg-muted/20 p-4">
                  <div className="mb-2.5 flex items-center gap-2">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-4 w-4" />
                    </span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Step {i + 1}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold">{s.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="border-border/60 bg-card/60">
          <CardContent className="p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              Supported mark scheme formats
            </h3>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              <li>• Modern bordered tables — Question / Answer / Marks / Guidance or Notes</li>
              <li>• Legacy science &amp; topic booklets with ALLOW / REJECT guidance</li>
              <li>• Older flowing-text layouts with left-hand question numbers and [n] marks</li>
              <li>• Multiple-choice keys — single-column tables and two-column grids</li>
              <li>• Multi-paper bundles (yearlies) split into separate documents</li>
            </ul>
          </CardContent>
        </Card>
        <Card className="border-border/60 bg-card/60">
          <CardContent className="p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <ShieldCheck className="h-4 w-4 text-primary" />
              What gets rejected
            </h3>
            <ul className="mt-2.5 space-y-1.5 text-xs leading-relaxed text-muted-foreground">
              <li>• Question papers and examiner reports without marking guidelines</li>
              <li>• Other exam boards (Edexcel, AQA, OCR, WJEC, IB…)</li>
              <li>• Scanned image-only PDFs with no text layer</li>
              <li>• Password-protected files</li>
            </ul>
            <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary/70" />
              Everything runs on your own machine — files are processed in a temporary folder and deleted straight
              after extraction.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
