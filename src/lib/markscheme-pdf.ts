/**
 * Client-side PDF export for extracted Cambridge mark schemes.
 *
 * Builds a clean, print-ready study document with pdf-lib (no new deps, no
 * server round-trip): title block, metadata, warnings, an MCQ answer-key grid
 * when relevant and one card per question with marks, page references and
 * examiner guidance — all respecting the same export options as TXT/MD/CSV.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";
import {
  type MsDocument,
  type MsExportOptions,
  type MsQuestion,
  docCode,
  docFileStem,
  marksLabel,
  modeLabel,
  pageRangeLabel,
} from "./markscheme";

/**
 * PDF export options: the shared content switches plus the two view toggles
 * from the Options panel (MCQ key grid and question-group dividers).
 */
export type MsPdfExportOptions = MsExportOptions & {
  mcqGrid?: boolean;
  groupByQuestion?: boolean;
};

/* -------------------------------------------------------------------------- */
/* Text sanitising (pdf-lib standard fonts use WinAnsi)                       */
/* -------------------------------------------------------------------------- */

const CHAR_REPLACEMENTS: Record<string, string> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201A": ",",
  "\u201C": '"',
  "\u201D": '"',
  "\u201E": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2010": "-",
  "\u2011": "-",
  "\u2012": "-",
  "\u2212": "-",
  "\u2026": "...",
  "\u2022": "-",
  "\u00B7": "-",
  "\u2032": "'",
  "\u2033": '"',
  "\u2192": "->",
  "\u2190": "<-",
  "\u2194": "<->",
  "\u21D2": "=>",
  "\u2264": "<=",
  "\u2265": ">=",
  "\u2260": "!=",
  "\u2248": "~",
  "\u221A": "sqrt",
  "\u2211": "Sum",
  "\u221E": "infinity",
  "\u00D7": "x",
  "\u00F7": "/",
  "\u00B1": "+/-",
  "\u00B5": "u",
  "\u03B1": "alpha",
  "\u03B2": "beta",
  "\u03B3": "gamma",
  "\u0394": "Delta",
  "\u03B4": "delta",
  "\u03BB": "lambda",
  "\u03BC": "mu",
  "\u03C0": "pi",
  "\u03A9": "ohm",
  "\u03C9": "omega",
  "\u2713": "v",
  "\u2714": "v",
  "\u2717": "x",
  "\u2718": "x",
  "\u2610": "[ ]",
  "\u25A1": "[ ]",
  "\u25A0": "-",
  "\u25CF": "-",
  "\u00A0": " ",
  "\u202F": " ",
  "\u2009": " ",
  "\u200B": "",
  "\uFEFF": "",
  "\u00AD": "",
};

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  "\u2070": "0",
  "\u00B9": "1",
  "\u00B2": "2",
  "\u00B3": "3",
  "\u2074": "4",
  "\u2075": "5",
  "\u2076": "6",
  "\u2077": "7",
  "\u2078": "8",
  "\u2079": "9",
  "\u207A": "+",
  "\u207B": "-",
};
const SUBSCRIPT_DIGITS: Record<string, string> = {
  "\u2080": "0",
  "\u2081": "1",
  "\u2082": "2",
  "\u2083": "3",
  "\u2084": "4",
  "\u2085": "5",
  "\u2086": "6",
  "\u2087": "7",
  "\u2088": "8",
  "\u2089": "9",
  "\u208A": "+",
  "\u208B": "-",
};

