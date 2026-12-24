"use client";

import { useCallback, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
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

type CompressProfile = "lossless" | "balanced" | "aggressive" | "screen" | "printer";

type ProfilePreset = {
  label: string;
  badge?: string;
  blurb: string;
  jpegQuality: number | null;
  maxDpi: number | null;
  stripMetadata: boolean;
  stripAttachments: boolean;
  usesImages: boolean;
};

const PROFILES: Record<CompressProfile, ProfilePreset> = {
  lossless: {
    label: "Lossless",
    badge: "Safe",
    blurb: "Rebuilds object streams and Flate compression. No image recompression.",
    jpegQuality: null,
    maxDpi: null,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: false,
  },
  balanced: {
    label: "Balanced",
    badge: "Recommended",
    blurb: "Structure pass plus JPEG q82 and a 150 DPI cap on oversized images.",
    jpegQuality: 82,
    maxDpi: 150,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: true,
  },
  aggressive: {
    label: "Aggressive",
    badge: "Smallest",
    blurb: "Ghostscript /ebook pass plus structure; strips metadata and attachments.",
    jpegQuality: 70,
    maxDpi: 120,
    stripMetadata: true,
    stripAttachments: true,
    usesImages: true,
  },
  screen: {
    label: "Screen",
    blurb: "Ghostscript /screen (~72 DPI) for on-screen reading; strips metadata.",
    jpegQuality: 60,
    maxDpi: 72,
    stripMetadata: true,
    stripAttachments: true,
    usesImages: true,
  },
  printer: {
    label: "Printer",
    blurb: "Ghostscript /printer (~300 DPI) for print-quality shrink.",
    jpegQuality: 85,
    maxDpi: 300,
    stripMetadata: false,
    stripAttachments: false,
    usesImages: true,
  },
};

const PROFILE_ORDER: CompressProfile[] = [
  "lossless",
  "balanced",
  "aggressive",
  "screen",
  "printer",
];

const DPI_PRESETS = [72, 120, 150, 200, 300];

type CompressItem = {
  id: string;
  file: File;
  status: "idle" | "processing" | "done" | "error";
  error?: string;
  outputBlob?: Blob;
  outputName?: string;
  outputSize?: number;
  reverted?: boolean;
  profileUsed?: CompressProfile;
  gsUsed?: boolean;
  imagesTouched?: number;
};

export default function CompressPage() {
  const reduceMotion = useReducedMotion() ?? false;
  const [items, setItems] = useState<CompressItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [progressPct, setProgressPct] = useState(0);

  const [profile, setProfile] = useState<CompressProfile>("balanced");
  const [jpegQuality, setJpegQuality] = useState<number | null>(
    PROFILES.balanced.jpegQuality
  );
  const [maxDpi, setMaxDpi] = useState<number | null>(PROFILES.balanced.maxDpi);
  const [grayscale, setGrayscale] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);
  const [stripAttachments, setStripAttachments] = useState(false);
  const [linearize, setLinearize] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const preset = PROFILES[profile];

  const onFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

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
      });
    }

    if (valid.length === 0) return;
    setItems((prev) => [...prev, ...valid]);
    toast.success(
      valid.length === 1
        ? `Added: ${valid[0].file.name}`
        : `Added ${valid.length} PDFs`
    );
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (loading) return;
    if (e.dataTransfer.files?.length) onFiles(e.dataTransfer.files);
  };

  const removeItem = (id: string) => {
    if (loading) return;
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const clearAll = () => {
    if (loading) return;
    setItems([]);
  };

  const applyProfile = (next: CompressProfile) => {
    if (loading) return;
    const nextPreset = PROFILES[next];
    setProfile(next);
    setJpegQuality(nextPreset.jpegQuality);
    setMaxDpi(nextPreset.maxDpi);
    setGrayscale(false);
    setStripMetadata(nextPreset.stripMetadata);
    setStripAttachments(nextPreset.stripAttachments);
  };

  const runCompress = async () => {
    if (items.length === 0 || loading) return;
    setLoading(true);
    setProgressPct(4);
    const snapshot = [...items];
    let doneCount = 0;

    try {
      for (let i = 0; i < snapshot.length; i++) {
        const current = snapshot[i];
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
            profile,
            grayscale: grayscale ? "true" : "false",
            stripMetadata: stripMetadata ? "true" : "false",
            stripAttachments: stripAttachments ? "true" : "false",
            linearize: linearize ? "true" : "false",
          };
          if (jpegQuality !== null) fields.jpegQuality = String(jpegQuality);
          if (maxDpi !== null) fields.maxDpi = String(maxDpi);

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
                      profileUsed: profile,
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

        setProgressPct(Math.min(96, 6 + Math.round(((i + 1) / snapshot.length) * 90)));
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
        transition={reduceMotion ? { duration: 0 } : { duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
        className="mb-6"
      >
        <h1 className="flex items-center gap-2.5 text-3xl font-bold tracking-tight">
          <PdfShrinkIcon className="h-7 w-7 text-primary" />
          Compress PDF
        </h1>
        <p className="mt-2 max-w-2xl text-muted-foreground">
          Shrink PDFs with lossless structure optimization, selective JPEG/DPI
          recompression, or Ghostscript presets. See the before/after size delta
          for every file — if compression cannot make a file smaller, the
          original is kept.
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
                Batch upload supported — up to 200 MB per file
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
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
                <div>
                  <CardTitle className="text-base">
                    {items.length} PDF{items.length > 1 ? "s" : ""} queued
                  </CardTitle>
                  <CardDescription>
                    Drop more PDFs here or click Add PDFs.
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
              <CardContent className="space-y-2.5">
                {items.map((item) => {
                  const savedPct =
                    item.outputSize !== undefined && item.file.size > 0
                      ? Math.max(
                          0,
                          Math.round((1 - item.outputSize / item.file.size) * 100)
                        )
                      : null;

                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/50 bg-muted/20 px-4 py-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                          {item.status === "processing" ? (
                            <Loader2 className="h-5 w-5 animate-spin" />
                          ) : item.status === "error" ? (
                            <AlertCircle className="h-5 w-5 text-destructive" />
                          ) : item.status === "done" ? (
                            <CheckCircle2 className="h-5 w-5 text-primary" />
                          ) : (
                            <FileText className="h-5 w-5" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">
                            {item.file.name}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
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
                            {item.status === "error" && (
                              <span className="text-destructive">
                                — {item.error || "Failed"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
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

        {/* Side options */}
        <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:w-80 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:[scrollbar-width:thin] xl:w-96">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                Compression Profile
              </CardTitle>
              <CardDescription>
                Powered by the pdfshrink engine (qpdf/pikepdf + Pillow +
                optional Ghostscript).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                {PROFILE_ORDER.map((key) => {
                  const p = PROFILES[key];
                  const active = profile === key;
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
                        {jpegQuality ?? "—"}
                      </span>
                    </div>
                    <input
                      id="compress-quality"
                      type="range"
                      min={40}
                      max={95}
                      step={1}
                      value={jpegQuality ?? 82}
                      disabled={loading || jpegQuality === null}
                      onChange={(e) => {
                        const value = Number(e.target.value);
                        if (Number.isFinite(value)) {
                          setJpegQuality(Math.min(95, Math.max(40, Math.round(value))));
                        }
                      }}
                      aria-valuetext={`${jpegQuality ?? 82} JPEG quality`}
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
                        {maxDpi ?? "—"}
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
                          onClick={() => setMaxDpi(dpiPreset)}
                          aria-pressed={maxDpi === dpiPreset}
                          className={cn(
                            "rounded-xl px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-60",
                            maxDpi === dpiPreset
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
                    checked={grayscale}
                    onCheckedChange={setGrayscale}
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
                    checked={stripMetadata}
                    onCheckedChange={setStripMetadata}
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
                    checked={stripAttachments}
                    onCheckedChange={setStripAttachments}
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
                    checked={linearize}
                    onCheckedChange={setLinearize}
                    disabled={loading}
                    aria-label="Linearize PDF for fast web view"
                  />
                </div>
              </div>

              <Button
                className="w-full gap-2"
                size="lg"
                variant="glow"
                disabled={items.length === 0 || loading}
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
                    {items.length > 1
                      ? `Compress ${items.length} PDFs`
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
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}
