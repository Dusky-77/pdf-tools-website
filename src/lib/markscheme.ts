/**
 * Shared types and pure formatting helpers for the Cambridge Markscheme
 * Guideline Extractor. The extraction itself happens server-side in
 * `scripts/ms_extractor.py`; everything here runs in the browser.
 */

export type MsQuestion = {
  id: string;
  label: string;
  group: string;
  parts: string[];
  answer: string | null;
  marks: number | null;
  marksText: string | null;
  marksEstimated: boolean;
  guidance: string | null;
  extra: string | null;
  guidanceTags: string[];
  hasGuidance: boolean;
  pages: number[];
  pageStart: number;
  pageEnd: number;
  section: string | null;
  isMcq: boolean;
  mcqAnswer: string | null;
};

export type MsMetadata = {
  board: string;
  syllabusCode: string | null;
  syllabusTitle: string | null;
  component: string | null;
  paperNumber: string | null;
  paperTitle: string | null;
  code: string | null;
  session: string | null;
  series: string | null;
  year: number | null;
  level: string;
  maxMark: number | null;
  published: boolean;
};

export type MsGroup = {
  label: string;
  marks: number | null;
  count: number;
  questions: string[];
};

export type MsStats = {
  questionCount: number;
  groupCount: number;
  withGuidance: number;
  withMarks: number;
  totalMarksCounted: number;
  guidanceTags: Record<string, number>;
  pages: number;
  marksEstimated: boolean;
  mcqCount: number;
};

export type MsCapabilities = {
  guidance: boolean;
  marks: boolean;
  sections: boolean;
  mcq: boolean;
  mcqKey: boolean;
  pageRefs: boolean;
  groups: boolean;
  multiDocument: boolean;
  questionPdfExport: boolean;
  estimatedMarks: boolean;
  extractionMode: string;
};

export type MsMcqKeyEntry = { number: number; answer: string; page: number };

export type MsDocument = {
  id: string;
  title: string;
  fileName: string;
  pageStart: number;
  pageEnd: number;
  metadata: MsMetadata;
  kind: "structured" | "mcq";
  mode: "tables" | "text" | "mcq-key" | "none" | string;
  sections: string[];
  groups: MsGroup[];
  mcqKey: MsMcqKeyEntry[];
  questions: MsQuestion[];
  stats: MsStats;
  capabilities: MsCapabilities;
  warnings: string[];
};

export type MsResult = {
  ok: true;
  extractorVersion: string;
  fileName: string;
  pageCount: number;
  documentCount: number;
  bundle: boolean;
  identityInferred?: boolean;
  documents: MsDocument[];
};

export type MsError = {
  ok: false;
  code?: string;
  error: string;
  detail?: string;
  fileName?: string;
  pageCount?: number;
};

export type MsExportOptions = {
  includeGuidance: boolean;
  includeMarks: boolean;
  includePages: boolean;
};

export type MsSortMode = "original" | "marks-desc" | "marks-asc";

export type MsFilters = {
  query: string;
  marks: "all" | "1" | "2" | "3plus" | "with" | "without";
  guidance: "all" | "with" | "without" | string; // or a guidance tag e.g. "ALLOW"
  sort: MsSortMode;
};

export const DEFAULT_FILTERS: MsFilters = {
  query: "",
  marks: "all",
  guidance: "all",
  sort: "original",
};

export const GUIDANCE_TAG_ORDER = [
  "ALLOW",
  "REJECT",
  "IGNORE",
  "NOTE",
  "ACCEPT",
  "MAX",
  "ECF",
  "ORA",
  "CON",
  "OF",
  "DO NOT ACCEPT",
];

export function sortGuidanceTags(tags: string[]): string[] {
  return [...tags].sort((a, b) => {
    const ia = GUIDANCE_TAG_ORDER.indexOf(a);
    const ib = GUIDANCE_TAG_ORDER.indexOf(b);
    if (ia !== -1 || ib !== -1) {
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    }
    return a.localeCompare(b);
  });
}

export function modeLabel(mode: string): string {
  switch (mode) {
    case "tables":
      return "Bordered tables";
    case "text":
      return "Flowing text layout";
    case "mcq-key":
      return "MCQ answer key";
    case "none":
      return "Not extracted";
    default:
      return mode;
  }
}

export function docCode(doc: MsDocument): string {
  const m = doc.metadata;
  if (m.code) return m.code;
  if (m.syllabusCode) return m.syllabusCode;
  return "Cambridge";
}

