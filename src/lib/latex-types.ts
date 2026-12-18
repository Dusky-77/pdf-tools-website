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

// ---------------------------------------------------------------------------
// Image assets attached to a compile request.
//
// Assets are held in the browser tab and sent with every compile request; the
// API writes them into the throwaway job directory next to main.tex, so they
// are gone as soon as the job finishes. Nothing is stored long-term.
// ---------------------------------------------------------------------------

export type LatexAssetPayload = {
  /** Sanitised file name, e.g. "photo.png". */
  name: string;
  /** Base64 file contents (no data: URL prefix). */
  data: string;
};

export const LATEX_ASSET_ACCEPT =
  ".png,.jpg,.jpeg,.pdf,image/png,image/jpeg,application/pdf";
// Images are sent as base64 inside the JSON compile request, and Vercel
// Functions reject request bodies over 4.5 MB before they reach the route.
// 2.5 MB of raw images becomes ~3.3 MB of base64, leaving room for the code.
export const MAX_LATEX_ASSETS = 8;
export const MAX_LATEX_ASSET_BYTES = 2 * 1024 * 1024;
export const MAX_LATEX_ASSETS_TOTAL_BYTES = 2.5 * 1024 * 1024;

export function formatLatexMegabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, "");
}

const ASSET_EXTENSIONS = ["png", "jpg", "jpeg", "pdf"] as const;
export type LatexAssetExtension = (typeof ASSET_EXTENSIONS)[number];

/**
 * Normalise an uploaded file name into something safe for both the filesystem
 * and `\includegraphics{...}`: ASCII letters, digits, `_`, `-`, `.`, spaces and
 * parentheses, plus a lowercase png/jpg/jpeg/pdf extension. Spaces and
 * parentheses are kept on purpose — exam PDFs such as
 * `Mathematics (Syllabus D).pdf` are referenced by that exact name in the
 * document, and graphicx handles them. Path separators are stripped first, so
 * the result can never escape the compile job directory. Returns null for
 * unsupported files.
 */
export function sanitizeLatexAssetName(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const base = raw.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = base.slice(dot + 1).toLowerCase();
  if (!ASSET_EXTENSIONS.includes(ext as LatexAssetExtension)) return null;
  const stem = base
    .slice(0, dot)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9._() -]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/-+/g, "-")
    .replace(/^[\s._-]+|[\s._-]+$/g, "")
    .slice(0, 80)
    .replace(/[\s._-]+$/g, "");
  return `${stem || "image"}.${ext}`;
}

/** Pick a name that does not collide (case-insensitively) with existing ones. */
export function uniqueLatexAssetName(
  desired: string,
  taken: Iterable<string>
): string {
  const used = new Set(Array.from(taken, (name) => name.toLowerCase()));
  if (!used.has(desired.toLowerCase())) return desired;
  const dot = desired.lastIndexOf(".");
  const stem = desired.slice(0, dot);
  const ext = desired.slice(dot);
  for (let i = 2; i < 1000; i += 1) {
    const candidate = `${stem}-${i}${ext}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem}-${Date.now()}${ext}`;
}

/** Default snippet inserted/copied for an image. */
export function latexIncludeGraphics(name: string): string {
  return `\\includegraphics[width=0.8\\linewidth]{${name}}`;
}
