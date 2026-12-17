"use client";

import { useCallback, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  FileText,
  X,
  Download,
  Package,
  Loader2,
  CheckCircle2,
  Stamp,
  Plus,
  AlertCircle,
  Sparkles,
  Image as ImageIcon,
  Eye,
} from "lucide-react";
import { toast } from "sonner";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { postPdf, MAX_PDF_BYTES } from "@/lib/upload-pdf";
import { cn, formatBytes } from "@/lib/utils";

type FlattenMode = "outlines" | "raster";

type FlattenItem = {
  id: string;
  file: File;
  status: "idle" | "processing" | "done" | "error";
  error?: string;
  outputBlob?: Blob;
  outputName?: string;
  outputSize?: number;
  usedMode?: FlattenMode;
};

const MAX_FILE_BYTES = MAX_PDF_BYTES;
const DPI_PRESETS = [150, 300, 400, 600];

export default function FlattenPage() {
  const [items, setItems] = useState<FlattenItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [progressPct, setProgressPct] = useState(0);

  const [mode, setMode] = useState<FlattenMode>("outlines");
  const [dpi, setDpi] = useState<number>(300);
  const [pages, setPages] = useState<string>("");

  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const onFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const valid: FlattenItem[] = [];
    for (const f of incoming) {
      if (!f.type.includes("pdf") && !f.name.toLowerCase().endsWith(".pdf")) {
        toast.error(`Skipped "${f.name}": not a PDF file`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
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
      valid.length === 1 ? `Added: ${valid[0].file.name}` : `Added ${valid.length} PDFs`
    );
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (loading) return;
    if (e.dataTransfer.files?.length) {
      onFiles(e.dataTransfer.files);
    }
  };

  const removeItem = (id: string) => {
    if (loading) return;
    setItems((prev) => prev.filter((it) => it.id !== id));
  };

  const clearAll = () => {
    if (loading) return;
    setItems([]);
  };

  const pagesValid = (() => {
    const value = pages.trim();
    if (!value) return true;
    if (!/^\d+(-\d+)?$/.test(value)) return false;
    const [start, end = start] = value.split("-").map(Number);
    return Number.isInteger(start) && Number.isInteger(end) && start >= 1 && end >= start;
  })();

  const runFlatten = async () => {
    if (items.length === 0 || loading) return;
    if (mode === "raster" && !pagesValid) {
      toast.error("Invalid page range. Use e.g. 1-3 or 2, or leave blank.");
      return;
    }

    setLoading(true);
    setProgressPct(5);
    const snapshot = [...items];
    let successCount = 0;

    try {
      for (let i = 0; i < snapshot.length; i++) {
        const current = snapshot[i];
        setProgressText(
          snapshot.length > 1
            ? `Flattening ${i + 1}/${snapshot.length}…`
            : "Flattening…"
        );

        setItems((prev) =>
          prev.map((it) =>
            it.id === current.id
              ? { ...it, status: "processing", error: undefined }
              : it
          )
        );

        try {
          const fields: Record<string, string> = { mode };
          if (mode === "raster") {
            fields.dpi = String(Math.min(600, Math.max(72, dpi || 300)));
            if (pages.trim()) {
              fields.pages = pages.trim();
            }
          }

          const res = await postPdf("/api/pdf-flatten", current.file, fields);

          const contentType = res.headers.get("content-type") || "";
          if (!res.ok || contentType.includes("application/json")) {
            let errData: { error?: string; detail?: string } = {};
            try {
              errData = await res.json();
            } catch {
              errData = { error: "Flattening failed" };
            }
            const msg =
              res.status === 413
                ? "This PDF is larger than the direct upload limit (about 4.5 MB on Vercel). Connect a Vercel Blob store to the project and redeploy, or run the app locally for large files."
                : errData.error || "Flattening failed";
            const detail = errData.detail?.slice(0, 200);
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id
                  ? { ...it, status: "error", error: detail || msg }
                  : it
              )
            );
            toast.error(`Failed: ${current.file.name}`, { description: detail || msg });
          } else {
            const blob = await res.blob();
            const base = current.file.name.replace(/\.pdf$/i, "") || "document";
            const outName =
              res.headers.get("x-output-filename") || `${base}_${mode}.pdf`;

            successCount += 1;
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id
                  ? {
                      ...it,
                      status: "done",
                      outputBlob: blob,
                      outputName: outName,
                      outputSize: blob.size,
                      usedMode: mode,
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
              : "Network or server error during flattening";
          setItems((prev) =>
            prev.map((it) =>
              it.id === current.id ? { ...it, status: "error", error: msg } : it
            )
          );
          toast.error(`Failed: ${current.file.name}`, { description: msg });
        }

        setProgressPct(Math.round(((i + 1) / snapshot.length) * 95) + 5);
      }

      if (successCount > 0) {
        toast.success(
          `Flattened ${successCount} PDF${successCount !== 1 ? "s" : ""}`
        );
        requestAnimationFrame(() => {
          resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    } finally {
      setLoading(false);
      setProgressText("");
      setProgressPct(0);
    }
  };

  const doneItems = items.filter((it) => it.status === "done" && it.outputBlob);
  const totalOutputSize = doneItems.reduce((sum, it) => sum + (it.outputSize ?? 0), 0);

  const downloadOne = (item: FlattenItem) => {
    if (!item.outputBlob || !item.outputName) return;
    saveAs(item.outputBlob, item.outputName);
  };

  const previewOne = (item: FlattenItem) => {
    if (!item.outputBlob) return;
    const url = URL.createObjectURL(item.outputBlob);
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
      const rawName = item.outputName || "flattened.pdf";
      let finalName = rawName;
      let counter = 2;
      while (usedNames.has(finalName.toLowerCase())) {
        const stem = rawName.replace(/\.pdf$/i, "");
        finalName = `${stem} (${counter++}).pdf`;
      }
      usedNames.add(finalName.toLowerCase());
      if (item.outputBlob) {
        zip.file(finalName, item.outputBlob);
      }
    }

    const content = await zip.generateAsync({ type: "blob" });
    saveAs(content, "flattened_pdfs.zip");
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight">Flatten PDF</h1>
        <p className="mt-2 text-muted-foreground max-w-2xl">
          Make text unselectable and lock layouts. Vector Outlines converts text to paths
          while retaining embedded images and their transparency. Full Raster converts
          pages to images and is intended for cases that require fully rasterized pages.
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
                "flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-14 transition-all",
                dragOver
                  ? "border-primary bg-primary/8"
                  : "border-border/70 bg-card/40 hover:border-primary/40"
              )}
            >
              <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
                <Upload className="h-8 w-8" />
              </div>
              <p className="font-medium">Drop one or more PDFs to flatten</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Batch upload supported · up to 200 MB per file
              </p>
              <Button className="mt-4" variant="outline" onClick={() => inputRef.current?.click()}>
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
                  const pctDiff =
                    item.outputSize !== undefined && item.file.size > 0
                      ? Math.round(((item.outputSize - item.file.size) / item.file.size) * 100)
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
                          <p className="truncate font-medium text-sm">{item.file.name}</p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                            <span>{formatBytes(item.file.size)}</span>
                            {item.status === "processing" && <span>· Flattening…</span>}
                            {item.status === "done" && item.outputSize !== undefined && (
                              <>
                                <span>→ {formatBytes(item.outputSize)}</span>
                                {pctDiff !== null && (
                                  <span
                                    className={cn(
                                      "rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                                      pctDiff <= 0
                                        ? "bg-primary/12 text-primary"
                                        : "bg-muted text-muted-foreground"
                                    )}
                                  >
                                    {pctDiff > 0 ? `+${pctDiff}%` : `${pctDiff}%`}
                                  </span>
                                )}
                                {item.usedMode && (
                                  <span className="rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-medium text-secondary-foreground">
                                    {item.usedMode}
                                  </span>
                                )}
                              </>
                            )}
                            {item.status === "error" && (
                              <span className="text-destructive">
                                · {item.error || "Failed"}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.status === "done" && item.outputBlob && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              onClick={() => previewOne(item)}
                              data-tooltip="Preview flattened PDF in new tab"
                              aria-label={`Preview ${item.outputName}`}
                            >
                              <Eye className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => downloadOne(item)}
                              data-tooltip={`Download ${item.outputName}`}
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span className="hidden sm:inline">Download</span>
                            </Button>
                          </>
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
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-5 py-4"
              >
                <div className="flex items-center gap-3">
                  <CheckCircle2 className="h-5 w-5 text-primary shrink-0" />
                  <div>
                    <p className="font-semibold text-sm">
                      {doneItems.length} flattened PDF{doneItems.length > 1 ? "s" : ""} ready
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Total output: {formatBytes(totalOutputSize)}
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
        <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-24 lg:w-80 xl:w-96">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <Stamp className="h-4 w-4 text-primary" />
                Flatten Mode
              </CardTitle>
              <CardDescription>
                Matches <code className="text-xs">flattener.py</code> options.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setMode("outlines")}
                  aria-pressed={mode === "outlines"}
                  className={cn(
                    "w-full rounded-2xl border p-3.5 text-left transition-all",
                    mode === "outlines"
                      ? "border-primary bg-primary/8 shadow-sm"
                      : "border-border/60 bg-card/50 hover:border-primary/40"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold text-sm">
                      <Sparkles className="h-4 w-4 text-primary" />
                      Vector Outlines
                    </span>
                    <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-semibold text-primary">
                      Recommended
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                    Converts text to vector paths. Embedded images keep their original
                    pixel dimensions and transparency; no SVG or page-raster conversion.
                  </p>
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => setMode("raster")}
                  aria-pressed={mode === "raster"}
                  className={cn(
                    "w-full rounded-2xl border p-3.5 text-left transition-all",
                    mode === "raster"
                      ? "border-primary bg-primary/8 shadow-sm"
                      : "border-border/60 bg-card/50 hover:border-primary/40"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold text-sm">
                      <ImageIcon className="h-4 w-4 text-primary" />
                      Full Raster
                    </span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                      Image pages
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                    Converts each selected page into a single image at the chosen DPI.
                    Text and vector artwork will no longer remain scalable.
                  </p>
                </button>
              </div>

              <AnimatePresence initial={false}>
                {mode === "raster" && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    className="overflow-hidden space-y-4 pt-1"
                  >
                    <div className="rounded-2xl border border-border/50 bg-muted/20 p-3.5 space-y-3">
                      <div>
                        <label htmlFor="flatten-dpi" className="text-xs font-medium text-foreground">
                          Resolution (DPI)
                        </label>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {DPI_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              disabled={loading}
                              onClick={() => setDpi(preset)}
                              className={cn(
                                "rounded-xl px-2.5 py-1 text-xs font-medium transition-colors",
                                dpi === preset
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-background border border-border/60 text-muted-foreground hover:text-foreground"
                              )}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                        <Input
                          id="flatten-dpi"
                          type="number"
                          min={72}
                          max={600}
                          value={dpi}
                          disabled={loading}
                          onChange={(e) => {
                            const value = Number(e.target.value);
                            setDpi(Number.isFinite(value) && value > 0
                              ? Math.min(600, Math.max(72, Math.round(value)))
                              : 300);
                          }}
                          className="mt-2 h-9 text-sm"
                        />
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          72–600 DPI. Higher values create larger files; raster output is not
                          resolution-independent.
                        </p>
                      </div>

                      <div>
                        <label htmlFor="flatten-pages" className="text-xs font-medium text-foreground">
                          Pages to include (optional)
                        </label>
                        <Input
                          id="flatten-pages"
                          placeholder="e.g. 1-3 or 2 (all if blank)"
                          value={pages}
                          disabled={loading}
                          onChange={(e) => setPages(e.target.value)}
                          className={cn(
                            "mt-1.5 h-9 text-sm",
                            !pagesValid && "border-destructive focus-visible:ring-destructive"
                          )}
                        />
                        {!pagesValid && (
                          <p className="mt-1 text-[11px] text-destructive">
                            Enter a valid page number (2) or range (1-3), with the end page after the start.
                          </p>
                        )}
                        {pages.trim() && pagesValid && (
                          <p className="mt-1 text-[11px] text-muted-foreground">
                            Only these pages will be included in the raster output.
                          </p>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <Button
                className="w-full gap-2"
                size="lg"
                variant="glow"
                disabled={items.length === 0 || loading || (mode === "raster" && !pagesValid)}
                onClick={runFlatten}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {progressText || "Flattening…"}
                  </>
                ) : (
                  <>
                    <Stamp className="h-4 w-4" />
                    {items.length > 1
                      ? `Flatten ${items.length} PDFs`
                      : "Flatten PDF"}
                  </>
                )}
              </Button>

              {loading && (
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label="Flattening progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={progressPct}
                >
                  <motion.div
                    className="h-full rounded-full bg-primary"
                    animate={{ width: `${progressPct}%` }}
                    transition={{ type: "spring", stiffness: 80, damping: 20 }}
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