/** Human-friendly filename stem for exports, e.g. `0417-12_May-June-2025`. */
export function docFileStem(doc: MsDocument, fallback = "markscheme"): string {
  const m = doc.metadata;
  const bits: string[] = [];
  if (m.syllabusCode) bits.push(m.syllabusCode);
  if (m.component) bits.push(m.component);
  let stem = bits.join("-");
  if (m.session) {
    const sessionPart = m.session
      .replace(/\s+/g, "-")
      .replace(/[\\/:*?"<>|]+/g, "-");
    stem += (stem ? "_" : "") + sessionPart;
  }
  if (!stem) {
    stem = (doc.title || fallback)
      .replace(/[^\w\s.-]/g, "")
      .trim()
      .replace(/\s+/g, "_")
      .slice(0, 60);
  }
  return stem || fallback;
}

export function plural(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function pageRangeLabel(q: { pageStart: number; pageEnd: number }): string {
  return q.pageStart === q.pageEnd
    ? `p. ${q.pageStart}`
    : `pp. ${q.pageStart}–${q.pageEnd}`;
}

export function marksLabel(q: MsQuestion): string | null {
  if (q.marks == null) return null;
  if (q.isMcq) return "1 mark";
  return `${q.marks} ${q.marks === 1 ? "mark" : "marks"}`;
}

/* -------------------------------------------------------------------------- */
/* Filtering                                                                  */
/* -------------------------------------------------------------------------- */

function matchesQuery(q: MsQuestion, query: string): boolean {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = [q.label, q.answer || "", q.guidance || "", q.extra || "", q.section || "", q.mcqAnswer || ""]
    .join(" ")
    .toLowerCase();
  return terms.every((t) => haystack.includes(t));
}

export function filterQuestions(
  doc: MsDocument,
  questions: MsQuestion[],
  filters: MsFilters
): MsQuestion[] {
  const filtered = questions.filter((q) => {
    if (!matchesQuery(q, filters.query)) return false;
    switch (filters.marks) {
      case "1":
        if (q.marks !== 1) return false;
        break;
      case "2":
        if (q.marks !== 2) return false;
        break;
      case "3plus":
        if (q.marks == null || q.marks < 3) return false;
        break;
      case "with":
        if (q.marks == null) return false;
        break;
      case "without":
        if (q.marks != null) return false;
        break;
      default:
        break;
    }
    if (filters.guidance === "with") {
      if (!q.hasGuidance) return false;
    } else if (filters.guidance === "without") {
      if (q.hasGuidance) return false;
    } else if (filters.guidance !== "all") {
      // A specific guidance tag (ALLOW / REJECT / ...)
      if (!(q.guidanceTags || []).includes(filters.guidance)) return false;
    }
    return true;
  });

  if (filters.sort === "marks-desc" || filters.sort === "marks-asc") {
    const dir = filters.sort === "marks-desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      const am = a.marks ?? -1;
      const bm = b.marks ?? -1;
      if (am === bm) return 0;
      return (am - bm) * dir;
    });
  }
  return filtered;
}

/** Which filter options actually make sense for this document (derived from its data). */
export function availableTagFilters(doc: MsDocument): string[] {
  const counts = new Map<string, number>();
  for (const q of doc.questions) {
    for (const t of q.guidanceTags || []) counts.set(t, (counts.get(t) || 0) + 1);
  }
  return sortGuidanceTags([...counts.keys()]);
}

/* -------------------------------------------------------------------------- */
/* Formatting                                                                 */
/* -------------------------------------------------------------------------- */

function questionMetaLine(q: MsQuestion, opts: MsExportOptions): string {
  const bits: string[] = [];
  if (opts.includeMarks && q.marks != null) {
    bits.push(q.isMcq ? "1 mark" : `${q.marks} ${q.marks === 1 ? "mark" : "marks"}${q.marksEstimated ? " (est.)" : ""}`);
  }
  if (opts.includePages) bits.push(pageRangeLabel(q));
  return bits.join(" · ");
}

export function formatQuestionPlain(q: MsQuestion, opts: MsExportOptions): string {
  const lines: string[] = [];
  const headerBits = [`${q.label}${q.isMcq ? ` — ${q.mcqAnswer || q.answer || ""}` : ""}`];
  const meta = questionMetaLine(q, opts);
  lines.push(meta ? `${headerBits[0]}  [${meta}]` : headerBits[0]);
  if (q.isMcq) return lines.join("\n");
  if (q.answer) lines.push(q.answer);
  if (opts.includeGuidance && q.guidance) {
    lines.push("");
    lines.push(prefixedBlock("Guidance: ", "          ", q.guidance));
  }
  if (opts.includeGuidance && q.extra) {
    lines.push("");
    lines.push(prefixedBlock("Extra: ", "       ", q.extra));
  }
  return lines.join("\n");
}

function prefixedBlock(firstPrefix: string, contPrefix: string, text: string): string {
  const ls = text.split("\n");
  return ls.map((l, i) => (i === 0 ? firstPrefix + l : contPrefix + l)).join("\n");
}

function docHeading(doc: MsDocument): string {
  return doc.title || doc.fileName;
}

function docMetaLines(doc: MsDocument): string[] {
  const m = doc.metadata;
  const lines: string[] = [];
  if (m.code) lines.push(`Code: ${m.code}`);
  if (m.syllabusTitle) lines.push(`Syllabus: ${m.syllabusTitle}`);
  if (m.paperTitle) lines.push(`Paper: ${m.paperTitle}`);
  if (m.level) lines.push(`Level: ${m.level}`);
  if (m.session) lines.push(`Session: ${m.session}`);
  if (m.maxMark != null) lines.push(`Maximum mark: ${m.maxMark}`);
  lines.push(`Source pages: ${doc.pageStart}–${doc.pageEnd} (${doc.fileName})`);
  return lines;
}

export function documentToText(
  doc: MsDocument,
  questions: MsQuestion[],
  opts: MsExportOptions
): string {
  const out: string[] = [];
  out.push(docHeading(doc));
  out.push("=".repeat(Math.min(80, Math.max(40, docHeading(doc).length))));
  out.push(...docMetaLines(doc));
  out.push("");

  if (doc.kind === "mcq" && questions.length > 0) {
    out.push("ANSWER KEY");
    const answers = questions.map((q) => q.mcqAnswer || q.answer || "–");
    for (let i = 0; i < questions.length; i += 10) {
      const chunk = questions.slice(i, i + 10);
      out.push(chunk.map((q) => `${q.label}: ${q.mcqAnswer || q.answer || "–"}`).join("   "));
    }
    void answers;
    out.push("");
    out.push(`Total: ${questions.length} questions`);
    return out.join("\n");
  }

  for (const q of questions) {
    out.push("-".repeat(72));
    out.push(formatQuestionPlain(q, opts));
  }
  out.push("-".repeat(72));
  return out.join("\n");
}

function mdEscapeTableCell(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\n+/g, " ");
}

