"use client";

import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  CopyCheck,
  Download,
  FileText,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Package,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { toast } from "sonner";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { PdfShrinkIcon } from "@/components/icons/pdf-shrink-icon";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn, formatBytes } from "@/lib/utils";
import { MAX_PDF_BYTES, postPdf } from "@/lib/upload-pdf";
import {
  DEFAULT_COMPRESS_SETTINGS,
  DPI_PRESETS,
  isAutoSettings,
  isCompressProfile,
  presetSettings,
  PROFILES,
  PROFILE_ORDER,
  type CompressProfile,
  type CompressSettings,
} from "@/lib/compress-presets";

type PdfAnalysis = {
  bytes: number;
  pages: number;
  sampled_pages: number;
  encrypted: boolean;
  valid: boolean;
  text_pages_ratio?: number;
  chars_per_page?: number;
  image_pages_ratio?: number;
  scanned_ratio?: number;
  raster_major_ratio?: number;
  image_area_ratio?: number;
  avg_max_image_coverage?: number;
  dpi_median?: number;
  dpi_p90?: number;
  high_dpi_area_share?: number;
  high_dpi_page_area?: number;
  filter_area_share?: Record<string, number>;
  filters?: Record<string, number>;
  doc_type?: string;
  recommended_profile?: CompressProfile | null;
  reason?: string;
  tags?: string[];
};

type AnalyzeResponse = {
  ok?: boolean;
  analysis?: PdfAnalysis;
  code?: string;
  error?: string;
  detail?: string;
};

type CompressItem = {
  id: string;
  file: File;
  status: "idle" | "processing" | "done" | "error";
  error?: string;
  /** Per-file compression settings — never shared with another row. */
  settings: CompressSettings;
  /** True once the user manually changed a setting, so analysis won't overwrite it. */
  settingsTouched: boolean;
  analysis: PdfAnalysis | null;
  analysisState: "idle" | "analyzing" | "ready" | "error";
  analysisError?: string;
  analysisCode?: string;
  analysisFatal?: boolean;
  outputBlob?: Blob;
  outputName?: string;
  outputSize?: number;
  reverted?: boolean;
  profileUsed?: CompressProfile;
  gsUsed?: boolean;
  imagesTouched?: number;
};

const FATAL_ANALYSIS_CODES = new Set(["BAD_PDF", "EMPTY_FILE", "NOT_PDF", "ENCRYPTED"]);
const ENCRYPTED_MESSAGE =
  "This PDF is password-protected. Remove the password before compressing.";

function analysisErrorMessage(code: string | undefined, fallback: string | undefined): string {
  switch (code) {
    case "ENCRYPTED":
      return ENCRYPTED_MESSAGE;
    case "BAD_PDF":
    case "NOT_PDF":
      return "This doesn't look like a valid PDF — it may be corrupt.";
    case "EMPTY_FILE":
      return "This file is empty.";
    case "ANALYSIS_TIMEOUT":
      return "Analysis timed out, so Balanced will be used. You can still compress it.";
    case "PYTHON_DEP_MISSING":
      return "Auto-analysis is unavailable on the server (PyMuPDF missing). Balanced will be used.";
    default:
      return fallback || "Couldn't analyze this PDF. Balanced will be used as a safe default.";
  }
}