/** Convert arbitrary extracted text into characters WinAnsi can encode. */
export function pdfSafeText(input: string): string {
  if (!input) return "";
  let out = "";
  for (const raw of input.normalize("NFC")) {
    if (raw === "\n") {
      out += "\n";
      continue;
    }
    if (raw === "\r" || raw === "\t") continue;
    const code = raw.codePointAt(0) ?? 0;
    if (code >= 0x20 && code <= 0x7e) {
      out += raw;
      continue;
    }
    const mapped =
      CHAR_REPLACEMENTS[raw] ??
      SUPERSCRIPT_DIGITS[raw] ??
      SUBSCRIPT_DIGITS[raw];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    // Latin-1 supplement is fully supported by WinAnsi.
    if (code >= 0xa1 && code <= 0xff) {
      out += raw;
      continue;
    }
    // Strip accents from anything else (e.g. Latin Extended) and keep ASCII.
    const base = raw.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    for (const ch of base) {
      const c = ch.codePointAt(0) ?? 0;
      if (c >= 0x20 && c <= 0x7e) out += ch;
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* Colours & layout constants                                                 */
/* -------------------------------------------------------------------------- */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 48;
const FOOTER_H = 34;
const CONTENT_W = PAGE_W - MARGIN * 2;
const BOTTOM_LIMIT = MARGIN + FOOTER_H - 8;

type Col = [number, number, number];
const C = {
  ink: [24, 24, 27] as Col,
  body: [45, 45, 52] as Col,
  muted: [113, 113, 122] as Col,
  faint: [161, 161, 170] as Col,
  accent: [99, 102, 241] as Col,
  accentSoft: [238, 240, 255] as Col,
  border: [226, 228, 235] as Col,
  soft: [246, 247, 250] as Col,
  amber: [146, 64, 14] as Col,
  amberBg: [255, 248, 231] as Col,
  amberBar: [217, 119, 6] as Col,
  emerald: [4, 120, 87] as Col,
  emeraldSoft: [231, 248, 241] as Col,
  rose: [159, 18, 57] as Col,
  roseBg: [255, 241, 244] as Col,
};

const col = (c: Col): RGB => rgb(c[0] / 255, c[1] / 255, c[2] / 255);

/* -------------------------------------------------------------------------- */
/* Minimal flow-layout writer                                                 */
/* -------------------------------------------------------------------------- */

type TextStyle = {
  font: PDFFont;
  size: number;
  leading: number;
  color: Col;
  x: number;
  maxWidth: number;
};

type BlockOptions = {
  background?: Col;
  bar?: Col;
  padX?: number;
  padTop?: number;
  padBottom?: number;
};

class PdfWriter {
  readonly pdf: PDFDocument;
  readonly regular: PDFFont;
  readonly bold: PDFFont;
  readonly italic: PDFFont;
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = MARGIN;
  readonly doc: MsDocument;

  constructor(pdf: PDFDocument, regular: PDFFont, bold: PDFFont, italic: PDFFont, doc: MsDocument) {
    this.pdf = pdf;
    this.regular = regular;
    this.bold = bold;
    this.italic = italic;
    this.doc = doc;
    this.addPage();
  }

  addPage() {
    this.page = this.pdf.addPage([PAGE_W, PAGE_H]);
    this.pages.push(this.page);
    this.y = PAGE_H - MARGIN;
    if (this.pages.length > 1) {
      // Slim running header on continuation pages
      this.y = PAGE_H - MARGIN - 6;
      this.line(MARGIN, this.y + 14, PAGE_W - MARGIN, this.y + 14, C.border, 0.6);
      this.drawRawText(
        `${docCode(this.doc)}${this.doc.metadata.session ? ` · ${this.doc.metadata.session}` : ""}`,
        MARGIN,
        this.y,
        this.regular,
        8,
        C.faint
      );
      const right = pdfSafeText(this.doc.title);
      this.drawRawText(
        right,
        PAGE_W - MARGIN - this.regular.widthOfTextAtSize(right, 8),
        this.y,
        this.regular,
        8,
        C.faint
      );
      this.y -= 16;
    }
  }

  /** Fake-bold helper for characters missing from Helvetica-Bold (e.g. some symbols). */
  width(text: string, font: PDFFont, size: number): number {
    return font.widthOfTextAtSize(pdfSafeText(text), size);
  }

  drawRawText(text: string, x: number, y: number, font: PDFFont, size: number, color: Col) {
    const safe = pdfSafeText(text);
    if (!safe) return;
    this.page.drawText(safe, { x, y, size, font, color: col(color) });
  }

  /** Draw (possibly multi-line) text; returns the y after the last line. */
  text(text: string, x: number, y: number, style: TextStyle): number {
    const lines = wrapText(pdfSafeText(text), style.font, style.size, style.maxWidth);
    let cy = y;
    for (const ln of lines) {
      this.page.drawText(ln, { x, y: cy, size: style.size, font: style.font, color: col(style.color) });
      cy -= style.leading;
    }
    return cy;
  }

  measureHeight(text: string, style: TextStyle): number {
    return wrapText(pdfSafeText(text), style.font, style.size, style.maxWidth).length * style.leading;
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Col, thickness = 0.7) {
    this.page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness,
      color: col(color),
    });
  }

  rect(x: number, yTop: number, w: number, h: number, color: Col, opacity = 1) {
    this.page.drawRectangle({
      x,
      y: yTop - h,
      width: w,
      height: h,
      color: col(color),
      opacity,
      borderWidth: 0,
    });
  }

  outlineRect(x: number, yBottom: number, w: number, h: number, fill: Col | null, border: Col, thickness = 0.7) {
    this.page.drawRectangle({
      x,
      y: yBottom,
      width: w,
      height: h,
      color: fill ? col(fill) : undefined,
      borderColor: col(border),
      borderWidth: thickness,
    });
  }

  ensureSpace(h: number) {
    if (this.y - h < BOTTOM_LIMIT) this.addPage();
  }

  /**
   * Draw a paragraph, optionally inside a tinted callout box with a coloured
   * left bar. Handles page breaks by restarting the box on the new page.
   */
  paragraph(
    text: string,
    style: TextStyle,
    opts: BlockOptions = {}
  ): void {
    const safe = pdfSafeText(text);
    if (!safe.trim()) return;
    const padX = opts.padX ?? (opts.background || opts.bar ? 10 : 0);
    const padTop = opts.padTop ?? (opts.background || opts.bar ? 8 : 0);
    const padBottom = opts.padBottom ?? (opts.background || opts.bar ? 8 : 0);
    const inner: TextStyle = {
      ...style,
      x: style.x + padX,
      maxWidth: style.maxWidth - padX * 2,
    };
    const paragraphs = safe.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    if (paragraphs.length === 0) return;
    const gap = 3;

    const drawChunk = (chunkLines: string[], isFirst: boolean, isLast: boolean) => {
      const textH = chunkLines.reduce((sum, _, i) => sum + inner.leading + (i > 0 ? gap : 0), 0);
      // Remove trailing leading allowance for the final line.
      const contentH = textH - (inner.leading - inner.size * 0.92);
      const boxH = contentH + padTop + padBottom;
      const boxTop = this.y;
      if (opts.background || opts.bar) {
        if (opts.background) {
          if (isFirst) this.rect(style.x, boxTop, style.maxWidth, boxH, opts.background);
          else this.rect(style.x, boxTop, style.maxWidth, boxH, opts.background);
        }
        if (opts.bar) this.rect(style.x, boxTop, 2.6, boxH, opts.bar);
      }
      let cy = boxTop - padTop - inner.size;
      for (let i = 0; i < chunkLines.length; i++) {
        this.page.drawText(chunkLines[i], {
          x: inner.x,
          y: cy,
          size: inner.size,
          font: inner.font,
          color: col(inner.color),
        });
        cy -= inner.leading + (i < chunkLines.length - 1 ? gap : 0);
      }
      this.y = boxTop - boxH - (isLast ? 0 : 0);
    };

    // Flow paragraphs line by line so callouts split cleanly across pages.
    let firstBox = true;
    for (const para of paragraphs) {
      const lines = wrapText(para, inner.font, inner.size, inner.maxWidth);
      let i = 0;
      while (i < lines.length) {
        const chromeH = padTop + padBottom;
        const avail = this.y - BOTTOM_LIMIT - chromeH;
        if (avail < inner.leading) {
          // Box continues on a new page.
          this.addPage();
          firstBox = false;
          continue;
        }
        const fit = Math.max(1, Math.floor((avail + (inner.leading - inner.size)) / inner.leading));
        const chunk = lines.slice(i, i + fit);
        drawChunk(chunk, firstBox, i + chunk.length >= lines.length);
        firstBox = false;
        i += chunk.length;
        if (i < lines.length) this.addPage();
      }
      // small gap between paragraphs inside the same callout
      if (opts.background || opts.bar) this.y -= 0;
      else this.y -= 3;
    }
  }

  /** Draw the document title block at the top of page 1. */
  drawTitleBlock(questions: MsQuestion[], opts: MsExportOptions) {
    const m = this.doc.metadata;
    // Accent band
    this.rect(0, PAGE_H, PAGE_W, 6, C.accent);
    this.y = PAGE_H - MARGIN - 10;

    const title = m.syllabusTitle || this.doc.title || "Cambridge mark scheme";
    this.y = this.text(title, MARGIN, this.y, {
      font: this.bold,
      size: 21,
      leading: 26,
      color: C.ink,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 2;
    this.y = this.text(this.doc.title, MARGIN, this.y, {
      font: this.regular,
      size: 10,
      leading: 14,
      color: C.muted,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 8;

    // Metadata chips as a wrapped line of labels
    const chips: string[] = [];
    if (m.code) chips.push(m.code);
    if (m.session) chips.push(m.session);
    if (m.level) chips.push(m.level);
    if (m.paperTitle) chips.push(m.paperTitle);
    if (m.maxMark != null) chips.push(`Max mark ${m.maxMark}`);
    chips.push(modeLabel(this.doc.mode));
    if (this.doc.kind === "mcq") chips.push("Multiple choice");
    this.y = this.text(chips.join("  ·  "), MARGIN, this.y, {
      font: this.regular,
      size: 8.8,
      leading: 12.5,
      color: C.body,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 6;

    const facts: string[] = [];
    facts.push(`${questions.length} ${questions.length === 1 ? "question" : "questions"} shown`);
    if (this.doc.kind !== "mcq") {
      if (this.doc.stats.withMarks > 0) {
        facts.push(
          `${this.doc.stats.marksEstimated ? "~" : ""}${this.doc.stats.totalMarksCounted} marks counted`
        );
      }
      if (this.doc.stats.withGuidance > 0) facts.push(`${this.doc.stats.withGuidance} with guidance`);
    } else {
      facts.push(`${this.doc.stats.mcqCount} answers`);
    }
    facts.push(
      this.doc.pageStart === this.doc.pageEnd
        ? `Source page ${this.doc.pageStart}`
        : `Source pages ${this.doc.pageStart}-${this.doc.pageEnd}`
    );
    facts.push(`Source file: ${this.doc.fileName}`);
    this.y = this.text(facts.join("  ·  "), MARGIN, this.y, {
      font: this.regular,
      size: 8.2,
      leading: 11.5,
      color: C.muted,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 12;

    // Warnings
    for (const w of this.doc.warnings) {
      const style: TextStyle = {
        font: this.regular,
        size: 8.8,
        leading: 12.2,
        color: C.amber,
        x: MARGIN,
        maxWidth: CONTENT_W,
      };
      const h = this.measureHeight(`!  ${w}`, style) + 14;
      this.ensureSpace(h);
      this.paragraph(`!  ${w}`, style, { background: C.amberBg, bar: C.amberBar, padTop: 7, padBottom: 7 });
      this.y -= 6;
    }

    this.y -= 2;
    this.line(MARGIN, this.y, PAGE_W - MARGIN, this.y, C.border, 0.8);
    this.y -= 18;

    // Restore options for later use by callers (keeps signature tidy)
    void opts;
  }

  drawMcqKey(questions: MsQuestion[], opts: MsPdfExportOptions) {
    const mcq = questions.filter((q) => q.isMcq);
    if (mcq.length === 0) return;

    this.ensureSpace(64);
    this.y = this.text("Answer key", MARGIN, this.y, {
      font: this.bold,
      size: 13,
      leading: 17,
      color: C.ink,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y = this.text("Question number and correct answer.", MARGIN, this.y, {
      font: this.regular,
      size: 8.4,
      leading: 11.5,
      color: C.muted,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 8;

    const cols = 10;
    const gap = 6;
    const cellW = (CONTENT_W - gap * (cols - 1)) / cols;
    const cellH = 34;
    let idx = 0;
    while (idx < mcq.length) {
      this.ensureSpace(cellH + 4);
      const rowTop = this.y;
      for (let c = 0; c < cols && idx < mcq.length; c++, idx++) {
        const q = mcq[idx];
        const x = MARGIN + c * (cellW + gap);
        this.outlineRect(x, rowTop - cellH, cellW, cellH, C.soft, C.border, 0.7);
        const number = pdfSafeText(q.label);
        const nw = this.regular.widthOfTextAtSize(number, 7.4);
        this.drawRawText(number, x + (cellW - nw) / 2, rowTop - 12, this.regular, 7.4, C.muted);
        const ans = pdfSafeText(q.mcqAnswer || q.answer || "-");
        const aw = this.bold.widthOfTextAtSize(ans, 13);
        this.drawRawText(ans, x + (cellW - aw) / 2, rowTop - 27, this.bold, 13, C.accent);
      }
      this.y = rowTop - cellH - gap;
    }
    void opts;
    this.y -= 8;

    const hasDetail = mcq.some(
      (q) => (opts.includeGuidance && q.guidance) || (q.answer && !/^[A-H]$/i.test(q.answer.trim()))
    );
    if (!hasDetail) return;

    this.ensureSpace(30);
    this.line(MARGIN, this.y + 6, PAGE_W - MARGIN, this.y + 6, C.border, 0.7);
    this.y -= 8;
    this.y = this.text("Notes on individual questions", MARGIN, this.y, {
      font: this.bold,
      size: 10.5,
      leading: 14,
      color: C.ink,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
    this.y -= 6;
    for (const q of mcq) {
      const noteLines: string[] = [];
      if (opts.includeGuidance && q.guidance) noteLines.push(q.guidance);
      if (q.answer && !/^[A-H]$/i.test(q.answer.trim())) noteLines.push(q.answer);
      if (noteLines.length === 0) continue;
      const itemStyle: TextStyle = {
        font: this.regular,
        size: 9.2,
        leading: 12.8,
        color: C.body,
        x: MARGIN + 6,
        maxWidth: CONTENT_W - 6,
      };
      const label = `Question ${q.label}${q.mcqAnswer ? ` (${q.mcqAnswer})` : ""}`;
      const h = this.measureHeight(`${label}: ${noteLines.join(" — ")}`, itemStyle) + 6;
      this.ensureSpace(h);
      this.y = this.text(`${label}: ${noteLines.join(" — ")}`, itemStyle.x, this.y, itemStyle);
      this.y -= 6;
    }
  }

  drawQuestions(questions: MsQuestion[], opts: MsPdfExportOptions) {
    const showMarks = opts.includeMarks && this.doc.stats.withMarks > 0;
    const showPages = opts.includePages;
    const showGuidance = opts.includeGuidance && this.doc.stats.withGuidance > 0;

    if (this.doc.kind === "mcq") {
      // The key grid is the primary content for MCQs; still list each question
      // compactly so marks/page refs respect the export options.
      this.ensureSpace(40);
      this.line(MARGIN, this.y + 4, PAGE_W - MARGIN, this.y + 4, C.border, 0.7);
      this.y -= 10;
      this.y = this.text("Question list", MARGIN, this.y, {
        font: this.bold,
        size: 12,
        leading: 16,
        color: C.ink,
        x: MARGIN,
        maxWidth: CONTENT_W,
      });
      this.y -= 8;
      for (const q of questions) {
        const marks = showMarks ? marksLabel(q) : null;
        const pages = showPages ? pageRangeLabel(q) : null;
        const bits = [`${q.label}.`, q.mcqAnswer || q.answer || "-"];
        if (marks) bits.push(`(${marks})`);
        if (pages) bits.push(`· ${pages}`);
        const line = bits.join(" ");
        const style: TextStyle = {
          font: this.regular,
          size: 9.4,
          leading: 13.5,
          color: C.body,
          x: MARGIN,
          maxWidth: CONTENT_W,
        };
        const h = this.measureHeight(line, style);
        this.ensureSpace(h);
        this.y = this.text(line, MARGIN, this.y, style);
      }
      return;
    }

    let lastSection: string | null = null;
    let lastGroup: string | null = null;
    let first = true;
    const showGroups =
      opts.groupByQuestion !== false && this.doc.groups.length > 1 && questions.some((q) => q.group);
    for (const q of questions) {
      if (showGroups && q.group && q.group !== lastGroup) {
        lastGroup = q.group;
        this.ensureSpace(42);
        if (!first) this.y -= 4;
        const gInfo = this.doc.groups.find((g) => g.label === q.group);
        const heading = `Question ${q.group}`;
        this.y = this.text(heading, MARGIN, this.y, {
          font: this.bold,
          size: 10.2,
          leading: 14,
          color: C.accent,
          x: MARGIN,
          maxWidth: CONTENT_W,
        });
        if (gInfo && gInfo.count > 1) {
          const meta = `${gInfo.count} parts${gInfo.marks != null && gInfo.marks > 0 ? ` - ${gInfo.marks} marks` : ""}`;
          this.drawRawText(meta, MARGIN + this.bold.widthOfTextAtSize(pdfSafeText(heading), 10.2) + 8, this.y + 9.5, this.regular, 8.2, C.muted);
        }
        this.line(MARGIN, this.y + 4, PAGE_W - MARGIN, this.y + 4, C.border, 0.7);
        this.y -= 14;
        first = true;
      }
      if (q.section && q.section !== lastSection) {
        lastSection = q.section;
        this.ensureSpace(40);
        if (!first) this.y -= 6;
        this.y = this.text(q.section, MARGIN, this.y, {
          font: this.bold,
          size: 9,
          leading: 13,
          color: C.accent,
          x: MARGIN,
          maxWidth: CONTENT_W,
        });
        this.line(MARGIN, this.y + 4, PAGE_W - MARGIN, this.y + 4, C.border, 0.6);
        this.y -= 12;
        first = false;
      }

      const marksTextRaw = showMarks ? marksLabel(q) : null;
      const marksText = marksTextRaw ? `${q.marksEstimated ? "~" : ""}${marksTextRaw}` : null;
      const pagesText = showPages ? pageRangeLabel(q) : null;

      // Keep the question header together with at least a few answer lines.
      this.ensureSpace(58);
      if (!first) {
        this.line(MARGIN, this.y + 8, PAGE_W - MARGIN, this.y + 8, C.border, 0.5);
        this.y -= 8;
      }
      first = false;

      const headerY = this.y;
      // Label badge
      const label = q.label;
      const labelW = this.bold.widthOfTextAtSize(pdfSafeText(label), 10.5);
      const badgeW = Math.max(26, labelW + 16);
      this.rect(MARGIN, headerY + 5, badgeW, 19, C.accentSoft);
      this.page.drawText(pdfSafeText(label), {
        x: MARGIN + (badgeW - labelW) / 2,
        y: headerY + 1.5,
        size: 10.5,
        font: this.bold,
        color: col(C.accent),
      });

      // Right-aligned marks + page refs
      const rightBits = [marksText, pagesText].filter(Boolean) as string[];
      if (rightBits.length > 0) {
        const right = rightBits.join("  ·  ");
        const rw = this.regular.widthOfTextAtSize(pdfSafeText(right), 8.8);
        this.drawRawText(right, PAGE_W - MARGIN - rw, headerY + 2.5, this.regular, 8.8, C.muted);
      }
      this.y = headerY - 16;

      // Answer
      if (q.answer && q.answer.trim()) {
        const answerText = q.isMcq ? `${q.answer}` : q.answer;
        const style: TextStyle = {
          font: this.regular,
          size: 9.8,
          leading: 13.8,
          color: C.ink,
          x: MARGIN + 2,
          maxWidth: CONTENT_W - 4,
        };
        this.paragraph(answerText, style, { padX: 0, padTop: 0, padBottom: 0 });
        this.y -= 4;
      }

      // Guidance callout
      if (showGuidance && q.guidance && q.guidance.trim()) {
        const tagLine =
          q.guidanceTags && q.guidanceTags.length > 0 ? `GUIDANCE  ·  ${q.guidanceTags.join(" · ")}` : "GUIDANCE";
        const labelStyle: TextStyle = {
          font: this.bold,
          size: 7.4,
          leading: 10,
          color: C.amberBar,
          x: MARGIN + 10,
          maxWidth: CONTENT_W - 20,
        };
        const bodyStyle: TextStyle = {
          font: this.regular,
          size: 9,
          leading: 12.6,
          color: C.amber,
          x: MARGIN + 10,
          maxWidth: CONTENT_W - 20,
        };
        // Measure enough of the callout to avoid awkward single-line orphans.
        const needed = Math.min(
          120,
          14 + this.measureHeight(tagLine, labelStyle) + 2 + this.measureHeight(q.guidance, bodyStyle)
        );
        this.ensureSpace(needed);
        const top = this.y;
        // background is painted by paragraph(); we paint label separately after
        // reserving its line so both share one tinted box look.
        const hadSpace = top;
        void hadSpace;
        this.y -= 12;
        this.paragraph(tagLine, labelStyle, { background: C.amberBg, bar: C.amberBar, padTop: 0, padBottom: 0, padX: 10 });
        this.y += 12 - 10;
        this.paragraph(q.guidance, bodyStyle, { background: C.amberBg, bar: C.amberBar, padTop: 0, padBottom: 8, padX: 10 });
        this.y -= 7;
      }

      // Extra column
      if (q.extra && q.extra.trim()) {
        const extraStyle: TextStyle = {
          font: this.regular,
          size: 8.8,
          leading: 12.2,
          color: C.body,
          x: MARGIN + 10,
          maxWidth: CONTENT_W - 20,
        };
        this.ensureSpace(Math.min(90, 14 + this.measureHeight(q.extra, extraStyle)));
        const label = "ADDITIONAL NOTES";
        this.y -= 6;
        this.paragraph(label, { ...extraStyle, font: this.bold, size: 7.4, leading: 10, color: C.muted }, {
          background: C.soft,
          bar: C.faint,
          padTop: 7,
          padBottom: 0,
          padX: 10,
        });
        this.y += 8;
        this.paragraph(q.extra, extraStyle, { background: C.soft, bar: C.faint, padTop: 0, padBottom: 8, padX: 10 });
        this.y -= 6;
      }

      this.y -= 6;
    }
  }

  drawFooters() {
    const total = this.pages.length;
    const left = pdfSafeText(`PDF Tools · Markscheme Extractor · ${docCode(this.doc)}`);
    for (let i = 0; i < total; i++) {
      const page = this.pages[i];
      const fy = 30;
      page.drawLine({
        start: { x: MARGIN, y: fy + 10 },
        end: { x: PAGE_W - MARGIN, y: fy + 10 },
        thickness: 0.6,
        color: col(C.border),
      });
      page.drawText(left, { x: MARGIN, y: fy, size: 7.6, font: this.regular, color: col(C.faint) });
      const right = `Page ${i + 1} of ${total}`;
      const rw = this.regular.widthOfTextAtSize(right, 7.6);
      page.drawText(right, { x: PAGE_W - MARGIN - rw, y: fy, size: 7.6, font: this.regular, color: col(C.faint) });
    }
  }
}

/** Word-wrap sanitised text into lines that fit `maxWidth`. */
function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const out: string[] = [];
  const rawLines = text.split("\n");
  for (const rawLine of rawLines) {
    const line = rawLine.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const words = line.split(" ");
    let current = "";
    const pushCurrent = () => {
      if (current) out.push(current);
      current = "";
    };
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      pushCurrent();
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        current = word;
        continue;
      }
      // Very long token (URL, formula): hard-break it.
      let chunk = "";
      for (const ch of word) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
          out.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
    pushCurrent();
  }
  return out.length > 0 ? out : [""];
}

/* -------------------------------------------------------------------------- */
/* Public API                                                                 */
/* -------------------------------------------------------------------------- */

/**
 * Render one extracted mark scheme document to a PDF.
 *
 * @param doc        Extracted document (metadata, kind, warnings…)
 * @param questions  Questions to include (already filtered by the caller)
 * @param opts       Export options (marks / page refs / guidance)
 */
export async function buildMarkSchemePdf(
  doc: MsDocument,
  questions: MsQuestion[],
  opts: MsPdfExportOptions
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const writer = new PdfWriter(pdf, regular, bold, italic, doc);
  writer.drawTitleBlock(questions, opts);
  if (doc.kind === "mcq" && opts.mcqGrid !== false) {
    writer.drawMcqKey(questions, opts);
  }
  writer.drawQuestions(questions, opts);
  if (writer.pages.length === 1 && writer.y > PAGE_H - MARGIN - 40) {
    // Nothing beyond the title (e.g. zero questions passed in) — add a note.
    writer.paragraph("No questions matched the current selection.", {
      font: italic,
      size: 10,
      leading: 14,
      color: C.muted,
      x: MARGIN,
      maxWidth: CONTENT_W,
    });
  }
  writer.drawFooters();

  const m = doc.metadata;
  pdf.setTitle(pdfSafeText(doc.title || `${docCode(doc)} mark scheme`));
  pdf.setSubject(pdfSafeText([docCode(doc), m.session, m.paperTitle].filter(Boolean).join(" · ")));
  pdf.setAuthor("PDF Tools — Markscheme Extractor");
  pdf.setCreator("PDF Tools — Markscheme Extractor");
  pdf.setProducer("PDF Tools — Markscheme Extractor (pdf-lib)");
  pdf.setCreationDate(new Date());
  pdf.setModificationDate(new Date());

  return pdf.save();
}

/** Suggested download filename for the document PDF. */
export function markSchemePdfFileName(doc: MsDocument): string {
  return `${docFileStem(doc)}_guidelines.pdf`;
}