function mdQuote(text: string): string {
  return text
    .split("\n")
    .map((l) => `> ${l}`)
    .join("\n");
}

export function documentToMarkdown(
  doc: MsDocument,
  questions: MsQuestion[],
  opts: MsExportOptions
): string {
  const out: string[] = [];
  out.push(`# ${docHeading(doc)}`);
  out.push("");
  out.push(...docMetaLines(doc).map((l) => `- ${l}`));
  out.push("");

  if (doc.kind === "mcq") {
    out.push("## Answer key");
    out.push("");
    out.push("| Question | Answer |");
    out.push("| --- | :---: |");
    for (const q of questions) {
      out.push(`| ${mdEscapeTableCell(q.label)} | ${mdEscapeTableCell(q.mcqAnswer || q.answer || "–")} |`);
    }
    out.push("");
    out.push(`_Total: ${questions.length} questions_`);
    return out.join("\n");
  }

  for (const q of questions) {
    const meta = questionMetaLine(q, opts);
    out.push(`## ${q.label}${meta ? ` — ${meta}` : ""}`);
    if (q.answer) {
      out.push("");
      out.push(q.answer);
    }
    if (opts.includeGuidance && q.guidance) {
      out.push("");
      out.push("**Guidance**");
      out.push("");
      out.push(mdQuote(q.guidance));
    }
    if (opts.includeGuidance && q.extra) {
      out.push("");
      out.push("**Additional notes**");
      out.push("");
      out.push(mdQuote(q.extra));
    }
    out.push("");
  }
  return out.join("\n").trim() + "\n";
}