export default function CompressPage() {
  const reduceMotion = useReducedMotion() ?? false;
  const [items, setItems] = useState<CompressItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [progressPct, setProgressPct] = useState(0);

  // Used only when the queue is empty; each added PDF gets its own copy.
  const [defaultSettings, setDefaultSettings] = useState<CompressSettings>(() => ({
    ...DEFAULT_COMPRESS_SETTINGS,
  }));

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const activeItem = items.find((it) => it.id === activeId) ?? null;
  const currentSettings = activeItem ? activeItem.settings : defaultSettings;
  const preset = PROFILES[currentSettings.profile];

  const activeRecommended = isCompressProfile(activeItem?.analysis?.recommended_profile)
    ? (activeItem?.analysis?.recommended_profile as CompressProfile)
    : null;
  const activeIsAuto = isAutoSettings(currentSettings, activeRecommended);
  const runnableItems = items.filter((it) => !it.analysisFatal);
  const autoCount = items.filter(
    (it) =>
      it.analysisState === "ready" &&
      !it.analysisFatal &&
      isAutoSettings(it.settings, it.analysis?.recommended_profile)
  ).length;

  const analyzeAdded = useCallback(async (item: CompressItem) => {
    try {
      const res = await postPdf("/api/pdf-compress/analyze", item.file);
      const data = (await res.json().catch(() => null)) as AnalyzeResponse | null;

      if (!res.ok || !data?.ok || !data.analysis) {
        const code = data?.code;
        const fatal = Boolean(code && FATAL_ANALYSIS_CODES.has(code));
        const friendly = analysisErrorMessage(code, data?.error);
        setItems((prev) =>
          prev.map((it) =>
            it.id === item.id
              ? {
                  ...it,
                  analysisState: "error",
                  analysisCode: code,
                  analysisError: friendly,
                  analysisFatal: fatal,
                  status: fatal ? "error" : it.status,
                  error: fatal ? friendly : it.error,
                }
              : it
          )
        );
        if (fatal) {
          toast.error(`Cannot compress "${item.file.name}"`, { description: friendly });
        }
        return;
      }

      const analysis = data.analysis;
      const rec = isCompressProfile(analysis.recommended_profile)
        ? analysis.recommended_profile
        : null;
      const encrypted =
        Boolean(analysis.encrypted) ||
        (!rec && /password/i.test(analysis.reason || ""));

      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== item.id) return it;
          if (encrypted) {
            const msg = analysis.reason || ENCRYPTED_MESSAGE;
            return {
              ...it,
              analysis,
              analysisState: "ready",
              analysisFatal: true,
              analysisError: msg,
              status: "error",
              error: msg,
            };
          }
          // Only auto-apply while the user has not manually tuned this file.
          const nextSettings =
            !it.settingsTouched && rec ? presetSettings(rec) : it.settings;
          return {
            ...it,
            analysis,
            analysisState: "ready",
            analysisFatal: false,
            analysisError: undefined,
            settings: nextSettings,
          };
        })
      );
      if (encrypted) {
        toast.error(`Cannot compress "${item.file.name}"`, {
          description: analysis.reason || ENCRYPTED_MESSAGE,
        });
      }
    } catch (err) {
      console.error(err);
      const friendly =
        "Couldn't auto-analyze this PDF (network or server error). Balanced will be used as a safe default.";
      setItems((prev) =>
        prev.map((it) =>
          it.id === item.id
            ? {
                ...it,
                analysisState: "error",
                analysisError: friendly,
                analysisFatal: false,
              }
            : it
        )
      );
    }
  }, []);

  const onFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0 || loading) return;

      const defaultTouched = !isAutoSettings(defaultSettings, "balanced");
      const valid: CompressItem[] = [];
      for (const f of incoming) {
        if (!f.type.includes("pdf") && !f.name.toLowerCase().endsWith(".pdf")) {
          toast.error(`Skipped "${f.name}": not a PDF file`);
          continue;
        }
        if (f.size === 0) {
          toast.error(`Skipped "${f.name}": file is empty`);
          continue;
        }
        if (f.size > MAX_PDF_BYTES) {
          toast.error(`Skipped "${f.name}": max 200 MB`);
          continue;
        }
        valid.push({
          id: crypto.randomUUID(),
          file: f,
          status: "idle",
          settings: { ...defaultSettings },
          settingsTouched: defaultTouched,
          analysis: null,
          analysisState: "analyzing",
        });
      }

      if (valid.length === 0) return;
      setItems((prev) => [...prev, ...valid]);
      setActiveId((prev) => prev ?? valid[0].id);
      toast.success(
        valid.length === 1
          ? `Added: ${valid[0].file.name}`
          : `Added ${valid.length} PDFs`
      );
      for (const item of valid) {
        void analyzeAdded(item);
      }
    },
    [analyzeAdded, defaultSettings, loading]
  );

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (loading) return;
    if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files);
  };

  const selectItem = (id: string) => {
    if (loading) return;
    setActiveId(id);
  };

  const removeItem = (id: string) => {
    if (loading) return;
    const next = items.filter((it) => it.id !== id);
    setItems(next);
    if (activeId === id) setActiveId(next[0]?.id ?? null);
  };

  const clearAll = () => {
    if (loading) return;
    setItems([]);
    setActiveId(null);
  };

  const replaceSettings = (next: CompressSettings, touched: boolean) => {
    if (loading) return;
    if (!activeItem) {
      setDefaultSettings(next);
      return;
    }
    const targetId = activeItem.id;
    setItems((prev) =>
      prev.map((it) =>
        it.id === targetId
          ? { ...it, settings: next, settingsTouched: touched }
          : it
      )
    );
  };

  const updateSettings = (patch: Partial<CompressSettings>) => {
    replaceSettings({ ...currentSettings, ...patch }, true);
  };

  const applyProfile = (next: CompressProfile) => {
    replaceSettings(presetSettings(next), true);
  };

  const useAutoRecommendation = () => {
    if (!activeItem || !activeRecommended) return;
    replaceSettings(presetSettings(activeRecommended), false);
    toast.success(
      `Using auto-recommended ${PROFILES[activeRecommended].label} for ${activeItem.file.name}`
    );
  };

  const applyCurrentToAll = () => {
    if (loading || items.length < 2) return;
    const next = { ...currentSettings };
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        settings: { ...next },
        settingsTouched: true,
      }))
    );
    toast.success(
      `Applied ${PROFILES[next.profile].label} settings to all ${items.length} PDFs`
    );
  };

  const runCompress = async () => {
    const runnable = items.filter((it) => !it.analysisFatal);
    if (runnable.length === 0 || loading) return;
    setLoading(true);
    setProgressPct(4);
    // Snapshot each PDF's own settings so switching/editing mid-run cannot leak.
    const snapshot = runnable.map((it) => ({
      item: it,
      settings: { ...it.settings },
    }));
    let doneCount = 0;

    try {
      for (let i = 0; i < snapshot.length; i++) {
        const { item: current, settings: runSettings } = snapshot[i];
        setProgressText(
          snapshot.length > 1
            ? `Compressing ${i + 1}/${snapshot.length}…`
            : "Compressing…"
        );

        setItems((prev) =>
          prev.map((it) =>
            it.id === current.id
              ? { ...it, status: "processing", error: undefined }
              : it
          )
        );

        try {
          const fields: Record<string, string> = {
            profile: runSettings.profile,
            grayscale: runSettings.grayscale ? "true" : "false",
            stripMetadata: runSettings.stripMetadata ? "true" : "false",
            stripAttachments: runSettings.stripAttachments ? "true" : "false",
            linearize: runSettings.linearize ? "true" : "false",
          };
          if (runSettings.jpegQuality !== null) {
            fields.jpegQuality = String(runSettings.jpegQuality);
          }
          if (runSettings.maxDpi !== null) {
            fields.maxDpi = String(runSettings.maxDpi);
          }

          const res = await postPdf("/api/pdf-compress", current.file, fields);
          const contentType = res.headers.get("content-type") || "";

          if (!res.ok || contentType.includes("application/json")) {
            let errData: { error?: string; detail?: string } = {};
            try {
              errData = await res.json();
            } catch {
              errData = {};
            }
            const msg =
              res.status === 413
                ? "This PDF is larger than the direct upload limit (about 4.5 MB on Vercel). Connect a Vercel Blob store to the project and redeploy, or run the app locally for large files."
                : errData.error || "Compression failed";
            const detail = errData.detail?.slice(0, 200);
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id
                  ? { ...it, status: "error", error: detail || msg }
                  : it
              )
            );
            toast.error(`Failed: ${current.file.name}`, {
              description: detail || msg,
            });
          } else {
            const blob = await res.blob();
            const base = current.file.name.replace(/\.pdf$/i, "") || "document";
            const outName =
              res.headers.get("x-output-filename") || `${base}_shrunk.pdf`;
            const outSize =
              Number(res.headers.get("x-output-bytes")) || blob.size;
            const reverted = res.headers.get("x-reverted") === "true";
            const gsUsed = res.headers.get("x-gs-used") === "true";
            const imagesTouched =
              Number(res.headers.get("x-images-touched")) || 0;

            doneCount += 1;
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id
                  ? {
                      ...it,
                      status: "done",
                      outputBlob: blob,
                      outputName: outName,
                      outputSize: outSize,
                      reverted,
                      profileUsed: runSettings.profile,
                      gsUsed,
                      imagesTouched,
                      error: undefined,
                    }
                  : it
              )
            );
          }
        } catch (err) {
          console.error(err);
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Network or server error during compression";
          setItems((prev) =>
            prev.map((it) =>
              it.id === current.id ? { ...it, status: "error", error: msg } : it
            )
          );
          toast.error(`Failed: ${current.file.name}`, { description: msg });
        }

        setProgressPct(
          Math.min(96, 6 + Math.round(((i + 1) / snapshot.length) * 90))
        );
      }

      if (doneCount > 0) {
        toast.success(
          `Processed ${doneCount} PDF${doneCount !== 1 ? "s" : ""}`
        );
        requestAnimationFrame(() => {
          resultsRef.current?.scrollIntoView({
            behavior: reduceMotion ? "auto" : "smooth",
            block: "nearest",
          });
        });
      }
    } finally {
      setLoading(false);
      setProgressText("");
      setProgressPct(0);
    }
  };

  const doneItems = items.filter((it) => it.status === "done" && it.outputBlob);
  const totalInputSize = doneItems.reduce((sum, it) => sum + it.file.size, 0);
  const totalOutputSize = doneItems.reduce(
    (sum, it) => sum + (it.outputSize ?? 0),
    0
  );
  const totalSaved = Math.max(0, totalInputSize - totalOutputSize);
  const totalSavedPct =
    totalInputSize > 0 ? Math.round((totalSaved / totalInputSize) * 100) : 0;

  const downloadOne = (item: CompressItem) => {
    if (!item.outputBlob || !item.outputName) return;
    saveAs(item.outputBlob, item.outputName);
  };

  const downloadAllZip = async () => {
    if (doneItems.length === 0) return;
    if (doneItems.length === 1) {
      downloadOne(doneItems[0]);
      return;
    }

    const zip = new JSZip();
    const usedNames = new Set<string>();

    for (const item of doneItems) {
      const rawName = item.outputName || "compressed.pdf";
      let finalName = rawName;
      let counter = 2;
      while (usedNames.has(finalName.toLowerCase())) {
        const stem = rawName.replace(/\.pdf$/i, "");
        finalName = `${stem} (${counter++}).pdf`;
      }
      usedNames.add(finalName.toLowerCase());
      if (item.outputBlob) zip.file(finalName, item.outputBlob);
    }

    const content = await zip.generateAsync({ type: "blob" });
    saveAs(content, "compressed_pdfs.zip");
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          reduceMotion ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }
        }
        className="mb-6"
      >
        <h1 className="flex items-center gap-2.5 text-3xl font-bold tracking-tight">
          <PdfShrinkIcon className="h-7 w-7 text-primary" />
          Compress PDF
        </h1>
        <p className="mt-2 max-w-3xl text-muted-foreground">
          Add PDFs and each file is analyzed to auto-pick a safe profile — then
          tune any file individually. Every PDF keeps its own settings, and the
          before/after size delta is shown for each one. If compression cannot
          make a file smaller, the original is kept.
        </p>
      </motion.div>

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

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Main column */}
        <div className="min-w-0 flex-1 space-y-6">
          {items.length === 0 ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={cn(
                "flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-10 text-center transition-all sm:p-14",
                dragOver
                  ? "border-primary bg-primary/8"
                  : "border-border/70 bg-card/40 hover:border-primary/40"
              )}
            >
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                <PdfShrinkIcon className="h-8 w-8" />
              </div>
              <p className="font-medium">Drop one or more PDFs to compress</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Batch upload supported — up to 200 MB per file. Each PDF is
                analyzed automatically.
              </p>
              <Button
                className="mt-4"
                variant="outline"
                onClick={() => inputRef.current?.click()}
              >
                <Upload className="h-4 w-4" />
                Browse files
              </Button>
            </div>
          ) : (
            <Card
              onDragOver={(e) => {
                e.preventDefault();
                if (!loading) setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={onDrop}
              className={cn(
                "transition-colors",
                dragOver && "border-primary bg-primary/5"
              )}
            >
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 p-4 pb-3 sm:p-6 sm:pb-3">
                <div>
                  <CardTitle className="text-base">
                    {items.length} PDF{items.length > 1 ? "s" : ""} queued
                  </CardTitle>
                  <CardDescription>
                    Select any PDF to edit its own settings
                    {items.length > 0
                      ? ` · ${autoCount} auto-recommended`
                      : ""}
                    . Drop more PDFs here or click Add PDFs.
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={() => inputRef.current?.click()}
                  >
                    <Plus className="h-4 w-4" />
                    Add PDFs
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={loading}
                    onClick={clearAll}
                  >
                    <X className="h-4 w-4" />
                    Clear all
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 p-4 pt-0 sm:p-6 sm:pt-0">
                {items.map((item) => {
                  const active = item.id === activeItem?.id;
                  const savedPct =
                    item.outputSize !== undefined && item.file.size > 0
                      ? Math.max(
                          0,
                          Math.round((1 - item.outputSize / item.file.size) * 100)
                        )
                      : null;
                  const rec = isCompressProfile(item.analysis?.recommended_profile)
                    ? (item.analysis?.recommended_profile as CompressProfile)
                    : null;
                  const rowIsAuto =
                    item.analysisState === "ready" &&
                    !item.analysisFatal &&
                    isAutoSettings(item.settings, rec);

                  return (
                    <div
                      key={item.id}
                      onClick={() => selectItem(item.id)}
                      className={cn(
                        "flex flex-col gap-3 rounded-2xl border px-3 py-3 transition-colors sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4",
                        active
                          ? "border-primary/60 bg-primary/[0.06] shadow-sm"
                          : "border-border/50 bg-muted/20 hover:border-primary/30 hover:bg-muted/30",
                        loading ? "cursor-default" : "cursor-pointer"
                      )}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectItem(item.id);
                        }}
                        aria-pressed={active}
                        aria-label={`Edit settings for ${item.file.name}`}
                        className="flex w-full min-w-0 flex-1 items-center gap-2.5 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:w-auto sm:gap-3"
                      >
                        <div
                          className={cn(
                            "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-10 sm:w-10",
                            item.analysisFatal
                              ? "bg-destructive/10 text-destructive"
                              : active
                                ? "bg-primary text-primary-foreground"
                                : "bg-primary/12 text-primary"
                          )}
                        >
                          {item.status === "processing" || item.analysisState === "analyzing" ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : item.status === "error" ? (
                            <AlertCircle className="h-5 w-5" />
                          ) : item.status === "done" ? (
                            <CheckCircle2 className="h-5 w-5" />
                          ) : (
                            <FileText className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="break-all text-sm font-medium sm:truncate">
                              {item.file.name}
                            </p>
                            {active && (
                              <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                                Editing
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{formatBytes(item.file.size)}</span>
                            {item.status === "processing" && (
                              <span>→ Compressing…</span>
                            )}
                            {item.status === "done" &&
                              item.outputSize !== undefined && (
                                <>
                                  <span>
                                    → {formatBytes(item.outputSize)}
                                  </span>
                                  {item.reverted ? (
                                    <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                                      Original kept
                                    </span>
                                  ) : (
                                    <span
                                      className={cn(
                                        "rounded-full px-1.5 py-0.5 text-[10px] font-semibold",
                                        savedPct && savedPct > 0
                                          ? "bg-primary/12 text-primary"
                                          : "bg-muted text-muted-foreground"
                                      )}
                                    >
                                      −{savedPct ?? 0}%
                                    </span>
                                  )}
                                  {item.profileUsed && (
                                    <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                                      {PROFILES[item.profileUsed].label}
                                    </span>
                                  )}
                                  {item.gsUsed && (
                                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                      Ghostscript
                                    </span>
                                  )}
                                  {item.imagesTouched ? (
                                    <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                      {item.imagesTouched} image
                                      {item.imagesTouched !== 1 ? "s" : ""} tuned
                                    </span>
                                  ) : null}
                                </>
                              )}
                            {item.status === "error" && !item.analysisFatal && (
                              <span className="text-destructive">
                                — {item.error || "Failed"}
                              </span>
                            )}
                          </div>

                          {/* Auto-analysis indicator + why */}
                          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                            {item.analysisState === "analyzing" && (
                              <span className="inline-flex items-center gap-1 text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                Analyzing structure…
                              </span>
                            )}
                            {item.analysisState === "ready" && item.analysisFatal && (
                              <span className="text-destructive">
                                {item.analysisError || ENCRYPTED_MESSAGE}
                              </span>
                            )}
                            {item.analysisState === "ready" && !item.analysisFatal && (
                              <>
                                {rowIsAuto ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 font-semibold text-primary">
                                    <Sparkles className="h-3 w-3" />
                                    Auto-recommended:{" "}
                                    {rec ? PROFILES[rec].label : "Balanced"}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                                    <SlidersHorizontal className="h-3 w-3" />
                                    Manual:{" "}
                                    {PROFILES[item.settings.profile].label}
                                  </span>
                                )}
                                {item.analysis?.tags &&
                                  item.analysis.tags.length > 0 && (
                                    <span className="max-w-full truncate text-muted-foreground">
                                      {item.analysis.tags.slice(0, 3).join(" · ")}
                                    </span>
                                  )}
                              </>
                            )}
                            {item.analysisState === "error" &&
                              item.analysisError && (
                                <span className="text-destructive">
                                  {item.analysisError}
                                </span>
                              )}
                          </div>
                        </div>
                      </button>

                      <div
                        className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {item.status === "done" && item.outputBlob && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => downloadOne(item)}
                            data-tooltip={`Download ${item.outputName}`}
                            aria-label={`Download ${item.outputName}`}
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Download</span>
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          disabled={loading}
                          onClick={() => removeItem(item.id)}
                          data-tooltip={`Remove ${item.file.name}`}
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {/* Ready summary banner */}
          <AnimatePresence>
            {doneItems.length > 0 && (
              <motion.div
                ref={resultsRef}
                initial={reduceMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
                transition={reduceMotion ? { duration: 0 } : { duration: 0.25 }}
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-5 py-4"
              >
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-primary" />
                  <div>
                    <p className="text-sm font-semibold">
                      {doneItems.length} PDF{doneItems.length > 1 ? "s" : ""} ready
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatBytes(totalInputSize)} → {formatBytes(totalOutputSize)}
                      {totalSaved > 0
                        ? ` · saved ${formatBytes(totalSaved)} (${totalSavedPct}%)`
                        : " · originals already optimal, kept unchanged"}
                    </p>
                  </div>
                </div>
                <Button size="sm" onClick={downloadAllZip}>
                  {doneItems.length > 1 ? (
                    <>
                      <Package className="h-4 w-4" />
                      Download All (ZIP)
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      Download PDF
                    </>
                  )}
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Side options — bound to the active PDF's own settings */}
        <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:w-80 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:[scrollbar-width:thin] xl:w-96">
          <Card>
            <CardHeader className="p-4 sm:p-6">
              <CardTitle className="flex items-center gap-2 text-base">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                Compression Settings
              </CardTitle>
              <CardDescription>
                {activeItem ? (
                  <>
                    Editing{" "}
                    <span className="break-all font-medium text-foreground">
                      {activeItem.file.name}
                    </span>{" "}
                    — saved to this file only.
                  </>
                ) : (
                  "Defaults for the next PDF you add."
                )}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-4 pt-0 sm:p-6 sm:pt-0">
              {!activeItem && (
                <div className="rounded-2xl border border-dashed border-border/70 bg-muted/20 p-3.5 text-xs leading-relaxed text-muted-foreground">
                  <Sparkles className="mr-1 inline h-3.5 w-3.5 text-primary" />
                  Add a PDF and it is analyzed automatically to recommend the
                  best profile for that file. You can change anything after.
                </div>
              )}

              {activeItem && (
                <div
                  className={cn(
                    "rounded-2xl border p-3.5 text-xs",
                    activeItem.analysisFatal
                      ? "border-destructive/30 bg-destructive/5"
                      : "border-primary/25 bg-primary/5"
                  )}
                >
                  {activeItem.analysisState === "analyzing" ? (
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      <span>
                        Analyzing{" "}
                        <span className="break-all font-medium text-foreground">
                          {activeItem.file.name}
                        </span>
                        …
                      </span>
                    </div>
                  ) : activeItem.analysisFatal ? (
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1.5 font-semibold text-destructive">
                        <AlertCircle className="h-3.5 w-3.5" />
                        Can&apos;t compress this PDF
                      </p>
                      <p className="leading-relaxed text-muted-foreground">
                        {activeItem.analysisError ||
                          "The file could not be analyzed."}{" "}
                        Remove it from the queue and add a valid, unencrypted
                        PDF.
                      </p>
                    </div>
                  ) : activeRecommended ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <Sparkles className="h-3.5 w-3.5 text-primary" />
                          {activeIsAuto
                            ? "Auto-recommended"
                            : "Auto suggestion"}
                        </p>
                        <span className="rounded-full bg-primary/15 px-2 py-0.5 font-semibold text-primary">
                          {PROFILES[activeRecommended].label}
                        </span>
                      </div>
                      <p className="leading-relaxed text-muted-foreground">
                        {activeItem.analysis?.reason}
                      </p>
                      {activeItem.analysis?.tags &&
                        activeItem.analysis.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {activeItem.analysis.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-background/70 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      {activeIsAuto ? (
                        <p className="text-[11px] text-muted-foreground">
                          You can still override any control below — changes
                          stay with this file.
                        </p>
                      ) : (
                        <div className="space-y-1.5 pt-0.5">
                          <p className="text-[11px] font-medium text-foreground">
                            Manual override active for this file.
                          </p>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 w-full"
                            disabled={loading}
                            onClick={useAutoRecommendation}
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                            Use auto-recommended ({PROFILES[activeRecommended].label})
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <p className="flex items-center gap-1.5 font-semibold">
                        <Sparkles className="h-3.5 w-3.5 text-primary" />
                        Auto-analysis unavailable
                      </p>
                      <p className="leading-relaxed text-muted-foreground">
                        {activeItem.analysisError ||
                          "Balanced is used as a safe default. You can still pick any profile below."}
                      </p>
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-2" role="group" aria-label="Compression profile preset">
                {PROFILE_ORDER.map((key) => {
                  const p = PROFILES[key];
                  const active = currentSettings.profile === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={loading}
                      onClick={() => applyProfile(key)}
                      aria-pressed={active}
                      className={cn(
                        "w-full rounded-2xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60",
                        active
                          ? "border-primary bg-primary/8 shadow-sm"
                          : "border-border/60 bg-card/50 hover:border-primary/40"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{p.label}</span>
                        {p.badge && (
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                              active
                                ? "bg-primary/15 text-primary"
                                : "bg-muted text-muted-foreground"
                            )}
                          >
                            {p.badge}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                        {p.blurb}
                      </p>
                    </button>
                  );
                })}
              </div>

              {preset.usesImages ? (
                <div className="space-y-4 rounded-2xl border border-border/50 bg-muted/20 p-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="compress-quality"
                        className="flex items-center gap-1.5 text-xs font-medium"
                      >
                        <ImageIcon className="h-3.5 w-3.5 text-primary" />
                        JPEG quality
                      </label>
                      <span className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                        {currentSettings.jpegQuality ?? "—"}
                      </span>
                    </div>
                    <input
                      id="compress-quality"
                      type="range"
                      min={40}
                      max={95}
                      step={1}
                      value={currentSettings.jpegQuality ?? 82}
                      disabled={loading || currentSettings.jpegQuality === null}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        if (Number.isFinite(value)) {
                          updateSettings({
                            jpegQuality: Math.min(95, Math.max(40, Math.round(value))),
                          });
                        }
                      }}
                      aria-valuetext={`${currentSettings.jpegQuality ?? 82} JPEG quality`}
                      className="mt-2 h-1.5 w-full cursor-pointer accent-[rgb(var(--primary))] disabled:cursor-not-allowed disabled:opacity-50"
                    />
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Lower values shrink more; 80–85 is a good balance.
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-medium">
                        <Gauge className="h-3.5 w-3.5 text-primary" />
                        Max image DPI
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-primary">
                        {currentSettings.maxDpi ?? "—"}
                      </span>
                    </div>
                    <div
                      className="mt-2 flex flex-wrap gap-1.5"
                      role="group"
                      aria-label="Max image DPI presets"
                    >
                      {DPI_PRESETS.map((dpiPreset) => (
                        <button
                          key={dpiPreset}
                          type="button"
                          disabled={loading}
                          onClick={() => updateSettings({ maxDpi: dpiPreset })}
                          aria-pressed={currentSettings.maxDpi === dpiPreset}
                          className={cn(
                            "rounded-xl px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60",
                            currentSettings.maxDpi === dpiPreset
                              ? "bg-primary text-primary-foreground"
                              : "border border-border/60 bg-background text-muted-foreground hover:text-foreground"
                          )}
                        >
                          {dpiPreset}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      Images above this resolution are downsampled. Already-small
                      images are left alone.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-border/50 bg-muted/20 p-3.5 text-[11px] leading-relaxed text-muted-foreground">
                  <ShieldCheck className="mb-1 inline h-3.5 w-3.5 text-primary" />{" "}
                  Lossless skips image recompression entirely. Pick Balanced or
                  another profile to tune JPEG quality and DPI.
                </div>
              )}

              <div className="space-y-3.5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Grayscale images</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Re-encode images as grayscale JPEG for smaller scans.
                    </p>
                  </div>
                  <Switch
                    checked={currentSettings.grayscale}
                    onCheckedChange={(checked) => updateSettings({ grayscale: checked })}
                    disabled={loading || !preset.usesImages}
                    aria-label="Convert images to grayscale"
                  />
                </div>

                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Strip metadata</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Remove title, author and document info.
                    </p>
                  </div>
                  <Switch
                    checked={currentSettings.stripMetadata}
                    onCheckedChange={(checked) => updateSettings({ stripMetadata: checked })}
                    disabled={loading}
                    aria-label="Strip PDF metadata"
                  />
                </div>

                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Strip attachments</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Drop embedded files and associated file entries.
                    </p>
                  </div>
                  <Switch
                    checked={currentSettings.stripAttachments}
                    onCheckedChange={(checked) =>
                      updateSettings({ stripAttachments: checked })
                    }
                    disabled={loading}
                    aria-label="Strip PDF attachments"
                  />
                </div>

                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium">Linearize (web view)</p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                      Optimise for fast web viewing. Often slightly larger, so the
                      original is kept when it does not shrink.
                    </p>
                  </div>
                  <Switch
                    checked={currentSettings.linearize}
                    onCheckedChange={(checked) => updateSettings({ linearize: checked })}
                    disabled={loading}
                    aria-label="Linearize PDF for fast web view"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  disabled={loading || items.length < 2}
                  onClick={applyCurrentToAll}
                >
                  <CopyCheck className="h-3.5 w-3.5" />
                  Apply current settings to all ({items.length})
                </Button>
                <p className="text-center text-[11px] text-muted-foreground">
                  Batch runs use each PDF&apos;s own saved settings unless you sync
                  them.
                </p>
              </div>

              <Button
                className="w-full gap-2"
                size="lg"
                variant="glow"
                disabled={items.length === 0 || loading || runnableItems.length === 0}
                onClick={runCompress}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {progressText || "Compressing…"}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    {runnableItems.length === 0
                      ? "Nothing to compress"
                      : runnableItems.length > 1
                        ? `Compress ${runnableItems.length} PDFs`
                        : "Compress PDF"}
                  </>
                )}
              </Button>

              {loading && (
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Compression progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPct}
                >
                  <motion.div
                    className="h-full rounded-full bg-primary"
                    animate={{ width: `${progressPct}%` }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 80, damping: 20 }
                    }
                  />
                </div>
              )}

              <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
                Powered by the pdfshrink engine (qpdf/pikepdf + Pillow + optional
                Ghostscript).
              </p>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
