"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence, LayoutGroup } from "framer-motion";
import {
  Upload,
  FileText,
  X,
  Plus,
  Trash2,
  Download,
  Package,
  Loader2,
  CheckCircle2,
  Sparkles,
  PanelRight,
} from "lucide-react";
import { toast } from "sonner";
import { PDFDocument } from "pdf-lib";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageThumb } from "@/components/page-thumb";
import { cn, formatBytes, safeFilename } from "@/lib/utils";
import {
  getSkippedPages,
  formatSkipped,
  defaultPartName,
} from "@/lib/pdf-logic";
import { renderAllThumbnails } from "@/lib/pdf-preview";
import { useSplitterStore } from "@/store/splitter-store";

export default function SplitPage() {
  const {
    file,
    ranges,
    isProcessing,
    progress,
    results,
    setFile,
    addRange,
    removeRange,
    updateRangeName,
    clearRanges,
    setProcessing,
    setProgress,
    setResults,
    setError,
    addToHistory,
    reset,
  } = useSplitterStore();

  const [dragOver, setDragOver] = useState(false);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [thumbProgress, setThumbProgress] = useState(0);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [selStart, setSelStart] = useState<number | null>(null);
  const [hoverPage, setHoverPage] = useState<number | null>(null);
  const [sideOpen, setSideOpen] = useState(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const skipped = file ? getSkippedPages(file.totalPages, ranges) : [];
  const skippedStr = formatSkipped(skipped);
  const covered = file ? file.totalPages - skipped.length : 0;

  const processFile = useCallback(
    async (f: File) => {
      if (!f.type.includes("pdf") && !f.name.toLowerCase().endsWith(".pdf")) {
        toast.error("Please upload a PDF file");
        return;
      }
      if (f.size > 100 * 1024 * 1024) {
        toast.error("File too large (max 100 MB)");
        return;
      }
      setLoadingPdf(true);
      setThumbs([]);
      setThumbProgress(0);
      try {
        // Clone buffers: pdf-lib / pdf.js may detach ArrayBuffers
        const buf = await f.arrayBuffer();
        const forCount = buf.slice(0);
        const forStore = buf.slice(0);
        const forThumbs = buf.slice(0);
        const pdf = await PDFDocument.load(forCount, { ignoreEncryption: true });
        const total = pdf.getPageCount();
        if (total === 0) {
          toast.error("PDF has 0 pages");
          return;
        }
        setFile({
          id: crypto.randomUUID(),
          name: f.name,
          size: f.size,
          arrayBuffer: forStore,
          totalPages: total,
          previewUrls: [],
        });
        toast.success(`Loaded ${f.name} · ${total} pages`);
        // Thumbnails in background (own buffer copy)
        renderAllThumbnails(forThumbs, total, 160, 2, (done, t) => {
          setThumbProgress(Math.round((done / t) * 100));
        })
          .then((urls) => {
            setThumbs(urls);
            if (urls.every((u) => !u)) {
              console.warn("All thumbnails empty");
            }
          })
          .catch((err) => {
            console.error("Thumbnail error", err);
          });
      } catch (e) {
        console.error(e);
        toast.error("Failed to read PDF");
      } finally {
        setLoadingPdf(false);
      }
    },
    [setFile]
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const f = e.dataTransfer.files?.[0];
      if (f) processFile(f);
    },
    [processFile]
  );

  // Overlaps ALLOWED — pages already in a range can be selected again for a new range
  const isPageInAnyRange = (page: number) =>
    ranges.some((r) => page >= r.start && page <= r.end);

  const getPreviewRange = (): { start: number; end: number } | null => {
    if (selStart === null || hoverPage === null) return null;
    return {
      start: Math.min(selStart, hoverPage),
      end: Math.max(selStart, hoverPage),
    };
  };

  const preview = getPreviewRange();

  const handlePagePointerDown = (page: number) => {
    if (isProcessing) return;
    setSelStart(page);
    setHoverPage(page);
  };

  const handlePagePointerEnter = (page: number) => {
    if (selStart !== null) setHoverPage(page);
  };

  const commitSelection = useCallback(() => {
    if (selStart === null || hoverPage === null || !file) {
      setSelStart(null);
      setHoverPage(null);
      return;
    }
    const start = Math.min(selStart, hoverPage);
    const end = Math.max(selStart, hoverPage);
    if (start < 1 || end > file.totalPages) {
      setSelStart(null);
      setHoverPage(null);
      return;
    }
    addRange(start, end);
    toast.success(`Added pages ${start}–${end}`);
    setSelStart(null);
    setHoverPage(null);
  }, [selStart, hoverPage, file, addRange]);

  useEffect(() => {
    const up = () => {
      if (selStart !== null) commitSelection();
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => {
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
    };
  }, [selStart, commitSelection]);

  const [manualStart, setManualStart] = useState("");
  const [manualEnd, setManualEnd] = useState("");

  const addManualRange = () => {
    const s = parseInt(manualStart, 10);
    const e = parseInt(manualEnd, 10);
    if (!file || Number.isNaN(s) || Number.isNaN(e)) {
      toast.error("Enter valid page numbers");
      return;
    }
    if (s < 1 || e > file.totalPages || s > e) {
      toast.error("Invalid range");
      return;
    }
    addRange(s, e);
    setManualStart("");
    setManualEnd("");
    toast.success(`Added pages ${s}–${e}`);
  };

  const runSplit = async () => {
    if (!file?.arrayBuffer || ranges.length === 0) return;
    setProcessing(true);
    setProgress(5);
    setResults([]);
    try {
      const src = await PDFDocument.load(file.arrayBuffer, { ignoreEncryption: true });
      const base = file.name.replace(/\.pdf$/i, "");
      const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end);
      const out: {
        id: string;
        name: string;
        blob: Blob;
        pageCount: number;
        size: number;
      }[] = [];

      for (let i = 0; i < sorted.length; i++) {
        const r = sorted[i];
        const name =
          safeFilename(r.customName || "") ||
          defaultPartName(base, i + 1, r.start, r.end);
        const newPdf = await PDFDocument.create();
        const indices = Array.from(
          { length: r.end - r.start + 1 },
          (_, k) => r.start - 1 + k
        );
        const pages = await newPdf.copyPages(src, indices);
        pages.forEach((p) => newPdf.addPage(p));
        const bytes = await newPdf.save();
        const blob = new Blob([bytes as unknown as BlobPart], {
          type: "application/pdf",
        });
        out.push({
          id: r.id,
          name: `${name}.pdf`,
          blob,
          pageCount: r.end - r.start + 1,
          size: blob.size,
        });
        setProgress(Math.round(((i + 1) / sorted.length) * 90) + 5);
      }

      setResults(out);
      setProgress(100);
      requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      addToHistory({
        id: crypto.randomUUID(),
        originalName: file.name,
        createdAt: Date.now(),
        parts: out.map((o) => {
          const r = sorted.find((x) => x.id === o.id)!;
          return {
            name: o.name,
            pages: `${r.start}-${r.end}`,
            size: o.size,
          };
        }),
        skipped: skippedStr,
      });
      toast.success(`Created ${out.length} file${out.length > 1 ? "s" : ""}`);
    } catch (e) {
      console.error(e);
      toast.error("Split failed");
      setError(String(e));
    } finally {
      setProcessing(false);
    }
  };

  const downloadOne = (r: { name: string; blob: Blob }) => saveAs(r.blob, r.name);

  const downloadZip = async () => {
    if (results.length === 0) return;
    const zip = new JSZip();
    results.forEach((r) => zip.file(r.name, r.blob));
    const content = await zip.generateAsync({ type: "blob" });
    const base = file?.name.replace(/\.pdf$/i, "") || "split";
    saveAs(content, `${base}_split.zip`);
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Split workspace</h1>
          <p className="mt-2 text-muted-foreground">
            Select any page ranges (overlaps allowed), name parts, download.
          </p>
        </div>

        {file && (
          <Button
            variant="outline"
            size="sm"
            className="gap-2 lg:hidden"
            onClick={() => setSideOpen((o) => !o)}
          >
            <PanelRight className="h-4 w-4" />
            {sideOpen ? "Hide panel" : "Show panel"}
          </Button>
        )}
      </motion.div>

      {!file && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={onDrop}
          className={cn(
            "relative flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-16 transition-all duration-300",
            dragOver
              ? "border-primary bg-primary/8 scale-[1.01] shadow-xl shadow-primary/15"
              : "border-border/70 bg-card/40 hover:border-primary/40 hover:bg-card/60"
          )}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) processFile(f);
            }}
          />
          <div
            className={cn(
              "mb-6 flex h-20 w-20 items-center justify-center rounded-2xl transition-all",
              dragOver
                ? "bg-primary/20 text-primary scale-110"
                : "bg-muted/60 text-muted-foreground"
            )}
          >
            {loadingPdf ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : (
              <Upload className="h-9 w-9" />
            )}
          </div>
          <p className="text-lg font-medium">
            {dragOver ? "Drop to upload" : "Drag & drop your PDF here"}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">or</p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={() => inputRef.current?.click()}
            disabled={loadingPdf}
          >
            Browse files
          </Button>
        </motion.div>
      )}

      {file && (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Main column */}
          <div className="min-w-0 flex-1 space-y-6">
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
                    <FileText className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="font-semibold">{file.name}</p>
                    <p className="text-sm text-muted-foreground">
                      {file.totalPages} pages · {formatBytes(file.size)}
                      {thumbProgress > 0 && thumbProgress < 100 && (
                        <span> · previews {thumbProgress}%</span>
                      )}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    reset();
                    setThumbs([]);
                    toast.message("Cleared");
                  }}
                >
                  <X className="h-4 w-4" />
                  Clear
                </Button>
              </CardContent>
            </Card>

            {/* Ready results right below file card, outside the side panel */}
            <AnimatePresence>
              {results.length > 0 && (
                <motion.div
                  ref={resultsRef}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                >
                  <ResultsCard
                    results={results}
                    onDownloadOne={downloadOne}
                    onDownloadZip={downloadZip}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Pages</CardTitle>
                <CardDescription>
                  Click and drag to add a range. You can select the same pages again for
                  another part — overlaps are allowed.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div
                  className="grid grid-cols-2 gap-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-4 xl:grid-cols-5 select-none touch-pan-y"
                  onMouseLeave={() => selStart === null && setHoverPage(null)}
                >
                  {Array.from({ length: file.totalPages }, (_, i) => {
                    const page = i + 1;
                    const inRange = isPageInAnyRange(page);
                    const inPreview =
                      !!preview && page >= preview.start && page <= preview.end;
                    return (
                      <PageThumb
                        key={page}
                        page={page}
                        src={thumbs[i]}
                        selected={inRange && !inPreview}
                        inPreview={inPreview}
                        disabled={isProcessing}
                        onPointerDown={() => handlePagePointerDown(page)}
                        onPointerEnter={() => handlePagePointerEnter(page)}
                      />
                    );
                  })}
                </div>

                <div className="mt-6 flex flex-wrap items-end gap-3 border-t border-border/40 pt-6">
                  <div>
                    <label className="mb-1.5 block text-xs text-muted-foreground">
                      Start
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={file.totalPages}
                      value={manualStart}
                      onChange={(e) => setManualStart(e.target.value)}
                      className="w-24"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs text-muted-foreground">
                      End
                    </label>
                    <Input
                      type="number"
                      min={1}
                      max={file.totalPages}
                      value={manualEnd}
                      onChange={(e) => setManualEnd(e.target.value)}
                      className="w-24"
                    />
                  </div>
                  <Button variant="secondary" onClick={addManualRange}>
                    <Plus className="h-4 w-4" />
                    Add range
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Side panel */}
          <AnimatePresence>
            {sideOpen && (
              <motion.aside
                initial={{ opacity: 0, x: 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: 16 }}
                className="w-full shrink-0 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:w-80 xl:w-96"
              >
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">Summary</CardTitle>
                    <CardDescription>
                      {ranges.length} part{ranges.length !== 1 ? "s" : ""} · {covered}{" "}
                      page{covered !== 1 ? "s" : ""} covered
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {skipped.length > 0 ? (
                      <p className="text-muted-foreground">
                        Not in any part: {skippedStr} ({skipped.length})
                      </p>
                    ) : ranges.length > 0 ? (
                      <p className="text-primary">All pages appear in at least one part</p>
                    ) : (
                      <p className="text-muted-foreground">No ranges yet</p>
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-center justify-between pb-3">
                    <CardTitle className="text-base">Parts</CardTitle>
                    {ranges.length > 0 && (
                      <Button variant="ghost" size="sm" onClick={clearRanges}>
                        Clear
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {ranges.length === 0 && (
                      <p className="text-sm text-muted-foreground">
                        Drag across pages or use Start/End to add parts.
                      </p>
                    )}
                    <LayoutGroup>
                      {[...ranges]
                        .sort((a, b) => a.start - b.start || a.end - b.end)
                        .map((r, idx) => {
                          const base = file.name.replace(/\.pdf$/i, "");
                          const def = defaultPartName(base, idx + 1, r.start, r.end);
                          return (
                            <motion.div
                              key={r.id}
                              layout
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              className="rounded-2xl border border-border/50 bg-muted/20 p-3 space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-medium">
                                  {r.start}–{r.end}{" "}
                                  <span className="text-muted-foreground font-normal">
                                    ({r.end - r.start + 1}p)
                                  </span>
                                </span>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                  onClick={() => removeRange(r.id)}
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              </div>
                              <Input
                                className="h-9 text-sm"
                                placeholder={def}
                                value={r.customName ?? ""}
                                onChange={(e) => updateRangeName(r.id, e.target.value)}
                              />
                            </motion.div>
                          );
                        })}
                    </LayoutGroup>

                    <Button
                      size="lg"
                      variant="glow"
                      className="w-full gap-2 mt-2"
                      onClick={runSplit}
                      disabled={isProcessing || ranges.length === 0}
                    >
                      {isProcessing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {progress}%
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          Split PDF
                        </>
                      )}
                    </Button>
                    {isProcessing && (
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <motion.div
                          className="h-full rounded-full bg-primary"
                          animate={{ width: `${progress}%` }}
                          transition={{ type: "spring", stiffness: 80, damping: 20 }}
                        />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function ResultsCard({
  results,
  onDownloadOne,
  onDownloadZip,
}: {
  results: { id: string; name: string; blob: Blob; pageCount: number; size: number }[];
  onDownloadOne: (r: { name: string; blob: Blob }) => void;
  onDownloadZip: () => void;
}) {
  return (
    <Card className="border-primary/30 bg-primary/5">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-primary" />
          <CardTitle className="text-base">
            Ready ({results.length} file{results.length > 1 ? "s" : ""})
          </CardTitle>
        </div>
        {results.length > 1 && (
          <Button size="sm" onClick={onDownloadZip}>
            <Package className="h-4 w-4" />
            Download ZIP
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <div className="grid gap-2 sm:grid-cols-2">
          {results.map((r) => (
            <div
              key={r.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-border/50 bg-card/80 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{r.name}</p>
                <p className="text-xs text-muted-foreground">
                  {r.pageCount}p · {formatBytes(r.size)}
                </p>
              </div>
              <Button size="sm" variant="outline" onClick={() => onDownloadOne(r)}>
                <Download className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}