export function csvEscape(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function documentToCsv(
  doc: MsDocument,
  questions: MsQuestion[],
  opts: MsExportOptions
): string {
  const headers = [
    "Question",
    "Group",
    "Marks",
    "MarksText",
    "Answer",
    "Guidance",
    "GuidanceTags",
    "Extra",
    "Section",
    "PageStart",
    "PageEnd",
    "IsMCQ",
    "MCQAnswer",
  ];
  const rows: string[] = [headers.join(",")];
  for (const q of questions) {
    const row = [
      q.label,
      q.group,
      opts.includeMarks && q.marks != null ? String(q.marks) : "",
      opts.includeMarks ? q.marksText || "" : "",
      q.answer || "",
      opts.includeGuidance ? q.guidance || "" : "",
      opts.includeGuidance ? (q.guidanceTags || []).join(" ") : "",
      opts.includeGuidance ? q.extra || "" : "",
      q.section || "",
      opts.includePages ? String(q.pageStart) : "",
      opts.includePages ? String(q.pageEnd) : "",
      q.isMcq ? "true" : "false",
      q.isMcq ? q.mcqAnswer || "" : "",
    ];
    rows.push(row.map(csvEscape).join(","));
  }
  // BOM so Excel opens UTF-8 correctly.
  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

export function documentToJson(
  doc: MsDocument,
  questions: MsQuestion[],
  opts: MsExportOptions
): string {
  const payload = {
    board: "Cambridge",
    title: doc.title,
    metadata: doc.metadata,
    kind: doc.kind,
    mode: doc.mode,
    pageStart: doc.pageStart,
    pageEnd: doc.pageEnd,
    sourceFile: doc.fileName,
    options: opts,
    stats: { ...doc.stats, exportedQuestionCount: questions.length },
    questions: questions.map((q) => ({
      label: q.label,
      group: q.group,
      parts: q.parts,
      marks: opts.includeMarks ? q.marks : undefined,
      marksEstimated: q.marksEstimated || undefined,
      answer: q.answer,
      guidance: opts.includeGuidance ? q.guidance : undefined,
      extra: opts.includeGuidance ? q.extra : undefined,
      guidanceTags: opts.includeGuidance ? q.guidanceTags : undefined,
      pages: opts.includePages ? q.pages : undefined,
      pageStart: opts.includePages ? q.pageStart : undefined,
      pageEnd: opts.includePages ? q.pageEnd : undefined,
      section: q.section || undefined,
      isMcq: q.isMcq,
      mcqAnswer: q.mcqAnswer || undefined,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

/** Compact single-document JSON used in the "download all" ZIP. */
export function documentToFullJson(doc: MsDocument): string {
  return JSON.stringify(
    {
      title: doc.title,
      metadata: doc.metadata,
      kind: doc.kind,
      mode: doc.mode,
      pageStart: doc.pageStart,
      pageEnd: doc.pageEnd,
      sourceFile: doc.fileName,
      stats: doc.stats,
      capabilities: doc.capabilities,
      warnings: doc.warnings,
      mcqKey: doc.mcqKey,
      questions: doc.questions,
    },
    null,
    2
  );
}

/** Copy-friendly text for a single question (always includes everything). */
export function questionClipboardText(q: MsQuestion): string {
  return formatQuestionPlain(q, { includeGuidance: true, includeMarks: true, includePages: true });
}

/** Search-snippet highlighting helper: splits text into matching / non-matching runs. */
export function highlightParts(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim().toLowerCase();
  if (!q) return [{ text, hit: false }];
  const rawTerms = [...new Set(q.split(/\s+/).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (rawTerms.length === 0) return [{ text, hit: false }];
  const rx = new RegExp(`(${rawTerms.map(escapeRegExp).join("|")})`, "gi");
  const termSet = new Set(rawTerms);
  return text
    .split(rx)
    .filter((p) => p.length > 0)
    .map((p) => ({ text: p, hit: termSet.has(p.toLowerCase()) }));
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Extract specific 1-based pages from a PDF file and return a new PDF Blob. */
export async function extractPdfPages(file: File | Blob, pages: number[]): Promise<Blob> {
  const { PDFDocument } = await import("pdf-lib");
  const bytes = await file.arrayBuffer();
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const out = await PDFDocument.create();
  const total = src.getPageCount();
  const wanted = [...new Set(pages)].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  if (wanted.length === 0) {
    throw new Error("No valid pages to extract.");
  }
  const copied = await out.copyPages(src, wanted.map((p) => p - 1));
  for (const p of copied) out.addPage(p);
  out.setTitle(`Cambridge mark scheme — pages ${wanted.join(", ")}`);
  out.setProducer("PDF Tools — Markscheme Extractor");
  const outBytes = await out.save();
  return new Blob([outBytes as unknown as BlobPart], { type: "application/pdf" });
}
