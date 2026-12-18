"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  ImagePlus,
  Info,
  Keyboard,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  Wand2,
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
import { Switch } from "@/components/ui/switch";
import { LatexEditor, type LatexEditorHandle } from "@/components/latex-editor";
import { PdfCanvasPreview } from "@/components/pdf-canvas-preview";
import { AnimatedCollapse } from "@/components/animated-collapse";
import { cn, formatBytes } from "@/lib/utils";
import {
  LATEX_ASSET_ACCEPT,
  LATEX_ENGINES,
  MAX_LATEX_ASSETS,
  MAX_LATEX_ASSET_BYTES,
  MAX_LATEX_ASSETS_TOTAL_BYTES,
  formatLatexMegabytes,
  latexIncludeGraphics,
  sanitizeLatexAssetName,
  uniqueLatexAssetName,
  type LatexCompileResponse,
  type LatexDiagnostic,
  type LatexEngine,
} from "@/lib/latex-types";

const STORAGE_CODE = "pdf-tools:latex:code";
const STORAGE_SETTINGS = "pdf-tools:latex:settings";

type SavedSettings = {
  engine: LatexEngine;
  stopOnError: boolean;
  autoCompile: boolean;
};

const DEFAULT_SETTINGS: SavedSettings = {
  engine: "xelatex",
  stopOnError: false,
  autoCompile: true,
};

function readSavedSettings(): SavedSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<SavedSettings>;
    return {
      engine: LATEX_ENGINES.some((entry) => entry.id === parsed.engine)
        ? (parsed.engine as LatexEngine)
        : DEFAULT_SETTINGS.engine,
      stopOnError:
        typeof parsed.stopOnError === "boolean"
          ? parsed.stopOnError
          : DEFAULT_SETTINGS.stopOnError,
      autoCompile:
        typeof parsed.autoCompile === "boolean"
          ? parsed.autoCompile
          : DEFAULT_SETTINGS.autoCompile,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function readSavedCode(): string {
  if (typeof window === "undefined") return DEFAULT_DOC;
  try {
    const saved = localStorage.getItem(STORAGE_CODE);
    return saved && saved.trim() ? saved : DEFAULT_DOC;
  } catch {
    return DEFAULT_DOC;
  }
}

// `useSyncExternalStore` gives us a server snapshot of `false` and a client
// snapshot of `true`, so the saved document never causes a hydration
// mismatch and no setState-in-effect is needed.
const subscribeToHydration = () => () => {};
const getHydratedSnapshot = () => true;
const getHydratedServerSnapshot = () => false;


const DEFAULT_DOC = String.raw`\documentclass[11pt]{article}
\usepackage[margin=1in]{geometry}
\usepackage{amsmath,amssymb}
\usepackage{xcolor}
\usepackage{hyperref}

\title{Hello from \texorpdfstring{\LaTeX}{LaTeX}}
\author{PDF Tools}
\date{\today}

\begin{document}
\maketitle

\section{A real math example}
Euler's identity is often called the most beautiful equation:
\[ e^{i\pi} + 1 = 0. \]
And an aligned display:
\begin{align*}
  (a+b)^2 &= a^2 + 2ab + b^2 \\
  \int_0^1 x^2\,dx &= \frac{1}{3}.
\end{align*}

\section{Lists and colour}
\begin{itemize}
  \item Compile with \textbf{XeLaTeX}, \textbf{pdfLaTeX} or \textbf{LaTeX}.
  \item Errors point at the exact line.
  \item \textcolor{blue}{This sentence is blue.}
\end{itemize}

\end{document}
`;

type CompileResult = Omit<LatexCompileResponse, "pdfBase64">;

/** An image attached to the document, held only in this browser tab. */
type AttachedAsset = {
  id: string;
  name: string;
  size: number;
  base64: string;
  previewUrl: string | null;
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result.slice(result.indexOf(",") + 1));
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read the file"));
    reader.readAsDataURL(file);
  });
}

function bytesFromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function StatusBadge({
  compiling,
  result,
  fatalError,
}: {
  compiling: boolean;
  result: CompileResult | null;
  fatalError: string | null;
}) {
  if (compiling) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        Compiling
      </span>
    );
  }
  if (fatalError) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
        <AlertCircle className="h-3.5 w-3.5" />
        Compiler error
      </span>
    );
  }
  if (!result) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-1 text-xs font-medium text-muted-foreground">
        <Info className="h-3.5 w-3.5" />
        Not compiled yet
      </span>
    );
  }
  if (result.status === "failed") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
        <AlertCircle className="h-3.5 w-3.5" />
        Failed
      </span>
    );
  }
  if (result.status === "errors") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        PDF with errors
      </span>
    );
  }
  if (result.status === "warnings") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-600 dark:text-sky-400">
        <AlertTriangle className="h-3.5 w-3.5" />
        Compiled with warnings
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
      <CheckCircle2 className="h-3.5 w-3.5" />
      Compiled
    </span>
  );
}

function DiagnosticRow({
  item,
  onGoToLine,
}: {
  item: LatexDiagnostic;
  onGoToLine: (line: number) => void;
}) {
  const isError = item.severity === "error";
  const content = (
    <>
      <span
        className={cn(
          "mt-0.5 flex h-5 shrink-0 items-center rounded-md px-1.5 text-[10px] font-bold tabular-nums",
          item.line
            ? isError
              ? "bg-destructive/15 text-destructive"
              : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
            : "bg-muted text-muted-foreground"
        )}
      >
        {item.line ? `L${item.line}` : "—"}
      </span>
      <span className="min-w-0 flex-1 break-words font-mono text-[11px] leading-relaxed">
        {item.message}
      </span>
      {item.file && item.file !== "main.tex" && (
        <span className="shrink-0 text-[10px] text-muted-foreground">
          {item.file}
        </span>
      )}
    </>
  );

  if (item.line) {
    return (
      <button
        type="button"
        onClick={() => onGoToLine(item.line as number)}
        data-tooltip="Jump to this line in the editor"
        className={cn(
          "flex w-full items-start gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          isError
            ? "border-destructive/20 bg-destructive/5 hover:bg-destructive/10"
            : "border-amber-500/20 bg-amber-500/5 hover:bg-amber-500/10"
        )}
      >
        {content}
      </button>
    );
  }
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg border px-2 py-1.5",
        isError
          ? "border-destructive/20 bg-destructive/5"
          : "border-amber-500/20 bg-amber-500/5"
      )}
    >
      {content}
    </div>
  );
}

function PageSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading LaTeX compiler">
      <div className="mb-6 space-y-3">
        <div className="h-9 w-56 animate-pulse rounded-xl bg-muted/50" />
        <div className="h-4 w-full max-w-xl animate-pulse rounded-lg bg-muted/40" />
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="h-[60vh] min-h-[360px] animate-pulse rounded-2xl border border-border/50 bg-muted/30" />
        <div className="h-[60vh] min-h-[360px] animate-pulse rounded-2xl border border-border/50 bg-muted/30" />
      </div>
    </div>
  );
}

