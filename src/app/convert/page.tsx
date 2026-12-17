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
  FileImage,
  Plus,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import JSZip from "jszip";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { cn, formatBytes } from "@/lib/utils";
import { copySvgAsPng, copySvgMarkup } from "@/lib/clipboard-svg";
import { postPdf, MAX_PDF_BYTES } from "@/lib/upload-pdf";

type SvgPage = { name: string; svg: string };

type PdfQueueItem = {
  id: string;
  file: File;
  status: "idle" | "converting" | "done" | "error";
  error?: string;
  pages: SvgPage[];
};

const MAX_FILE_BYTES = MAX_PDF_BYTES;

export default function ConvertPage() {
  const [items, setItems] = useState<PdfQueueItem[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [outlineText, setOutlineText] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const onFiles = useCallback((fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    const valid: PdfQueueItem[] = [];
    for (const f of incoming) {
      if (!f.type.includes("pdf") && !f.name.toLowerCase().endsWith(".pdf")) {
        toast.error(`Skipped "${f.name}": not a PDF file`);
        continue;
      }
      if (f.size > MAX_FILE_BYTES) {
        toast.error(`Skipped "${f.name}": max 200 MB for conversion`);
        continue;
      }
      valid.push({
        id: crypto.randomUUID(),
        file: f,
        status: "idle",
        pages: [],
      });
    }

    if (valid.length === 0) return;

    setItems((prev) => [...prev, ...valid]);
    if (valid.length === 1) {
      toast.success(`Added: ${valid[0].file.name}`);
    } else {
      toast.success(`Added ${valid.length} PDFs`);
    }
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

  const runConvert = async () => {
    if (items.length === 0 || loading) return;
    setLoading(true);
    const snapshot = [...items];
    let totalSvgs = 0;
    let successCount = 0;

    try {
      for (let i = 0; i < snapshot.length; i++) {
        const current = snapshot[i];
        setProgressText(
          snapshot.length > 1 ? `Converting ${i + 1}/${snapshot.length}…` : "Converting…"
        );

        setItems((prev) =>
          prev.map((it) =>
            it.id === current.id ? { ...it, status: "converting", error: undefined } : it
          )
        );

        try {
          const res = await postPdf("/api/pdf-to-svg", current.file, {
            textAsPath: outlineText ? "true" : "false",
          });
          const raw = await res.text();
          let data: { error?: string; detail?: string; pages?: SvgPage[] } = {};
          try {
            data = JSON.parse(raw);
          } catch {
            const msg =
              res.status === 413
                ? "This PDF is larger than the direct upload limit (about 4.5 MB on Vercel). Connect a Vercel Blob store to the project and redeploy, or run the app locally for large files."
                : "Server returned a non-JSON response.";
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id ? { ...it, status: "error", error: msg, pages: [] } : it
              )
            );
            toast.error(`Failed: ${current.file.name}`, { description: msg });
            continue;
          }

          if (!res.ok || !data.pages) {
            const msg = data.error || "Conversion failed";
            setItems((prev) =>
              prev.map((it) =>
                it.id === current.id
                  ? { ...it, status: "error", error: data.detail?.slice(0, 160) || msg, pages: [] }
                  : it
              )
            );
            toast.error(`Failed: ${current.file.name}`, {
              description: data.detail?.slice?.(0, 200),
            });
            continue;
          }

          const pages = data.pages;
          totalSvgs += pages.length;
          successCount += 1;
          setItems((prev) =>
            prev.map((it) =>
              it.id === current.id ? { ...it, status: "done", pages, error: undefined } : it
            )
          );
        } catch (err) {
          console.error(err);
          const msg =
            err instanceof Error && err.message
              ? err.message
              : "Network or server error during conversion";
          setItems((prev) =>
            prev.map((it) =>
              it.id === current.id ? { ...it, status: "error", error: msg, pages: [] } : it
            )
          );
          toast.error(`Failed: ${current.file.name}`, { description: msg });
        }
      }

      if (successCount > 0) {
        toast.success(
          `Created ${totalSvgs} SVG page${totalSvgs !== 1 ? "s" : ""} across ${successCount} PDF${
            successCount !== 1 ? "s" : ""
          }`
        );
        requestAnimationFrame(() => {
          resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    } finally {
      setLoading(false);
      setProgressText("");
    }
  };

  const downloadOne = (p: SvgPage) => {
    const blob = new Blob([p.svg], { type: "image/svg+xml;charset=utf-8" });
    saveAs(blob, p.name);
  };

  const copyPng = async (p: SvgPage) => {
    try {
      await copySvgAsPng(p.svg);
      toast.success(`Copied ${p.name} as PNG`);
    } catch {
      toast.error("Could not copy as PNG");
    }
  };

  const copySvgCode = async (p: SvgPage) => {
    try {
      await copySvgMarkup(p.svg);
      toast.success(`Copied SVG code for ${p.name}`);
    } catch {
      toast.error("Clipboard permission denied");
    }
  };

  const downloadPdfZip = async (item: PdfQueueItem) => {
    if (item.pages.length === 0) return;
    const zip = new JSZip();
    item.pages.forEach((p) => zip.file(p.name, p.svg));
    const content = await zip.generateAsync({ type: "blob" });
    const base = item.file.name.replace(/\.pdf$/i, "") || "pages";
    saveAs(content, `${base}_svg.zip`);
  };

  const convertedItems = items.filter((it) => it.status === "done" && it.pages.length > 0);
  const totalConvertedPages = convertedItems.reduce((sum, it) => sum + it.pages.length, 0);

  const downloadAllZip = async () => {
    if (convertedItems.length === 0) return;
    if (convertedItems.length === 1) {
      await downloadPdfZip(convertedItems[0]);
      return;
    }

    const zip = new JSZip();
    const usedFolders = new Set<string>();

    for (const item of convertedItems) {
      const rawBase = item.file.name.replace(/\.pdf$/i, "") || "document";
      let folderName = rawBase;
      let counter = 2;
      while (usedFolders.has(folderName.toLowerCase())) {
        folderName = `${rawBase} (${counter++})`;
      }
      usedFolders.add(folderName.toLowerCase());

      const folder = zip.folder(folderName);
      if (folder) {
        item.pages.forEach((p) => folder.file(p.name, p.svg));
      }
    }

    const content = await zip.generateAsync({ type: "blob" });
    saveAs(content, "pdf_svgs_bundle.zip");
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mb-6">
        <h1 className="text-3xl font-bold tracking-tight">PDF → SVG</h1>
        <p className="mt-2 text-muted-foreground max-w-2xl">
          Convert one or more PDFs into vector SVGs using PyMuPDF — the same engine as the
          original CLI. Each PDF gets its own section with individual, per-PDF ZIP, or bundled ZIP downloads.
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
                {loading ? <Loader2 className="h-8 w-8 animate-spin" /> : <Upload className="h-8 w-8" />}
              </div>
              <p className="font-medium">Drop one or more PDFs to convert</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Select multiple files at once or add more anytime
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
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/50 bg-muted/20 px-4 py-3"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        {item.status === "converting" ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : item.status === "error" ? (
                          <AlertCircle className="h-5 w-5 text-destructive" />
                        ) : (
                          <FileText className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-medium text-sm">{item.file.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatBytes(item.file.size)}
                          {item.status === "converting" && " · Converting…"}
                          {item.status === "done" &&
                            ` · ${item.pages.length} SVG${item.pages.length !== 1 ? "s" : ""}`}
                          {item.status === "error" && (
                            <span className="text-destructive"> · {item.error || "Failed"}</span>
                          )}
                        </p>
                      </div>
                    </div>

                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                      disabled={loading}
                      onClick={() => removeItem(item.id)}
                      data-tooltip={`Remove ${item.file.name}`}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          <AnimatePresence>
            {convertedItems.length > 0 && (
              <motion.div
                ref={resultsRef}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="space-y-8"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-primary/5 px-4 py-3">
                  <h2 className="text-lg font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-primary" />
                    {totalConvertedPages} SVG{totalConvertedPages !== 1 ? "s" : ""} across{" "}
                    {convertedItems.length} PDF{convertedItems.length !== 1 ? "s" : ""}
                  </h2>
                  <Button size="sm" onClick={downloadAllZip}>
                    <Package className="h-4 w-4" />
                    {convertedItems.length > 1 ? "Download All (ZIP)" : "Download ZIP"}
                  </Button>
                </div>

                {convertedItems.map((item) => (
                  <section
                    key={item.id}
                    className="space-y-4 rounded-3xl border border-border/60 bg-card/30 p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="truncate font-semibold text-base">{item.file.name}</h3>
                          <p className="text-xs text-muted-foreground">
                            {item.pages.length} SVG page{item.pages.length !== 1 ? "s" : ""}
                          </p>
                        </div>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => downloadPdfZip(item)}>
                        <Package className="h-4 w-4" />
                        Download ZIP
                      </Button>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      {item.pages.map((p) => (
                        <Card key={`${item.id}-${p.name}`} className="overflow-hidden">
                          <CardHeader className="py-3 px-4 flex flex-row items-center justify-between space-y-0">
                            <CardTitle className="text-sm font-medium truncate">{p.name}</CardTitle>
                            <div className="flex gap-1 shrink-0">
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => downloadOne(p)}
                                data-tooltip="Download .svg file"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-[9px] font-semibold"
                                onClick={() => copyPng(p)}
                                data-tooltip="Copy as PNG"
                              >
                                PNG
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => copySvgCode(p)}
                                data-tooltip="Copy SVG source code"
                              >
                                <span className="text-[10px] font-mono font-bold">&lt;/&gt;</span>
                              </Button>
                            </div>
                          </CardHeader>
                          <CardContent className="p-3 pt-0">
                            <div className="rounded-xl border border-border/50 bg-white dark:bg-zinc-950 overflow-auto max-h-48 sm:max-h-64">
                              <div
                                className="p-2 [&_svg]:max-w-full [&_svg]:h-auto"
                                dangerouslySetInnerHTML={{ __html: p.svg }}
                              />
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  </section>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Side options */}
        <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-24 lg:w-80">
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <FileImage className="h-4 w-4 text-primary" />
                Options
              </CardTitle>
              <CardDescription>
                Matches the original <code className="text-xs">ptos.py</code> flags.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-medium">Outline text as paths</p>
                  <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                    Convert text into vector outlines so glyphs stay exact in any
                    environment (no font dependency). Equivalent to CLI{" "}
                    <code className="text-[10px]">--paths</code>.
                  </p>
                </div>
                <Switch
                  checked={outlineText}
                  onCheckedChange={setOutlineText}
                  disabled={loading}
                  aria-label="Outline text as paths"
                />
              </div>

              <Button
                className="w-full gap-2"
                size="lg"
                variant="glow"
                disabled={items.length === 0 || loading}
                onClick={runConvert}
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {progressText || "Converting…"}
                  </>
                ) : (
                  <>
                    <FileImage className="h-4 w-4" />
                    {items.length > 1
                      ? `Convert ${items.length} PDFs to SVG`
                      : "Convert to SVG"}
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </aside>
      </div>
    </div>
  );
}