export type LatexEngine = "xelatex" | "pdflatex" | "latex";

export type LatexDiagnostic = {
  /** 1-based line in the user's document, when it could be determined. */
  line: number | null;
  message: string;
  severity: "error" | "warning";
  /** File the diagnostic came from, e.g. main.tex or a package .sty file. */
  file?: string | null;
};

export type LatexCompileResponse = {
  ok: boolean;
  engine: LatexEngine;
  engineLabel: string;
  status: "success" | "warnings" | "errors" | "failed";
  pdfBase64?: string;
  pdfBytes?: number;
  pages?: number;
  /** True when the submitted snippet had no \documentclass and was wrapped. */
  wrapped?: boolean;
  errors: LatexDiagnostic[];
  warnings: LatexDiagnostic[];
  log: string;
  durationMs: number;
  runs: number;
  message?: string;
};

export const LATEX_ENGINES: {
  id: LatexEngine;
  label: string;
  short: string;
  hint: string;
}[] = [
  {
    id: "xelatex",
    label: "XeLaTeX",
    short: "XeLaTeX",
    hint: "Unicode fonts, fontspec, modern PDF output. Best for most documents.",
  },
  {
    id: "pdflatex",
    label: "pdfLaTeX",
    short: "pdfLaTeX",
    hint: "The classic LaTeX → PDF engine. Fast and widely compatible.",
  },
  {
    id: "latex",
    label: "LaTeX (DVI → PDF)",
    short: "LaTeX",
    hint: "Runs latex then converts the DVI with dvipdfmx.",
  },
];

export function latexEngineLabel(engine: LatexEngine): string {
  return LATEX_ENGINES.find((e) => e.id === engine)?.label ?? engine;
}