export default function LatexPage() {
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    getHydratedSnapshot,
    getHydratedServerSnapshot
  );
  const [code, setCode] = useState<string>(readSavedCode);
  const [engine, setEngine] = useState<LatexEngine>(
    () => readSavedSettings().engine
  );
  const [stopOnError, setStopOnError] = useState<boolean>(
    () => readSavedSettings().stopOnError
  );
  const [autoCompile, setAutoCompile] = useState<boolean>(
    () => readSavedSettings().autoCompile
  );

  const [compiling, setCompiling] = useState(false);
  const [result, setResult] = useState<CompileResult | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfSize, setPdfSize] = useState<number | null>(null);
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [assets, setAssets] = useState<AttachedAsset[]>([]);
  const [readingAssets, setReadingAssets] = useState(false);
  const [draggingAssets, setDraggingAssets] = useState(false);
  const [warningsOpen, setWarningsOpen] = useState(true);
  const [logOpen, setLogOpen] = useState(false);

  const editorApi = useRef<LatexEditorHandle | null>(null);
  const codeRef = useRef(code);
  const assetsRef = useRef<AttachedAsset[]>([]);
  const assetInputRef = useRef<HTMLInputElement>(null);
  const compiledCodeRef = useRef<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const pdfUrlRef = useRef<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const lastSettingsRef = useRef(`${engine}|${stopOnError}`);

  const updateCode = useCallback((next: string) => {
    codeRef.current = next;
    setCode(next);
  }, []);

  const applyPdf = useCallback((base64: string | null) => {
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    if (!base64) {
      pdfUrlRef.current = null;
      setPdfUrl(null);
      setPdfSize(null);
      setPdfBytes(null);
      return;
    }
    const bytes = bytesFromBase64(base64);
    const blob = new Blob([bytes as unknown as BlobPart], {
      type: "application/pdf",
    });
    const url = URL.createObjectURL(blob);
    pdfUrlRef.current = url;
    setPdfUrl(url);
    setPdfSize(blob.size);
    setPdfBytes(bytes);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_CODE, code);
      } catch {
        // ignore quota errors
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [code, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_SETTINGS,
        JSON.stringify({ engine, stopOnError, autoCompile })
      );
    } catch {
      // ignore
    }
  }, [engine, stopOnError, autoCompile, hydrated]);

  // Each new build starts with warnings visible only when there are no errors,
  // and the raw log collapsed — both are animated disclosures now.

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
      for (const asset of assetsRef.current) {
        if (asset.previewUrl) URL.revokeObjectURL(asset.previewUrl);
      }
    };
  }, []);

  // ------------------------------------------------------------------
  // Images (kept in this tab's memory only)
  // ------------------------------------------------------------------
  const addAssets = useCallback(async (files: FileList | File[]) => {
    const incoming = Array.from(files);
    if (!incoming.length) return;
    const taken = assetsRef.current.map((asset) => asset.name);
    let total = assetsRef.current.reduce((sum, asset) => sum + asset.size, 0);
    const added: AttachedAsset[] = [];
    setReadingAssets(true);
    try {
      for (const file of incoming) {
        if (assetsRef.current.length + added.length >= MAX_LATEX_ASSETS) {
          toast.error(
            `You can attach up to ${MAX_LATEX_ASSETS} images per document.`
          );
          break;
        }
        const safeName = sanitizeLatexAssetName(file.name);
        if (!safeName) {
          toast.error(
            `${file.name}: only PNG, JPG and PDF files are supported.`
          );
          continue;
        }
        if (file.size === 0) {
          toast.error(`${file.name} is empty.`);
          continue;
        }
        if (file.size > MAX_LATEX_ASSET_BYTES) {
          toast.error(
            `${file.name} is larger than ${formatLatexMegabytes(
              MAX_LATEX_ASSET_BYTES
            )} MB.`
          );
          continue;
        }
        if (total + file.size > MAX_LATEX_ASSETS_TOTAL_BYTES) {
          toast.error(
            `Images would exceed the ${formatLatexMegabytes(
              MAX_LATEX_ASSETS_TOTAL_BYTES
            )} MB total limit.`
          );
          continue;
        }
        try {
          const base64 = await fileToBase64(file);
          const name = uniqueLatexAssetName(safeName, taken);
          taken.push(name);
          total += file.size;
          added.push({
            id:
              typeof crypto !== "undefined" && "randomUUID" in crypto
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            name,
            size: file.size,
            base64,
            previewUrl: /\.(png|jpe?g)$/i.test(name)
              ? URL.createObjectURL(file)
              : null,
          });
        } catch {
          toast.error(`Could not read ${file.name}.`);
        }
      }
      if (added.length > 0) {
        const next = [...assetsRef.current, ...added];
        assetsRef.current = next;
        setAssets(next);
        toast.success(
          added.length === 1
            ? `Added ${added[0].name}`
            : `Added ${added.length} images`
        );
      }
    } finally {
      setReadingAssets(false);
    }
  }, []);

  const removeAsset = useCallback((id: string) => {
    const target = assetsRef.current.find((asset) => asset.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    const next = assetsRef.current.filter((asset) => asset.id !== id);
    assetsRef.current = next;
    setAssets(next);
  }, []);

  const copyAssetCode = async (name: string) => {
    try {
      await navigator.clipboard.writeText(latexIncludeGraphics(name));
      toast.success("Image code copied");
    } catch {
      toast.error("Could not copy the image code");
    }
  };

  const insertAssetCode = (name: string) => {
    editorApi.current?.insertText(`${latexIncludeGraphics(name)}\n`);
    toast.success(`Inserted ${name}`);
  };

  // ------------------------------------------------------------------
  // Compile
  // ------------------------------------------------------------------
  const compile = useCallback(
    async (reveal = true) => {
      const source = codeRef.current;
      if (!source.trim()) {
        toast.error("Write some LaTeX first.");
        return;
      }

      const requestId = requestSeqRef.current + 1;
      requestSeqRef.current = requestId;
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      setCompiling(true);
      setFatalError(null);
      editorApi.current?.setErrorLines([]);

      try {
        const response = await fetch("/api/latex", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            code: source,
            engine,
            stopOnError,
            assets: assetsRef.current.map((asset) => ({
              name: asset.name,
              data: asset.base64,
            })),
          }),
          signal: controller.signal,
        });
        const data = (await response.json().catch(() => null)) as
          | (LatexCompileResponse & { error?: string })
          | null;
        if (!response.ok) {
          throw new Error(
            data?.error ?? `The compiler request failed (${response.status}).`
          );
        }
        if (!data || requestId !== requestSeqRef.current) return;

        const { pdfBase64, ...meta } = data;
        setResult(meta);
        setWarningsOpen(meta.errors.length === 0);
        setLogOpen(false);
        compiledCodeRef.current = source;

        applyPdf(pdfBase64 ?? null);

        editorApi.current?.setErrorLines(
          meta.errors
            .map((item) => item.line)
            .filter((line): line is number => typeof line === "number")
        );

        if (reveal && window.matchMedia("(max-width: 1023px)").matches) {
          previewRef.current?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (requestId !== requestSeqRef.current) return;
        setFatalError(
          error instanceof Error
            ? error.message
            : "The compiler request failed."
        );
        setResult(null);
        applyPdf(null);
        compiledCodeRef.current = source;
        editorApi.current?.setErrorLines([]);
      } finally {
        if (requestId === requestSeqRef.current) setCompiling(false);
      }
    },
    [engine, stopOnError, applyPdf]
  );

  // Auto-compile: only after the first build, so opening the page does not
  // burn a compile for every visitor.
  useEffect(() => {
    if (!hydrated || !autoCompile) return;
    if (compiledCodeRef.current === null) return;
    if (compiling) return;
    if (code === compiledCodeRef.current) return;
    const timer = setTimeout(() => {
      void compile(false);
    }, 3000);
    return () => clearTimeout(timer);
  }, [code, autoCompile, compiling, compile, hydrated]);

  // Changing engine or error mode rebuilds automatically when armed.
  useEffect(() => {
    if (!hydrated) return;
    const signature = `${engine}|${stopOnError}`;
    if (lastSettingsRef.current === signature) return;
    lastSettingsRef.current = signature;
    if (
      autoCompile &&
      compiledCodeRef.current !== null &&
      !compiling
    ) {
      void compile(false);
    }
  }, [engine, stopOnError, autoCompile, compiling, compile, hydrated]);

  // ------------------------------------------------------------------
  // Downloads
  // ------------------------------------------------------------------
  const downloadPdf = () => {
    if (!pdfUrl) return;
    const link = document.createElement("a");
    link.href = pdfUrl;
    link.download = "latex-document.pdf";
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const downloadSource = () => {
    saveAs(
      new Blob([codeRef.current], { type: "text/x-tex;charset=utf-8" }),
      "main.tex"
    );
  };

  const downloadLog = () => {
    if (!result?.log) return;
    saveAs(
      new Blob([result.log], { type: "text/plain;charset=utf-8" }),
      "main.log"
    );
  };

  const copyLog = async () => {
    if (!result?.log) return;
    try {
      await navigator.clipboard.writeText(result.log);
      toast.success("Compiler log copied");
    } catch {
      toast.error("Could not copy the log");
    }
  };

  const goToLine = (line: number) => {
    editorApi.current?.goToLine(line);
    if (window.matchMedia("(max-width: 1023px)").matches) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const loadExample = () => {
    updateCode(DEFAULT_DOC);
    setResult(null);
    setWarningsOpen(true);
    setLogOpen(false);
    setFatalError(null);
    applyPdf(null);
    editorApi.current?.setErrorLines([]);
    editorApi.current?.focus();
    toast.message("Example loaded — press Compile");
  };

  const currentEngine =
    LATEX_ENGINES.find((entry) => entry.id === engine) ?? LATEX_ENGINES[0];

  return (
    <div className="mx-auto max-w-7xl overflow-x-clip px-4 py-8 sm:px-6">
      {!hydrated ? (
        <PageSkeleton />
      ) : (
        <>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h1 className="text-3xl font-bold tracking-tight">LaTeX compiler</h1>
          <p className="mt-2 max-w-2xl text-muted-foreground">
            Write LaTeX in a real code editor and compile it in your browser
            with XeLaTeX, pdfLaTeX or LaTeX. Errors point at the exact line, and
            the PDF is ready to preview and download.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadExample}>
            <Wand2 className="h-4 w-4" />
            Load example
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={downloadSource}
            disabled={!hydrated}
          >
            <FileCode2 className="h-4 w-4" />
            Download .tex
          </Button>
        </div>
      </motion.div>

      <div className="grid gap-5 lg:grid-cols-2 lg:items-start">
        {/* ------------------------------------------------------------------
            Editor column
        ------------------------------------------------------------------ */}
        <div className="min-w-0 space-y-5">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader className="space-y-3 pb-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileCode2 className="h-4 w-4 text-primary" />
                  main.tex
                </CardTitle>
                <CardDescription className="min-h-10">
                  {currentEngine.hint}
                </CardDescription>
              </div>
              <div
                className="flex shrink-0 items-center gap-1 rounded-xl border border-border/60 bg-muted/30 p-1"
                role="group"
                aria-label="TeX engine"
              >
                {LATEX_ENGINES.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    data-tooltip={entry.hint}
                    aria-pressed={engine === entry.id}
                    onClick={() => setEngine(entry.id)}
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      engine === entry.id
                        ? "bg-primary text-primary-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {entry.short}
                  </button>
                ))}
              </div>
            </div>
          </CardHeader>

          <div className="border-t border-border/50 bg-[#0b1220]">
            <div className="h-[54vh] min-h-[340px] lg:h-[calc(100dvh-27rem)] lg:min-h-[400px]">
              <LatexEditor
                value={code}
                onChange={updateCode}
                onCompile={() => void compile(true)}
                apiRef={editorApi}
              />
            </div>
          </div>

          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Keyboard className="h-3.5 w-3.5" />
                <kbd className="rounded border border-border/60 bg-muted px-1 font-mono">
                  Ctrl
                </kbd>
                +
                <kbd className="rounded border border-border/60 bg-muted px-1 font-mono">
                  S
                </kbd>
                to compile
              </span>
              <span>
                <kbd className="rounded border border-border/60 bg-muted px-1 font-mono">
                  Ctrl
                </kbd>
                +
                <kbd className="rounded border border-border/60 bg-muted px-1 font-mono">
                  F
                </kbd>{" "}
                to search or replace
              </span>
              <span>
                {autoCompile
                  ? "Auto-compile builds 3s after you stop typing (after the first build)."
                  : "Auto-compile is off."}
              </span>
              <span>Snippets without \documentclass are wrapped automatically.</span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label
                  htmlFor="auto-compile"
                  className="text-xs text-muted-foreground"
                >
                  Auto-compile
                </label>
                <Switch
                  id="auto-compile"
                  checked={autoCompile}
                  onCheckedChange={setAutoCompile}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <div
                  className="flex items-center gap-1 rounded-xl border border-border/60 bg-muted/30 p-1"
                  role="group"
                  aria-label="Error handling"
                >
                  <button
                    type="button"
                    aria-pressed={!stopOnError}
                    onClick={() => setStopOnError(false)}
                    data-tooltip="Keep compiling after an error and produce a PDF whenever possible (Overleaf's default)."
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      !stopOnError
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Try despite errors
                  </button>
                  <button
                    type="button"
                    aria-pressed={stopOnError}
                    onClick={() => setStopOnError(true)}
                    data-tooltip="Halt at the first error for cleaner debugging."
                    className={cn(
                      "rounded-lg px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      stopOnError
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    Stop on first error
                  </button>
                </div>

                <Button
                  variant="glow"
                  onClick={() => void compile(true)}
                  disabled={!hydrated || compiling}
                  className="min-w-36"
                >
                  {compiling ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Compiling…
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      Compile
                    </>
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="overflow-hidden">
          <CardHeader className="space-y-2 pb-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ImagePlus className="h-4 w-4 text-primary" />
                  Images
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground">
                    {assets.length} / {MAX_LATEX_ASSETS}
                  </span>
                </CardTitle>
                <CardDescription className="mt-1">
                  PNG, JPG or PDF. Up to {MAX_LATEX_ASSETS} files,{" "}
                  {formatLatexMegabytes(MAX_LATEX_ASSET_BYTES)} MB each and{" "}
                  {formatLatexMegabytes(MAX_LATEX_ASSETS_TOTAL_BYTES)} MB in
                  total. They stay in this tab only.
                </CardDescription>
              </div>
              <div className="shrink-0">
                <input
                  ref={assetInputRef}
                  type="file"
                  accept={LATEX_ASSET_ACCEPT}
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    const files = event.target.files;
                    if (files && files.length > 0) void addAssets(files);
                    event.target.value = "";
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => assetInputRef.current?.click()}
                  disabled={
                    readingAssets || assets.length >= MAX_LATEX_ASSETS
                  }
                >
                  {readingAssets ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  Upload images
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-3 border-t border-border/50 p-4">
            <div
              onDragEnter={(event) => {
                event.preventDefault();
                setDraggingAssets(true);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  setDraggingAssets(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDraggingAssets(false);
                const files = event.dataTransfer.files;
                if (files && files.length > 0) void addAssets(files);
              }}
              className={cn(
                "rounded-2xl border-2 border-dashed transition-colors duration-200",
                draggingAssets
                  ? "border-primary/60 bg-primary/5"
                  : "border-border/60 bg-muted/15",
                assets.length === 0
                  ? "flex flex-col items-center justify-center gap-2 px-4 py-8 text-center"
                  : "p-3"
              )}
            >
              {assets.length === 0 ? (
                <>
                  <div
                    className={cn(
                      "flex h-12 w-12 items-center justify-center rounded-2xl border border-border/60 bg-background text-muted-foreground shadow-sm transition-transform duration-300",
                      draggingAssets && "scale-110 text-primary"
                    )}
                  >
                    <ImagePlus className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-medium">
                    {draggingAssets
                      ? "Drop to attach"
                      : "Drag images here to attach them"}
                  </p>
                  <p className="max-w-sm text-xs text-muted-foreground">
                    Then insert one with{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                      {"\\includegraphics{filename}"}
                    </code>
                    .
                  </p>
                </>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2">
                  <AnimatePresence initial={false}>
                    {assets.map((asset) => (
                      <motion.li
                        key={asset.id}
                        layout
                        initial={{ opacity: 0, y: 8, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{
                          opacity: 0,
                          scale: 0.94,
                          transition: { duration: 0.15, ease: "easeIn" },
                        }}
                        transition={{
                          duration: 0.24,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className="group flex min-w-0 flex-col overflow-hidden rounded-xl border border-border/60 bg-background/70 shadow-sm transition-shadow hover:shadow-md"
                      >
                        <div className="relative flex h-28 items-center justify-center overflow-hidden border-b border-border/50 bg-muted/30 p-2">
                          {asset.previewUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={asset.previewUrl}
                              alt={asset.name}
                              draggable={false}
                              className="h-full w-full object-contain drop-shadow-sm"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-1 text-muted-foreground">
                              <FileText className="h-7 w-7" />
                              <span className="text-[10px] font-semibold uppercase tracking-wide">
                                PDF
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="flex min-w-0 flex-col gap-2 p-2.5">
                          <div className="min-w-0">
                            <p
                              className="truncate font-mono text-xs font-medium"
                              data-tooltip={`${asset.name} · ${formatBytes(asset.size)}`}
                            >
                              {asset.name}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {formatBytes(asset.size)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1">
                            <span
                              className="inline-flex flex-1"
                              data-tooltip={`Insert ${latexIncludeGraphics(asset.name)} at the cursor`}
                            >
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-8 w-full px-2 text-xs"
                                onClick={() => insertAssetCode(asset.name)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Insert
                              </Button>
                            </span>
                            <span
                              className="inline-flex"
                              data-tooltip="Copy the LaTeX snippet"
                            >
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8"
                                onClick={() => void copyAssetCode(asset.name)}
                                aria-label={`Copy LaTeX for ${asset.name}`}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            </span>
                            <span
                              className="inline-flex"
                              data-tooltip={`Remove ${asset.name}`}
                            >
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                onClick={() => removeAsset(asset.id)}
                                aria-label={`Remove ${asset.name}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </span>
                          </div>
                        </div>
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              )}
              {readingAssets && (
                <div className="flex items-center justify-center gap-2 pt-3 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Reading images…
                </div>
              )}
            </div>

            <p className="text-[11px] leading-relaxed text-muted-foreground">
              Each compile gets a temporary copy next to main.tex and the server
              deletes it as soon as the build finishes. Use XeLaTeX or pdfLaTeX
              for PNG, JPG and PDF images (the classic LaTeX → DVI engine needs
              EPS); closing the tab clears the list.
            </p>
          </CardContent>
        </Card>
        </div>

        {/* ------------------------------------------------------------------
            Output column
        ------------------------------------------------------------------ */}
        <div ref={previewRef} className="min-w-0 space-y-5 scroll-mt-24">
          {/* Errors and warnings -------------------------------------------- */}
          {result && (result.errors.length > 0 || result.warnings.length > 0) && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  Diagnostics
                </CardTitle>
                <CardDescription>
                  Click a line to jump to it in the editor.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {result.errors.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-destructive">
                      Errors · {result.errors.length}
                    </p>
                    {result.errors.map((item, index) => (
                      <DiagnosticRow
                        key={`error-${index}`}
                        item={item}
                        onGoToLine={goToLine}
                      />
                    ))}
                  </div>
                )}

                {result.warnings.length > 0 && (
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => setWarningsOpen((open) => !open)}
                      aria-expanded={warningsOpen}
                      className="flex w-full cursor-pointer items-center gap-1 rounded-md py-0.5 text-left text-xs font-semibold uppercase tracking-wide text-amber-600 transition-colors hover:text-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-amber-400"
                    >
                      <ChevronDown
                        className={cn(
                          "h-3.5 w-3.5 transition-transform duration-300 ease-out",
                          warningsOpen && "rotate-180"
                        )}
                      />
                      Warnings · {result.warnings.length}
                    </button>
                    <AnimatedCollapse open={warningsOpen}>
                      <div className="space-y-1.5 pt-1.5">
                        {result.warnings.map((item, index) => (
                          <DiagnosticRow
                            key={`warning-${index}`}
                            item={item}
                            onGoToLine={goToLine}
                          />
                        ))}
                      </div>
                    </AnimatedCollapse>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <Card className="overflow-hidden">
            <CardHeader className="space-y-3 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <FileText className="h-4 w-4 text-primary" />
                  PDF preview
                </CardTitle>
                <StatusBadge
                  compiling={compiling}
                  result={result}
                  fatalError={fatalError}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-muted-foreground">
                  {result ? (
                    <>
                      {result.engineLabel}
                      {typeof result.pages === "number" && (
                        <>
                          {" "}
                          · {result.pages} page
                          {result.pages === 1 ? "" : "s"}
                        </>
                      )}
                      {result.durationMs ? (
                        <> · {(result.durationMs / 1000).toFixed(1)}s</>
                      ) : null}
                      {result.wrapped ? (
                        <>
                          {" "}
                          ·{" "}
                          <span
                            data-tooltip="Your snippet had no \documentclass, so it was wrapped in a minimal article document."
                            className="cursor-help underline decoration-dotted underline-offset-2"
                          >
                            snippet wrapped
                          </span>
                        </>
                      ) : null}
                    </>
                  ) : (
                    "Compile to see your document here."
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="inline-flex"
                    data-tooltip="Download the compiled PDF"
                  >
                    <Button
                      size="sm"
                      onClick={downloadPdf}
                      disabled={!pdfUrl}
                      aria-label="Download the compiled PDF"
                    >
                      <Download className="h-4 w-4" />
                      PDF
                    </Button>
                  </span>
                  <span
                    className="inline-flex"
                    data-tooltip="Open the PDF in a new tab"
                  >
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-9 w-9"
                      onClick={() =>
                        pdfUrl && window.open(pdfUrl, "_blank", "noopener")
                      }
                      disabled={!pdfUrl}
                      aria-label="Open the PDF in a new tab"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </Button>
                  </span>
                  <span
                    className="inline-flex"
                    data-tooltip="Download the raw compiler log"
                  >
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-9 w-9"
                      onClick={downloadLog}
                      disabled={!result?.log}
                      aria-label="Download the raw compiler log"
                    >
                      <Terminal className="h-4 w-4" />
                    </Button>
                  </span>
                </div>
              </div>
            </CardHeader>

            <div className="border-t border-border/50">
              {pdfUrl && pdfBytes ? (
                <div className="relative bg-muted/30">
                  <PdfCanvasPreview key={pdfUrl} bytes={pdfBytes} />
                  {compiling && (
                    <div className="absolute inset-0 flex items-center justify-center bg-background/50 backdrop-blur-[1px]">
                      <div className="flex items-center gap-2 rounded-xl border border-border/60 bg-background/95 px-4 py-2 text-sm font-medium shadow-lg">
                        <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        Recompiling…
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex h-[42vh] min-h-[280px] flex-col items-center justify-center gap-3 bg-muted/20 px-6 text-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-muted/60 text-muted-foreground">
                    {compiling ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <FileText className="h-6 w-6" />
                    )}
                  </div>
                  <div>
                    <p className="font-medium">
                      {compiling
                        ? "Building your PDF…"
                        : fatalError
                          ? "Compilation could not start"
                          : "No PDF yet"}
                    </p>
                    <p className="mt-1 max-w-sm text-sm text-muted-foreground">
                      {fatalError ??
                        "Press Compile (or Ctrl+S in the editor) and the compiled document will appear here."}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {result?.message && (
              <div
                className={cn(
                  "flex items-start gap-2 border-t px-4 py-3 text-xs",
                  result.status === "success" || result.status === "warnings"
                    ? "border-border/50 bg-muted/20 text-muted-foreground"
                    : "border-amber-500/25 bg-amber-500/5 text-amber-700 dark:text-amber-300"
                )}
              >
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{result.message}</span>
              </div>
            )}

            {pdfSize ? (
              <div className="border-t border-border/40 px-4 py-2 text-[11px] text-muted-foreground">
                PDF · {formatBytes(pdfSize)}
                {result?.warnings.length
                  ? ` · ${result.warnings.length} warning${
                      result.warnings.length === 1 ? "" : "s"
                    }`
                  : ""}
              </div>
            ) : null}
          </Card>

          {fatalError && (
            <Card className="border-destructive/30 bg-destructive/5">
              <CardContent className="flex items-start gap-3 p-4">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                <div>
                  <p className="text-sm font-medium text-destructive">
                    Could not compile
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {fatalError}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Raw log -------------------------------------------------------- */}
          {result?.log && (
            <Card className="overflow-hidden">
              <CardContent className="p-0">
                <div className="flex items-center gap-2 px-4 py-2.5">
                  <button
                    type="button"
                    onClick={() => setLogOpen((open) => !open)}
                    aria-expanded={logOpen}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg py-1 text-left transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Terminal className="h-4 w-4 shrink-0 text-primary" />
                    <span className="text-sm font-medium">Compiler log</span>
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      {result.runs} run{result.runs === 1 ? "" : "s"}
                    </span>
                    <ChevronDown
                      className={cn(
                        "ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-out",
                        logOpen && "rotate-180"
                      )}
                    />
                  </button>
                  <span
                    className="inline-flex shrink-0"
                    data-tooltip="Copy the raw compiler log"
                  >
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() => void copyLog()}
                      aria-label="Copy the raw compiler log"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </Button>
                  </span>
                </div>
                <AnimatedCollapse open={logOpen}>
                  <pre className="max-h-80 w-full max-w-full overflow-auto border-t border-border/50 bg-muted/20 p-4 font-mono text-[11px] leading-relaxed">
                    {result.log}
                  </pre>
                </AnimatedCollapse>
              </CardContent>
            </Card>
          )}

          {/* First-run help ------------------------------------------------- */}
          {!result && !fatalError && (
            <Card className="border-border/50 bg-card/50">
              <CardContent className="space-y-3 p-4 text-xs text-muted-foreground">
                <p className="flex items-center gap-2 text-sm font-medium text-foreground">
                  <Sparkles className="h-4 w-4 text-primary" />
                  How it works
                </p>
                <ul className="space-y-1.5">
                  <li>
                    • Compile with <strong>XeLaTeX</strong> for Unicode fonts,{" "}
                    <strong>pdfLaTeX</strong> for classic documents, or{" "}
                    <strong>LaTeX</strong> to build a DVI and convert it with
                    dvipdfmx.
                  </li>
                  <li>
                    • <strong>Try despite errors</strong> still produces a PDF
                    when LaTeX can recover;{" "}
                    <strong>Stop on first error</strong> halts immediately.
                  </li>
                  <li>
                    • With auto-compile on, the document rebuilds three seconds
                    after you stop typing — no need to press Compile every time.
                  </li>
                  <li>
                    • Upload images in the <strong>Images</strong> panel and
                    include them with{" "}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                      {"\\includegraphics{filename}"}
                    </code>
                    ; they stay in this tab only and are deleted when you close
                    it.
                  </li>
                  <li>
                    • Your code is saved in this browser; it is sent to the
                    server only to compile it, and temporary files are deleted
                    right after.
                  </li>
                </ul>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
