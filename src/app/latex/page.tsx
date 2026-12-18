"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { motion } from "framer-motion";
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
  Info,
  Keyboard,
  Loader2,
  Play,
  Sparkles,
  Terminal,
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
import { cn, formatBytes } from "@/lib/utils";
import {
  LATEX_ENGINES,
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

  const editorApi = useRef<LatexEditorHandle | null>(null);
  const codeRef = useRef(code);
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

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current);
    };
  }, []);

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
          body: JSON.stringify({ code: source, engine, stopOnError }),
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
                  <details
                    open={result.errors.length === 0}
                    className="group space-y-1.5"
                  >
                    <summary className="flex cursor-pointer list-none items-center gap-1 text-xs font-semibold uppercase tracking-wide text-amber-600 marker:hidden dark:text-amber-400">
                      <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
                      Warnings · {result.warnings.length}
                    </summary>
                    <div className="space-y-1.5 pt-1.5">
                      {result.warnings.map((item, index) => (
                        <DiagnosticRow
                          key={`warning-${index}`}
                          item={item}
                          onGoToLine={goToLine}
                        />
                      ))}
                    </div>
                  </details>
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
            <Card>
              <CardContent className="p-0">
                <details className="group">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 marker:hidden">
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <Terminal className="h-4 w-4 text-primary" />
                      Compiler log
                      <span className="text-xs font-normal text-muted-foreground">
                        {result.runs} run{result.runs === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={(event) => {
                          event.preventDefault();
                          void copyLog();
                        }}
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Copy
                      </Button>
                      <ChevronDown className="h-4 w-4 text-muted-foreground transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <pre className="max-h-80 w-full max-w-full overflow-auto border-t border-border/50 bg-muted/20 p-4 font-mono text-[11px] leading-relaxed">
                    {result.log}
                  </pre>
                </details>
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
