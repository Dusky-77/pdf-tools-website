#!/usr/bin/env python3
"""
Cambridge Mark Scheme guideline extractor.

Extracts question-by-question marking guidelines from Cambridge (CAIE) mark
scheme PDFs. Supports:

  * Bordered "Question | Answer | Marks | Guidance/Notes" tables
    (sciences, ICT, business, modern 2020+ layout, ...)
  * Older / borderless layouts where question numbers sit in a left margin
    column and answers flow in a text column
  * Multiple-choice answer keys (single column, table, and legacy
    two-column "Question Number | Key" grid)
  * Bundle PDFs that contain many mark schemes back-to-back (yearlies)

Usage:
    python ms_extractor.py <file.pdf> [--pretty]

Output is a single JSON object on stdout. All diagnostics go to stderr.
"""

from __future__ import annotations

import json
import math
import os
import re
import sys
from collections import Counter
from typing import Any

try:
    import pymupdf  # type: ignore
except Exception:  # pragma: no cover - older PyMuPDF
    import fitz as pymupdf  # type: ignore

# PyMuPDF >= 1.28 prints a layout-package recommendation to stdout on the
# first find_tables() call, which would corrupt the JSON channel.
try:  # pragma: no cover - version dependent
    pymupdf.no_recommend_layout()  # type: ignore[attr-defined]
except Exception:
    pass

EXTRACTOR_VERSION = "1.0.0"

# ---------------------------------------------------------------------------
# Small helpers
# ---------------------------------------------------------------------------

SESSION_RE = re.compile(
    r"\b(May\s*/\s*June|October\s*/\s*November|Oct\s*/\s*Nov|"
    r"February\s*/\s*March|Feb\s*/\s*Mar|March|June|November)\s+"
    r"(19\d{2}|20\d{2})\b",
    re.I,
)

SESSION_NORMALISE = {
    "may/june": "May/June",
    "october/november": "October/November",
    "oct/nov": "October/November",
    "february/march": "February/March",
    "feb/mar": "February/March",
    "march": "February/March",
    "june": "May/June",
    "november": "October/November",
}

# Headers / footers that repeat on every page of a mark scheme.
NOISE_LINE_RES = [
    re.compile(r"^Page\s+\d+(\s+of\s+\d+)?$", re.I),
    re.compile(r"^Page\s+\d+.*Mark Scheme", re.I),
    re.compile(r"^©", re.I),
    re.compile(r"^PUBLISHED$", re.I),
    re.compile(r"^\d{4}\s*/\s*\d{1,2}$"),
    re.compile(r"^Cambridge\s+(IGCSE|O Level|International|A Level).{0,30}Mark Scheme$", re.I),
    re.compile(r"^Mark Scheme:\s*Teachers.?\s*version$", re.I),
    re.compile(r"^(May/June|Oct\/Nov|February\/March|March)\s+\d{4}$", re.I),
    re.compile(r"^Syllabus$", re.I),
    re.compile(r"^Paper$", re.I),
    re.compile(r"^This document consists of\b", re.I),
    re.compile(r"^\[?\s*Turn over\s*\]?$", re.I),
    re.compile(r"^\d{4}$"),
    re.compile(r"^(IGCSE|GCE O LEVEL|GCE|Cambridge IGCSE)\s*[–-]\s*(May/June|Oct/Nov|October/November|February/March)\s+\d{4}(\s+\d{4}\s+\d{1,2})?$", re.I),
    re.compile(r"^Cambridge (IGCSE|O Level|International|A and AS Level)", re.I),
]

STRONG_CAMBRIDGE_RES = [
    re.compile(r"UNIVERSITY\s+OF\s+CAMBRIDGE\s+INTERNATIONAL\s+EXAMINATIONS", re.I),
    re.compile(r"(?:CAMBRIDGE|UNIVERSITY\s+OF\s+CAMBRIDGE)\s+INTERNATIONAL\s+EXAMINATIONS", re.I),
    re.compile(r"©\s*UCLES\b", re.I),
    re.compile(r"Cambridge\s+(IGCSE|O Level|Ordinary Level|International|A and AS Level|International Examinations)\s*[–—-]?\s*Mark Scheme", re.I),
    re.compile(r"Cambridge\s+University\s+Press\s*&\s*Assessment", re.I),
    re.compile(r"MARK\s+SCHEME\s+for\s+the\b.{0,80}(?:question\s+paper|series)", re.I),
    re.compile(r"^\s*MARK\s+SCHEME\s*$", re.M),
    re.compile(r"MARK\s+SCHEME\s+Maximum\s+Mark\s*:", re.I),
]

OTHER_BOARD_RE = re.compile(
    r"\b(Edexcel|Pearson\s+Education|AQA|OCR\b|WJEC|CCEA|International\s+Baccalaureate|\bIBO\b|College\s+Board|\bSAT\b)",
    re.I,
)

OFFICIAL_FILENAME_RE = re.compile(r"^\d{4}_[smw]\d{2}_ms(_\d+)?\.pdf$", re.I)

LEVEL_RULES = [
    (re.compile(r"GCE\s+Ordinary\s+Level|\bO\s*Level\b", re.I), "Cambridge O Level"),
    (re.compile(r"International\s+General\s+Certificate|Cambridge\s+IGCSE|\bIGCSE\b", re.I), "Cambridge IGCSE"),
    (re.compile(r"GCE\s+Advanced|Cambridge\s+International\s+A\s+and\s+AS|Advanced\s+Subsidiary|\bAS\s*&\s*A\s*Level|\bA\s*Level\b", re.I), "Cambridge International A/AS Level"),
]

# Question label like 1, 1(a), 1(a)(i), A1(a), 1 a i, 2(b)(iii), 1(a)(i)(A)
Q_LABEL_CORE = (
    r"(?:[A-Z]{1,2}\s*)?\d{1,2}"
    r"(?:\s*\(\s*[a-z]\s*\)|\s*[a-z](?![a-z]))?"
    r"(?:\s*\(\s*(?:[ivxlcdm]+|[a-z])\s*\))*"
    r"(?:\s*\(\s*[A-Z]\s*\))?"
)
Q_LABEL_RE = re.compile(r"^" + Q_LABEL_CORE + r"$", re.I)

SECTION_RE = re.compile(r"^(Section|SECTION|Part|PART)\s+[A-Z0-9]+\b.*$")
GUIDANCE_KEYWORD_RE = re.compile(
    r"^(NOTE|N\.?B\.?|ALLOW|REJECT|IGNORE|ACCEPT|DO\s+NOT|DON[’']T|MAX(IMUM)?\b|M\d+\s*:|"
    r"Special|GENERAL|Alternative|ORA\b|CON\b|ECF\b|Follow\s+through|Award\b|"
    r"Guidance\b|Additional\s+guidance|Mark\s+as|Examiner)",
    re.I,
)
GUIDANCE_TAG_RE = re.compile(r"\b(ALLOW|REJECT|IGNORE|NOTE|ACCEPT|MAX|ORA|ECF|CON|OF|DO NOT ACCEPT)\b")


def norm_space(s: str) -> str:
    return re.sub(r"[ \t\u00a0]+", " ", s.replace("\r", "")).strip()


def clean_cell_text(raw: str | None) -> str:
    """Normalise a table cell while keeping intentional line breaks."""
    if not raw:
        return ""
    text = raw.replace("\r", "")
    lines = [re.sub(r"[ \t\u00a0]+", " ", ln).strip() for ln in text.split("\n")]
    # join soft hyphenated wraps: "differ-\nent" -> "different"
    out: list[str] = []
    for ln in lines:
        if out and re.search(r"[A-Za-z]-$", out[-1]) and re.match(r"^[a-z]", ln):
            out[-1] = out[-1][:-1] + ln
        elif ln:
            out.append(ln)
    return "\n".join(out).strip()


def one_line(s: str) -> str:
    return norm_space(re.sub(r"\s*\n\s*", " ", s or ""))


def normalise_label(raw: str) -> str | None:
    """Return a canonical label (e.g. '1(a)(i)') or None if not a question label."""
    if not raw:
        return None
    compact = re.sub(r"\s+", " ", raw.strip())
    compact = compact.replace("–", "-").replace("—", "-")
    if not Q_LABEL_RE.match(compact):
        return None
    compact = re.sub(r"\s+", "", compact)
    # uppercase the leading syllabus-style letter (a1 -> A1)
    m = re.match(r"^([A-Za-z]{1,2})(\d.*)$", compact)
    if m and len(m.group(1)) == 1:
        compact = m.group(1).upper() + m.group(2)
    # lower-case part letters and roman numerals inside parentheses
    def _lower(mo: re.Match[str]) -> str:
        return "(" + mo.group(1).lower() + ")"

    compact = re.sub(r"\(([A-Za-z]{1,4})\)", _lower, compact)
    # remove duplicate slash artefacts
    return compact


def label_parts(label: str) -> dict[str, Any]:
    """Decompose 'A1(a)(ii)' -> {'group': 'A1', 'parts': ['a','ii']}."""
    m = re.match(r"^([A-Z]?\d{1,2})(.*)$", label)
    if not m:
        return {"group": label, "parts": []}
    return {"group": m.group(1), "parts": re.findall(r"\(([^()]+)\)", m.group(2))}


def natural_key(label: str) -> tuple:
    m = re.match(r"^([A-Z]?)(\d+)(.*)$", label)
    if not m:
        return (label,)
    rest = re.findall(r"\(([^()]+)\)", m.group(3))
    return (m.group(1), int(m.group(2)), rest)


def session_normalise(raw: str | None) -> tuple[str | None, int | None]:
    if not raw:
        return None, None
    m = SESSION_RE.search(raw)
    if not m:
        return None, None
    key = re.sub(r"\s+", "", m.group(1)).lower()
    return SESSION_NORMALISE.get(key, m.group(1)), int(m.group(2))


# ---------------------------------------------------------------------------
# Metadata
# ---------------------------------------------------------------------------


def parse_metadata(cover_text: str, running_text: str, filename: str) -> dict[str, Any]:
    text = cover_text or running_text or ""
    flat = one_line(text)

    # code / component
    code = component = syllabus = None
    m = re.search(r"\b(\d{4})\s*/\s*(\d{1,2})\b", flat)
    if m:
        syllabus, component = m.group(1), m.group(2)
    else:
        # legacy headers split syllabus and paper onto separate lines
        m2 = re.search(r"Syllabus\s+Paper\s*\n?\s*(\d{4})\s+(\d{1,2})\b", running_text or "")
        if m2:
            syllabus, component = m2.group(1), m2.group(2)
        else:
            m3 = re.search(r"\b(\d{4})\s+(\d{1,2})\b", flat)
            if m3:
                syllabus, component = m3.group(1), m3.group(2)
    if not syllabus:
        fm = re.match(r"^(\d{4})_", filename)
        if fm:
            syllabus = fm.group(1)

    # session / year
    session, year = session_normalise(flat)
    if not session:
        session, year = session_normalise(running_text or "")

    # max mark
    max_mark = None
    mm = re.search(r"Maximum\s+(?:raw\s+)?Mark\s*:?\s*(\d{1,3})", flat, re.I)
    if mm:
        max_mark = int(mm.group(1))

    # paper title / number
    paper_number = None
    paper_title = None
    pm = re.search(r"\bPaper\s+(\d{1,2})\b\s*([^\n]*)", text, re.I)
    if pm:
        paper_number = pm.group(1)
        rest = norm_space(pm.group(2))
        rest = re.split(r",\s*maximum\s+raw\s+mark|Maximum\s+Mark", rest, flags=re.I)[0]
        rest = norm_space(rest).strip(" ,.-–—")
        if rest and len(rest) < 90:
            paper_title = rest
    if not paper_number and component:
        paper_number = component[0]

    # syllabus title
    title = None
    tm = re.search(r"^\s*(\d{4})\s+([A-Z][A-Z0-9 &/,'()\-]{2,})\s*$", text, re.M)
    if tm and tm.group(1) == (syllabus or tm.group(1)):
        title = norm_space(tm.group(2))
    if not title:
        lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
        code_idx = None
        for i, ln in enumerate(lines):
            if re.search(r"\b\d{4}\s*/\s*\d{1,2}\b", ln):
                code_idx = i
                break
        if code_idx is not None:
            for j in range(code_idx - 1, max(-1, code_idx - 5), -1):
                cand = lines[j].strip().replace("™", "").strip()
                if not cand or len(cand) < 3 or len(cand) > 90:
                    continue
                if re.match(r"^(Cambridge|Paper|MARK|Maximum|May|Oct|Feb|Published|This document)", cand, re.I):
                    continue
                letters = [c for c in cand if c.isalpha()]
                if letters and sum(1 for c in letters if c.isupper()) / len(letters) >= 0.8:
                    title = norm_space(cand)
                    break
    if title:
        title = title.title() if title.isupper() else title
        title = title.replace(" And ", " and ").replace(" Of ", " of ").replace(" For ", " for ")
        title = re.sub(r"\bIct\b", "ICT", title)

    # level — only inspect short header lines so the long cover disclaimer
    # ("...most Cambridge IGCSE, ... A and AS Level ..., and some Cambridge
    # O Level components") can never decide the level.
    level = detect_level(cover_text, running_text)

    # published flag
    published = bool(re.search(r"\bPUBLISHED\b", text) or re.search(r"PUBLISHED", running_text or ""))

    meta = {
        "board": "Cambridge",
        "syllabusCode": syllabus,
        "syllabusTitle": title,
        "component": component,
        "paperNumber": paper_number,
        "paperTitle": paper_title,
        "code": f"{syllabus}/{component}" if syllabus and component else (syllabus or None),
        "session": f"{session} {year}" if session and year else None,
        "series": session,
        "year": year,
        "level": level,
        "maxMark": max_mark,
        "published": published,
    }
    return meta


def detect_level(cover_text: str, running_text: str) -> str:
    """Infer qualification level from short header/cover lines only."""
    lines: list[str] = []
    for block in (cover_text or "", running_text or ""):
        for ln in block.splitlines():
            s = norm_space(ln).replace("™", "").strip()
            if s and len(s) <= 70:
                lines.append(s)

    def has(patterns: list[str]) -> bool:
        return any(re.search(p, s, re.I) for s in lines for p in patterns)

    # Explicit headers win. Check O Level / A Level before the generic IGCSE
    # pattern, which is safe because disclaimer prose is filtered out by length.
    if has(
        [
            r"^GCE\s+O\s*Level\b",
            r"^Cambridge\s+(GCE\s+)?O\s*Level\b",
            r"^Cambridge\s+O\s*Level\s*[–—-]\s*Mark\s*Scheme",
            r"^GCE\s+Ordinary\s+Level\b",
        ]
    ):
        return "Cambridge O Level"
    if has(
        [
            r"^GCE\s+Advanced\b",
            r"^Cambridge\s+International\s+A\s+and\s+AS\s+Level\b",
            r"^Cambridge\s+International\s+A\s*Level\b",
            r"^Cambridge\s+International\s+A\s*/\s*AS\s+Level\b",
            r"^A\s+and\s+AS\s+Level\b",
            r"^Cambridge\s+International\s+A\s+and\s+AS\s+Level\s*[–—-]\s*Mark\s*Scheme",
        ]
    ):
        return "Cambridge International A/AS Level"
    if has(
        [
            r"^Cambridge\s+IGCSE\b",
            r"^IGCSE\b",
            r"^Cambridge\s+IGCSE\s*[–—-]\s*Mark\s*Scheme",
        ]
    ):
        return "Cambridge IGCSE"
    # fall back to the original rules on the raw (short) lines
    joined = "\n".join(lines)
    for rx, name in LEVEL_RULES:
        if rx.search(joined):
            return name
    return ""


def doc_display_title(meta: dict[str, Any], fallback: str) -> str:
    bits = []
    if meta.get("syllabusCode"):
        bits.append(meta["syllabusCode"])
    if meta.get("syllabusTitle"):
        bits.append(meta["syllabusTitle"])
    head = " · ".join(bits) if bits else fallback
    tail = []
    if meta.get("component"):
        tail.append(f"Paper {meta['component']}")
    if meta.get("session"):
        tail.append(meta["session"])
    return f"{head} — {' · '.join(tail)}" if tail else head


# ---------------------------------------------------------------------------
# Page text caches
# ---------------------------------------------------------------------------


class PdfContext:
    def __init__(self, doc: "pymupdf.Document"):
        self.doc = doc
        self.page_count = doc.page_count
        self._text: dict[int, str] = {}
        self._plain: dict[int, str] = {}
        self._lines: dict[int, list[dict[str, Any]]] = {}
        self._rows: dict[int, list[dict[str, Any]]] = {}

    def text(self, i: int) -> str:
        if i not in self._text:
            try:
                self._text[i] = self.doc[i].get_text() or ""
            except Exception:
                self._text[i] = ""
        return self._text[i]

    def plain(self, i: int) -> str:
        if i not in self._plain:
            self._plain[i] = one_line(self.text(i))
        return self._plain[i]

    def lines(self, i: int) -> list[dict[str, Any]]:
        if i in self._lines:
            return self._lines[i]
        page = self.doc[i]
        out: list[dict[str, Any]] = []
        try:
            data = page.get_text("dict")
        except Exception:
            data = {"blocks": []}
        for block in data.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                spans = line.get("spans", [])
                txt = "".join(sp.get("text", "") for sp in spans)
                txt = norm_space(txt)
                if not txt:
                    continue
                x0, y0, x1, y1 = line.get("bbox", (0, 0, 0, 0))
                out.append({"text": txt, "x0": float(x0), "y0": float(y0), "x1": float(x1), "y1": float(y1)})
        self._lines[i] = out
        return out

    def rows(self, i: int) -> list[dict[str, Any]]:
        """Merge text lines that share a baseline into visual rows.

        Works for flowing mark schemes where the question number, sub-part
        labels, answer text and marks are separate text blocks on one line.
        """
        if i in self._rows:
            return self._rows[i]
        page = self.doc[i]
        width = page.rect.width if page.rect else 595.0
        height = page.rect.height if page.rect else 842.0
        lines = self.lines(i)
        # drop obvious page head/foot zones
        kept = []
        for ln in lines:
            if ln["y1"] < height * 0.055 and not re.match(r"^(Section|Part|\d)", ln["text"]):
                continue
            if ln["y0"] > height * 0.955:
                continue
            kept.append(ln)
        kept.sort(key=lambda r: (r["y0"], r["x0"]))
        groups: list[list[dict[str, Any]]] = []
        for ln in kept:
            placed = False
            if groups:
                g = groups[-1]
                gy = sum(x["y0"] for x in g) / len(g)
                gh = max(x["y1"] for x in g) - min(x["y0"] for x in g)
                tol = max(2.6, min(6.0, sum(max(1.0, x["y1"] - x["y0"]) for x in g) / len(g) * 0.45))
                if abs(ln["y0"] - gy) <= tol:
                    g.append(ln)
                    placed = True
            if not placed:
                groups.append([ln])
        rows: list[dict[str, Any]] = []
        for g in groups:
            g.sort(key=lambda x: x["x0"])
            merged = norm_space(" ".join(x["text"] for x in g))
            rows.append(
                {
                    "text": merged,
                    "x0": min(x["x0"] for x in g),
                    "x1": max(x["x1"] for x in g),
                    "y0": min(x["y0"] for x in g),
                    "y1": max(x["y1"] for x in g),
                    "parts": g,
                }
            )
        # Overlapping rows from separate columns: keep as is, sorted by y.
        self._rows[i] = rows
        return rows


# ---------------------------------------------------------------------------
# Cambridge detection / cover splitting
# ---------------------------------------------------------------------------


def has_cambridge_marker(text: str) -> bool:
    return any(rx.search(text) for rx in STRONG_CAMBRIDGE_RES)


def looks_like_question_paper(text: str) -> bool:
    """True when the PDF is a question paper rather than a mark scheme.

    Question papers contain the same numbered questions and [n] marks as
    legacy flowing-text mark schemes, so the text parser would otherwise
    "extract" the question stems as answers. Question papers are identified by
    their exam instructions / dotted answer lines, and the absence of any mark
    scheme signal ("Mark Scheme", guidance vocabulary or an Answer/Marks table).
    """
    ms_hits = len(re.findall(r"mark\s*scheme|examiner\s+report", text, re.I))
    marks_table = len(re.findall(r"Question\s+Answer\s+Marks", text))
    guidance_hits = len(re.findall(r"\b(?:ALLOW|REJECT|IGNORE)\b", text)) + len(
        re.findall(r"\bGuidance\b", text, re.I)
    )
    if ms_hits > 0 or marks_table > 0 or guidance_hits >= 2:
        return False
    qp_markers = len(
        re.findall(
            r"READ THESE INSTRUCTIONS FIRST|For Examiner'?s? Use|Do not write (?:on|outside)|Permission to reproduce|Answer all (?:the )?questions|Turn over",
            text,
            re.I,
        )
    )
    dotted_lines = len(re.findall(r"(?:\.\s*){12,}", text))
    return qp_markers >= 3 or dotted_lines >= 3


def is_cover_page(text: str) -> bool:
    if not text:
        return False
    flat = one_line(text)
    if not re.search(r"MARK\s+SCHEME", flat, re.I):
        return False
    if not has_cambridge_marker(text):
        return False
    # modern cover ("Maximum Mark: NN")
    if re.search(r"Maximum\s+(?:Raw\s+)?Mark\s*:\s*\d{1,3}", flat, re.I) and re.search(r"\b\d{4}\s*/\s*\d{1,2}\b", flat):
        return True
    # legacy cover ("MARK SCHEME for the ... question paper" / "MARK SCHEME for the ... series")
    if re.search(r"MARK\s+SCHEME\s+for\s+the\b.{0,80}(?:question\s+paper|series)", flat, re.I) and re.search(
        r"maximum\s+raw\s+mark|maximum\s+mark", flat, re.I
    ):
        return True
    return False


def find_cover_pages(ctx: PdfContext) -> list[int]:
    covers = []
    for i in range(ctx.page_count):
        t = ctx.text(i)
        if is_cover_page(t):
            # avoid duplicates caused by a cover running onto a second page
            covers.append(i)
    return covers


# ---------------------------------------------------------------------------
# Table extraction (bordered tables via PyMuPDF)
# ---------------------------------------------------------------------------


def role_for_header(text: str) -> str | None:
    t = one_line(text).lower().strip(" .:")
    if not t:
        return None
    if re.search(r"ques|^q\.?\s*no", t):
        return "question"
    if re.search(r"answer|key\b|indicative\s+content", t):
        return "answer"
    if re.search(r"part\s*marks?", t):
        return "guidance"
    if re.search(r"marks?\b|mark\b", t):
        return "marks"
    if re.search(r"guidance|notes?|additional|comments?|examiner", t):
        return "guidance"
    if re.search(r"\bao\b|assessment\s+objective|level", t):
        return "extra"
    return None


def looks_like_table_header(text: str) -> bool:
    """Cheap pre-check so find_tables is only invoked on candidate pages."""
    low = one_line(text).lower()
    return "question" in low and ("answer" in low or "marks" in low or "guidance" in low)


def parse_bordered_tables(ctx: PdfContext, page_idx: int) -> list[dict[str, Any]]:
    page = ctx.doc[page_idx]
    rows_out: list[dict[str, Any]] = []
    try:
        found = page.find_tables(strategy="lines")
    except Exception:
        return rows_out
    tables = getattr(found, "tables", []) or []
    for tab in tables:
        try:
            raw_rows = tab.extract()
        except Exception:
            continue
        if not raw_rows:
            continue
        hdr_idx = None
        for ri in range(min(5, len(raw_rows))):
            joined = " ".join((c or "") for c in raw_rows[ri])
            flat = one_line(joined).lower()
            if "question" in flat and ("answer" in flat or "marks" in flat or "practice" in flat):
                hdr_idx = ri
                break
        synthetic_header: list[str] | None = None
        if hdr_idx is None:
            # Continuation pages sometimes repeat the grid without the header
            # row. Recognise a headerless table whose first cell is a question
            # label and infer the columns from the column count.
            first = raw_rows[0] if raw_rows else []
            first_txt = one_line(first[0] or "") if first else ""
            if (
                first
                and 3 <= len(first) <= 4
                and (
                    normalise_label(first_txt)
                    or (
                        len(first) == 4
                        and (not first_txt or re.match(r"^\(\s*[a-z]{1,4}\s*\)", first_txt, re.I))
                    )
                )
            ):
                synthetic_header = ["Question", "Answer", "Marks", "Guidance"][: len(first)]
                hdr_idx = -1
        if hdr_idx is None:
            continue
        if hdr_idx == -1:
            hdr_cells = [
                {"role": role_name.lower(), "cx": float(ci), "text": role_name}
                for ci, role_name in enumerate(synthetic_header or [])
            ]
            data_rows = list(enumerate(raw_rows))
        else:
            hdr_cells = []
            for ci, c in enumerate(raw_rows[hdr_idx]):
                txt = one_line(clean_cell_text(c))
                if not txt:
                    continue
                role = role_for_header(txt)
                if role is None:
                    continue
                try:
                    cb = tab.rows[hdr_idx].cells[ci]
                except Exception:
                    cb = None
                if not cb:
                    continue
                hdr_cells.append(
                    {
                        "role": role,
                        "cx": (cb[0] + cb[2]) / 2.0,
                        "text": txt,
                    }
                )
            data_rows = [(ri, raw_rows[ri]) for ri in range(hdr_idx + 1, len(raw_rows))]
        roles = {h["role"] for h in hdr_cells}
        if "question" not in roles or ("answer" not in roles and "marks" not in roles):
            continue
        for ri, cells in data_rows:
            etab_row = tab.rows[ri] if hdr_idx != -1 else None
            entry: dict[str, Any] = {
                "question": "",
                "answer": [],
                "marks": [],
                "guidance": [],
                "extra": [],
                "page": page_idx + 1,
            }
            has_text = False
            for ci, c in enumerate(cells):
                txt = clean_cell_text(c)
                if not txt:
                    continue
                try:
                    cb = etab_row.cells[ci] if etab_row is not None else None
                except Exception:
                    cb = None
                if hdr_idx == -1:
                    role = hdr_cells[ci]["role"]
                else:
                    if not cb:
                        continue
                    if ci < len(hdr_cells) and len(cells) == len(hdr_cells):
                        role = hdr_cells[ci]["role"]
                    else:
                        cx = (cb[0] + cb[2]) / 2.0
                        role = min(hdr_cells, key=lambda h: abs(h["cx"] - cx))["role"]
                if role == "question":
                    entry["question"] = one_line(txt)
                else:
                    entry[role].append(txt)
                has_text = True
            if has_text:
                rows_out.append(entry)
    return rows_out


def split_table_row(entry: dict[str, Any]) -> tuple[str | None, dict[str, Any]]:
    qraw = entry.get("question", "")
    q = normalise_label(qraw)
    if q is None and qraw and qraw.count(")") == qraw.count("(") + 1:
        # Table cells sometimes repeat a stray closing bracket, e.g. "1(b) )".
        q = normalise_label(re.sub(r"\)\s*$", "", qraw.strip()))
    data = {
        "answer": "\n".join(entry.get("answer", [])).strip(),
        "marks": "\n".join(entry.get("marks", [])).strip(),
        "guidance": "\n".join(entry.get("guidance", [])).strip(),
        "extra": "\n".join(entry.get("extra", [])).strip(),
        "page": entry.get("page", 1),
    }
    return q, data


_MARK_CODE_PIECE_RE = re.compile(r"(DM|MA|M|A|B|E|C|P|N)(\d{1,2})(?:FT|ft|DEP|dep|oe|OE)?")
_MARK_CODE_CHAIN_RE = re.compile(r"(?:(?:DM|MA|M|A|B|E|C|P|N)\d{1,2}(?:FT|ft|DEP|dep)?)+")
_MARK_SKIP_TOKENS = {"ft", "FT", "dep", "DEP", "oe", "OE"}


def _mark_token_value(tok: str) -> int | None:
    """Value of one whitespace-separated marks-cell token (e.g. B1, DM1, B1,B1,
    A2,1,0, M1A1, (B1)). Returns None when the token is not a mark code."""
    s = tok.strip().strip("[](){}.,;:").lstrip("√✓").rstrip(".,;:√✓")
    if not s:
        return None
    total = 0
    saw = False
    pieces = [p for p in re.split(r"[+,]", s) if p]
    for idx, piece in enumerate(pieces):
        p2 = piece.strip("[](){}.,;:")
        m = _MARK_CODE_PIECE_RE.fullmatch(p2)
        if m:
            total += int(m.group(2))
            saw = True
            continue
        if _MARK_CODE_CHAIN_RE.fullmatch(p2):
            for mm in re.finditer(r"(?:DM|MA|M|A|B|E|C|P|N)(\d{1,2})", p2):
                total += int(mm.group(1))
            saw = True
            continue
        if idx > 0 and re.fullmatch(r"\d{1,2}", p2):
            # partial credit tail such as A2,1,0 or B3,2,1,0
            break
        return total if saw else None
    return total if saw else None


def marks_from_cell_text(text: str) -> int | None:
    """Sum the mark allocation printed in a marks cell.

    Modern CAIE maths mark schemes print one or more mark codes per cell
    (M1, A1, DM1, B1,B1, A2,1,0, B1FT ...), sometimes followed on the same
    line by guidance prose ("B1 for each"). Older tables print a plain number.
    """
    if not text:
        return None
    tokens = [t for t in re.split(r"[\s;]+", text.strip()) if t]

    def plain_number(tok: str) -> int | None:
        s = tok.strip("[]().,:;")
        return int(s) if re.fullmatch(r"\d{1,2}", s) else None

    nums = [plain_number(t) for t in tokens]
    if tokens and nums[0] is not None:
        if all(v is not None for v in nums):
            return sum(v for v in nums if v is not None)
        return nums[0]
    total = 0
    saw = False
    for tok in tokens:
        v = _mark_token_value(tok)
        if v is None:
            if tok.strip("[]().,:;") in _MARK_SKIP_TOKENS:
                continue
            break
        total += v
        saw = True
    if saw:
        return total
    bracket = [int(x) for x in re.findall(r"\[\s*(\d{1,2})\s*(?:marks?)?\s*\]", text, re.I)]
    if bracket:
        return sum(bracket)
    return None


def parse_leading_mark_codes(text: str) -> tuple[int, str]:
    """Split a right-hand maths column into (mark total, remaining guidance).

    Used by the column-aware text parser for pre-2016 4037/0606 mark schemes,
    where the marks and guidance share a right-hand column.
    """
    tokens = [t for t in re.split(r"[\s]+", (text or "").strip()) if t]
    total = 0
    saw = False
    consumed = 0
    for tok in tokens:
        core = tok.strip("[](){}.,;:").lstrip("√✓")
        if not core:
            consumed += 1
            continue
        if core in _MARK_SKIP_TOKENS:
            consumed += 1
            continue
        v = _mark_token_value(tok)
        if v is None:
            break
        total += v
        saw = True
        consumed += 1
    guidance = " ".join(tokens[consumed:]).strip()
    return (total if saw else -1), guidance


_INLINE_GUIDANCE_NEXT = {"for", "if", "award", "allow", "condone", "ignore", "reject", "depends", "dep"}


def inline_mark_codes(text: str) -> int:
    """Sum mark codes written inline in an answer line.

    Pre-2016 maths mark schemes often print the code at the end of the answer
    text (\"3.2 B1\", \"2 (i) 3.2 B1\", \"= 2 sec θ B1\"). Codes followed by
    guidance words (\"B1 for ...\") or enclosed in [square brackets] as
    alternative-method notes are ignored.
    """
    if not text or not re.search(r"\b(?:DM|MA|M|A|B|E|P|N)\d{1,2}", text):
        return 0
    cleaned = re.sub(r"\[[^\[\]]*\]", " ", text)
    if "[" in cleaned:
        cleaned = cleaned.split("[", 1)[0]
    tokens = cleaned.split()
    total = 0
    for i, tok in enumerate(tokens):
        core = tok.strip(".,;:()[]{}").lstrip("√✓").rstrip(".,;:√✓")
        if not core:
            continue
        v = _mark_token_value(core)
        if v is None:
            continue
        nxt = tokens[i + 1].lower().strip(".,;:()[]") if i + 1 < len(tokens) else ""
        if nxt in _INLINE_GUIDANCE_NEXT:
            continue
        total += v
    return total


def make_question(label: str, data: dict[str, Any], section: str | None) -> dict[str, Any]:
    parts = label_parts(label)
    answer = (data.get("answer") or "").strip()
    guidance = (data.get("guidance") or "").strip()
    extra = (data.get("extra") or "").strip()
    marks_text = one_line(data.get("marks") or "")
    marks = marks_from_cell_text(marks_text)
    page_start = int(data.get("pageStart") or data.get("page") or 1)
    page_end = int(data.get("pageEnd") or data.get("page") or page_start)
    tags = sorted(set(m.group(0).upper() for m in GUIDANCE_TAG_RE.finditer(guidance)))
    answer_single = bool(re.fullmatch(r"[A-Ha-h]", answer.strip()))
    # CAIE sometimes prints "Question discounted" instead of a key letter when
    # a question was removed from scoring; keep it as an MCQ row with a dash.
    answer_discounted = bool(re.match(r"^(question\s+)?discounted\b", answer.strip(), re.I))
    is_mcq = (answer_single or answer_discounted) and marks in (None, 1) and len(parts["parts"]) == 0 and bool(re.fullmatch(r"\d{1,2}", label))
    return {
        "id": "",
        "label": label,
        "group": parts["group"],
        "parts": parts["parts"],
        "answer": answer,
        "marks": marks,
        "marksText": (marks_text[:140] or None),
        "marksEstimated": False,
        "guidance": guidance,
        "extra": extra or None,
        "guidanceTags": tags,
        "hasGuidance": bool(guidance),
        "pages": list(range(min(page_start, page_end), max(page_start, page_end) + 1)),
        "pageStart": min(page_start, page_end),
        "pageEnd": max(page_start, page_end),
        "section": section,
        "isMcq": is_mcq,
        "mcqAnswer": (answer.strip().upper() if answer_single else "—") if is_mcq else None,
        "rawLines": None,
    }


def parse_document_tables(ctx: PdfContext, start: int, end: int, cover_pages: set[int]) -> tuple[list[dict[str, Any]], bool]:
    questions: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    section: str | None = None
    used_tables = False

    def close_current():
        nonlocal current
        if current is not None:
            q = make_question(current["label"], current["data"], current["section"])
            if q["answer"] or q["guidance"] or q["marks"] is not None:
                questions.append(q)
            current = None

    def append_field(key: str, text: str):
        if not text:
            return
        if current is None:
            return
        old = current["data"].get(key) or ""
        current["data"][key] = (old + "\n" + text).strip() if old else text
        if key == "answer":
            current["data"]["pageEnd"] = max(current["data"].get("pageEnd", 1), current["data"].get("page", 1))

    for pi in range(start, end):
        if pi in cover_pages:
            continue
        if not looks_like_table_header(ctx.text(pi)):
            # A continuation page can carry a headerless table fragment (grid
            # without repeated column titles); parse_bordered_tables handles
            # that, and plain text pages simply yield no tables.
            pass
        rows = parse_bordered_tables(ctx, pi)
        if not rows:
            continue
        for entry in rows:
            qlabel, data = split_table_row(entry)
            if qlabel:
                used_tables = True
                if current is not None and qlabel == current["label"]:
                    # Same question repeated on a continuation page (merged cell
                    # split across pages): keep accumulating its content, but
                    # do not count the repeated marks cell twice.
                    for key in ("answer", "marks", "guidance", "extra"):
                        if not data.get(key):
                            continue
                        if key == "marks" and current["data"].get("marks"):
                            new_m = one_line(data[key])
                            old_m = one_line(current["data"].get("marks"))
                            if new_m != old_m:
                                current["data"]["marks"] = (old_m + "\n" + new_m).strip()
                            continue
                        append_field(key, data[key])
                    current["data"]["pageEnd"] = max(current["data"].get("pageEnd", 1), entry["page"])
                    continue
                close_current()
                current = {
                    "label": qlabel,
                    "section": section,
                    "data": {
                        "answer": data["answer"],
                        "marks": data["marks"],
                        "guidance": data["guidance"],
                        "extra": data["extra"],
                        "page": entry["page"],
                        "pageStart": entry["page"],
                        "pageEnd": entry["page"],
                    },
                }
                continue
            qtext = one_line(entry.get("question", ""))
            # section / heading row
            if qtext and not normalise_label(qtext):
                joined = one_line(" ".join(entry.get(key, [""])[0] if entry.get(key) else "" for key in ("answer", "guidance")))
                if SECTION_RE.match(qtext) or SECTION_RE.match(joined):
                    section = (qtext or joined).strip()
                    continue
                if re.match(r"^(Total|Grand\s+Total|Paper\s+Total)\b", qtext, re.I):
                    continue
            if current is None:
                continue
            # continuation of previous question (row split across pages or merged rows)
            for key in ("answer", "marks", "guidance", "extra"):
                if data.get(key):
                    append_field(key, data[key])
                    if key in ("answer", "guidance"):
                        current["data"]["pageEnd"] = max(current["data"].get("pageEnd", 1), entry["page"])
                        current["data"]["page"] = min(current["data"].get("page", entry["page"]), entry["page"])
    close_current()
    return questions, used_tables


# ---------------------------------------------------------------------------
# Text-layout extraction (older / borderless mark schemes)
# ---------------------------------------------------------------------------


def is_noise_line(text: str, y0: float, y1: float, height: float) -> bool:
    if not text:
        return True
    for rx in NOISE_LINE_RES:
        if rx.match(text):
            return True
    if y1 < height * 0.065 and len(text) < 90 and not SECTION_RE.match(text):
        return True
    if y0 > height * 0.955:
        return True
    return False


def row_is_right_mark(row: dict[str, Any], width: float) -> tuple[str | None, list[dict[str, Any]]]:
    """Detect right-aligned standalone mark tokens; return (marks, remaining parts)."""
    marks: list[str] = []
    parts = row["parts"]
    rest = []
    for part in parts:
        txt = part["text"].strip()
        if part["x0"] >= width * 0.76 and re.fullmatch(r"\[?\d{1,2}(?:\s*[,@]\s*\d{1,2})*\]?", txt):
            marks.append(txt)
        else:
            rest.append(part)
    return " ".join(marks) if marks else None, rest


SUBPART_TOKEN_RE = re.compile(r"^(?:\(\s*([a-z]|[ivxlcdm]+)\s*\)\s*)+", re.I)
ROMAN_RE = re.compile(r"^[ivxlcdm]+$", re.I)


def consume_subparts(text: str) -> tuple[list[str], str]:
    tokens: list[str] = []
    rest = text.lstrip()
    while True:
        m = re.match(r"^\(\s*([a-z]{1,4})\s*\)\s*", rest, re.I)
        if not m:
            break
        tok = m.group(1).lower()
        if not (len(tok) == 1 or ROMAN_RE.match(tok)):
            break
        tokens.append(tok)
        rest = rest[m.end():]
    return tokens, rest


def parse_document_text(ctx: PdfContext, start: int, end: int, cover_pages: set[int]) -> list[dict[str, Any]]:
    all_rows: list[tuple[int, dict[str, Any]]] = []
    for pi in range(start, end):
        if pi in cover_pages:
            continue
        page = ctx.doc[pi]
        for row in ctx.rows(pi):
            if is_noise_line(row["text"], row["y0"], row["y1"], page.rect.height):
                continue
            all_rows.append((pi, row))
    if not all_rows:
        return []

    # Pre-2016 4037/0606 mark schemes print the answer in a middle column and
    # the mark codes + guidance in a right-hand column with no borders. Detect
    # that layout and split each visual row into its left (question/answer) and
    # right (marks/guidance) parts so marks are not swallowed by prose.
    right_code_rows = 0
    for pi, row in all_rows:
        page = ctx.doc[pi]
        width = page.rect.width if page.rect else 595.0
        parts = row.get("parts") or []
        # Older maths schemes place the mark code at x≈357 and the guidance at
        # x≈395; Islamiyat/other schemes have no right-hand mark codes so this
        # split is only acted on when enough rows start with a mark code.
        cut = width * 0.55
        right = [p for p in parts if p["x0"] >= cut]
        left = [p for p in parts if p["x0"] < cut]
        row["_left_text"] = norm_space(" ".join(p["text"] for p in left))
        row["_right_text"] = norm_space(" ".join(p["text"] for p in right))
        row["_left_x0"] = min((p["x0"] for p in left), default=row["x0"])
        row["_right_codes"] = -1
        row["_right_guidance"] = ""
        if right:
            codes_total, guidance = parse_leading_mark_codes(row["_right_text"])
            if codes_total >= 0:
                row["_right_codes"] = codes_total
                row["_right_guidance"] = guidance
                if left:
                    right_code_rows += 1
    column_mode = right_code_rows >= 6
    if column_mode:
        prepared: list[tuple[int, dict[str, Any]]] = []
        for pi, row in all_rows:
            row = dict(row)
            if row["_right_text"]:
                row["text"] = row["_left_text"]
                row["x0"] = row["_left_x0"]
                row["x1"] = max(
                    (p["x1"] for p in (row.get("parts") or []) if p["x0"] < (ctx.doc[pi].rect.width or 595.0) * 0.55),
                    default=row["x1"],
                )
                if row["_right_codes"] < 0 and row["_left_text"]:
                    # Right column without a leading mark code: treat as guidance
                    row["_right_guidance"] = row["_right_text"]
            prepared.append((pi, row))
        all_rows = prepared

    # Locate the left-hand numbering column: the left-most cluster of rows that
    # begin with a top-level question number (not "2 marks", "2 @ 1 mark", "0.4").
    top_candidates: list[float] = []
    for pi, row in all_rows:
        m = re.match(r"^([A-Z]?\d{1,2})(?:\s|\)|\.(?!\d))\s*(.*)$", row["text"])
        if not m or row["x0"] > 130:
            continue
        after = m.group(2)
        if not after or re.match(r"^(@|marks?\b|%|x\b|×|of\b|and\b|\d)", after, re.I):
            continue
        # Level-descriptor rows look like "1 1-2 includes only ..." / "4 4 the ..."
        if re.match(r"^\d", after):
            continue
        if len(row["text"]) < 2:
            continue
        top_candidates.append(row["x0"])
    if top_candidates:
        # Pick the densest x-position cluster (real question numbers all start
        # at the same left margin in both the question and answer columns).
        clusters: list[list[float]] = []
        for x in sorted(top_candidates):
            if clusters and abs(x - clusters[-1][-1]) <= 3.0:
                clusters[-1].append(x)
            else:
                clusters.append([x])
        best = max(clusters, key=lambda c: (len(c), -sum(c) / len(c)))
        num_x = sum(best) / len(best)
    else:
        num_x = min(r["x0"] for _, r in all_rows)

    body_positions: Counter[int] = Counter()
    for pi, row in all_rows:
        if row["x0"] > (num_x + 12) and row["x0"] < 280 and re.match(r"^[A-Za-z0-9(“\"'•\-–]", row["text"]):
            body_positions[int(round(row["x0"]))] += 1
    body_x = float(body_positions.most_common(1)[0][0]) if body_positions else num_x + 45.0

    entries: list[dict[str, Any]] = []
    cur: dict[str, Any] | None = None
    state: dict[str, Any] = {"section": None, "grp": None, "part": None, "sub": None, "subsub": None}

    def compose_label() -> str | None:
        if not state["grp"]:
            return None
        s = state["grp"]
        if state["part"]:
            s += f"({state['part']})"
        if state["sub"]:
            s += f"({state['sub']})"
        if state["subsub"]:
            s += f"({state['subsub']})"
        return s

    def begin_new(label: str, page_no: int):
        nonlocal cur
        if cur is not None:
            entries.append(cur)
        cur = {
            "label": label,
            "section": state["section"],
            "lines": [],
            "raw_marks": [],
            "guidance_extra": [],
            "total_hints": [],
            "pageStart": page_no,
            "pageEnd": page_no,
        }

    def set_label(page_no: int):
        label = compose_label()
        if not label:
            return
        # A repeated marker for the same label (e.g. pagination repeat) keeps current.
        if cur is None or cur["label"] != label:
            begin_new(label, page_no)

    def add_text(text: str, page_no: int, right_marks: str | None):
        nonlocal cur
        if cur is None:
            return
        if right_marks:
            cur["raw_marks"].append(right_marks)
        text = norm_space(text)
        if text:
            cur["lines"].append(text)
            cur["pageEnd"] = max(cur["pageEnd"], page_no)
            cur["pageStart"] = min(cur["pageStart"], page_no)

    def consume_tokens(tokens: list[str]):
        """Update part/sub state for a run of (a)/(i) tokens.

        A roman numeral token always belongs to the sub-part level; any other
        single letter starts a new part and resets the sub-part.
        """
        for tok in tokens:
            t = tok.lower()
            is_roman = t in ("i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii") or (
                len(t) > 1 and bool(re.fullmatch(r"[ivx]+", t))
            )
            if is_roman:
                state["sub"] = t
                state["subsub"] = None
            else:
                state["part"] = t
                state["sub"] = None
                state["subsub"] = None

    for pi, row in all_rows:
        page_no = pi + 1
        raw_text = row["text"]
        x0 = row["x0"]
        page = ctx.doc[pi]
        width = page.rect.width if page.rect else 595.0

        if SECTION_RE.match(raw_text) and len(raw_text) < 110 and x0 < body_x + 30:
            state["section"] = raw_text.strip()
            state["grp"] = state["part"] = state["sub"] = state["subsub"] = None
            continue

        if re.match(
            r"^(General Marking Guidance|GENERIC MARKING PRINCIPLE|MARKING GUIDELINES|The features of the marking scheme|"
            r"Annotations?\b|Question\s+(Answer|Number)|Ques\.?|Answer\b)",
            raw_text,
            re.I,
        ) and len(raw_text) < 90 and x0 < 320:
            continue

        if column_mode:
            right_marks, rest_parts = None, row["parts"]
        else:
            right_marks, rest_parts = row_is_right_mark(row, width)
        if right_marks:
            text = norm_space(" ".join(p["text"] for p in rest_parts))
        else:
            text = raw_text
        col_codes = row.get("_right_codes", -1) if column_mode else -1
        col_guid = row.get("_right_guidance", "") if column_mode else ""
        if col_codes is not None and col_codes > 0:
            right_marks = f"{right_marks} {col_codes}".strip() if right_marks else str(col_codes)

        def attach_col_guidance():
            nonlocal col_guid
            if not col_guid:
                return
            if cur is not None and re.fullmatch(r"\[\s*\d{1,2}\s*\]", col_guid.strip()):
                mm = re.search(r"\d{1,2}", col_guid)
                if mm:
                    cur["total_hints"].append(int(mm.group(0)))
                col_guid = ""
                return
            if cur is not None:
                cur["guidance_extra"].append(col_guid)

        if not text:
            if cur is not None:
                if right_marks:
                    cur["raw_marks"].append(right_marks)
                attach_col_guidance()
            continue

        # top-level question number
        top_match = None
        if abs(x0 - num_x) <= 6.0:
            m = re.match(r"^([A-Z]?\d{1,2})(?:\s|\)|\.(?!\d))\s*(.*)$", text)
            if m and m.group(2) and not re.match(r"^(@|marks?|\.(?!\d)|\d)", m.group(2), re.I):
                top_match = (m.group(1), m.group(2))
        if top_match is not None:
            numtok, after = top_match
            state["grp"] = numtok.upper() if numtok[0].isalpha() else numtok
            state["part"] = state["sub"] = state["subsub"] = None
            tokens, remainder = consume_subparts(after)
            if tokens:
                consume_tokens(tokens)
            set_label(page_no)
            if remainder:
                add_text(remainder, page_no, right_marks)
            elif right_marks and cur is not None:
                cur["raw_marks"].append(right_marks)
            attach_col_guidance()
            continue

        # subpart markers at the start of a row (lower-case letters / roman)
        if re.match(r"^\(\s*[a-z]{1,4}\s*\)", text) and x0 < body_x + 28:
            tokens, remainder = consume_subparts(text)
            if tokens:
                consume_tokens(tokens)
                set_label(page_no)
                if remainder:
                    add_text(remainder, page_no, right_marks)
                elif right_marks and cur is not None:
                    cur["raw_marks"].append(right_marks)
                attach_col_guidance()
                continue

        # plain answer / guidance line
        if cur is not None:
            add_text(text, page_no, right_marks)
            attach_col_guidance()

    if cur is not None:
        entries.append(cur)

    # finalise entries: marks, guidance split, drop intro stems
    out: list[dict[str, Any]] = []
    group_has_parts: set[str] = set()
    for e in entries:
        lp = label_parts(e["label"])
        if lp["parts"]:
            group_has_parts.add(lp["group"])
    for e in entries:
        lines: list[str] = e["lines"]
        raw = "\n".join(lines)
        if not raw.strip() and not e["raw_marks"]:
            continue
        lp = label_parts(e["label"])
        group = lp["group"]

        # split guidance-looking lines out of the answer flow
        answer_lines: list[str] = []
        guidance_lines: list[str] = list(e.get("guidance_extra") or [])
        for ln in lines:
            if GUIDANCE_KEYWORD_RE.match(ln):
                guidance_lines.append(ln)
            else:
                answer_lines.append(ln)

        # pull [Total: n] out of the answer
        total_match = re.search(r"\[?\s*Total\s*:\s*(\d{1,3})\s*\]?", raw, re.I)
        answer_clean = "\n".join(answer_lines)
        answer_clean = re.sub(r"\[?\s*Total\s*:\s*\d{1,3}\s*\]?", " ", answer_clean).strip()
        answer_clean = re.sub(r"[ \t]+", " ", answer_clean)
        guidance_clean = "\n".join(guidance_lines).strip()

        # marks heuristics
        marks: int | None = None
        marks_estimated = False
        bracket_vals = [int(x) for x in re.findall(r"\[(\d{1,2})\s*(?:marks?)?\]", raw, re.I)]
        right_vals = [int(x) for x in re.findall(r"\b(\d{1,2})\b", " ".join(e["raw_marks"]))]
        at_vals = [int(a) * int(b) for a, b in re.findall(r"(\d{1,2})\s*@\s*(\d)\s*marks?", raw, re.I)]
        prose_vals = [int(x) for x in re.findall(r"\b(\d{1,2})\s*marks?\b", raw, re.I)]
        any_vals = [int(x) for x in re.findall(r"\[\s*any\s+(\d)\s*\]", raw, re.I)]
        hints = e.get("total_hints") or []
        inline_vals = sum(
            inline_mark_codes(ln) for ln in answer_lines if not GUIDANCE_KEYWORD_RE.match(ln)
        )
        if hints:
            # "[N]" printed at the far right of the last line of a question is
            # the authoritative question total in pre-2016 maths mark schemes.
            marks = hints[-1]
        elif any_vals:
            marks = any_vals[0]
        elif right_vals or inline_vals:
            marks = sum(right_vals) + inline_vals
        elif bracket_vals:
            marks = sum(bracket_vals)
        elif at_vals:
            marks = sum(at_vals)
        elif prose_vals:
            marks = max(prose_vals)
            marks_estimated = True
        if total_match and lp["parts"] == []:
            marks = int(total_match.group(1))
            marks_estimated = False

        # fall back: top-level stem rows with no marks and subparts exist are stimulus text -> drop
        if not lp["parts"] and group in group_has_parts and marks is None and not guidance_clean:
            continue

        tags = sorted(set(m.group(0).upper() for m in GUIDANCE_TAG_RE.finditer(guidance_clean or raw)))
        out.append(
            {
                "id": "",
                "label": e["label"],
                "group": group,
                "parts": lp["parts"],
                "answer": answer_clean.strip(),
                "marks": marks,
                "marksText": f"[Total: {marks}]" if (total_match and not lp["parts"] and marks is not None) else None,
                "marksEstimated": marks_estimated,
                "guidance": guidance_clean,
                "extra": None,
                "guidanceTags": tags,
                "hasGuidance": bool(guidance_clean),
                "pages": list(range(e["pageStart"], e["pageEnd"] + 1)),
                "pageStart": e["pageStart"],
                "pageEnd": e["pageEnd"],
                "section": e["section"],
                "isMcq": False,
                "mcqAnswer": None,
                "rawLines": lines,
                "declaredTotal": int(total_match.group(1)) if total_match else None,
            }
        )
    return out


def _roman_to_int(s: str) -> int:
    vals = {"i": 1, "v": 5, "x": 10, "l": 50, "c": 100, "d": 500, "m": 1000}
    s = s.lower()
    total = 0
    prev = 0
    for ch in reversed(s):
        v = vals.get(ch, 0)
        if v < prev:
            total -= v
        else:
            total += v
            prev = v
    return total


# ---------------------------------------------------------------------------
# MCQ legacy key parser
# ---------------------------------------------------------------------------


def parse_legacy_mcq(ctx: PdfContext, start: int, end: int, cover_pages: set[int]) -> list[dict[str, Any]] | None:
    """Detect and parse legacy two-column 'Question Number | Key' answer keys."""
    row_tol = 4.5  # points; same-row words may differ slightly in vertical position
    entries: list[dict[str, Any]] = []
    saw_header = False
    for pi in range(start, end):
        if pi in cover_pages:
            continue
        text = ctx.plain(pi)
        if not re.search(r"Question\s*Number\s*Key", text, re.I):
            if not saw_header:
                continue
            # following pages might continue key grid without header
        else:
            saw_header = True
        page = ctx.doc[pi]
        try:
            words = page.get_text("words")
        except Exception:
            continue
        # Group words into rows by vertical centre with a tolerance. Legacy grids
        # often print the number and its answer letter a couple of points apart
        # vertically (same visual row), so fixed y-buckets split pairs apart.
        raw: list[tuple[float, float, str]] = []
        for w in words:
            x0, y0, y1, word = w[0], w[1], w[3], w[4]
            raw.append((x0, (y0 + y1) / 2.0, word.strip()))
        raw.sort(key=lambda t: t[1])
        clusters: list[list[tuple[float, float, str]]] = []
        for item in raw:
            if clusters:
                last = clusters[-1]
                mean_y = sum(t[1] for t in last) / len(last)
                if abs(item[1] - mean_y) <= row_tol:
                    last.append(item)
                    continue
            clusters.append([item])
        for cluster in clusters:
            toks = [t for _, _, t in sorted(cluster, key=lambda p: p[0])]
            if not toks:
                continue
            # remove page furniture
            if any(re.search(r"^(Question|Number|Key|Page|©|Mark|Scheme|Syllabus|Paper|IGCSE|GCE|UCLES)$", t, re.I) for t in toks):
                continue
            # pattern: repeated (number, letter)
            if len(toks) % 2 != 0:
                continue
            ok = True
            pairs = []
            for i in range(0, len(toks), 2):
                num, ans = toks[i], toks[i + 1]
                if not re.fullmatch(r"\d{1,2}", num) or not re.fullmatch(r"[A-Ha-h]", ans):
                    ok = False
                    break
                pairs.append((int(num), ans.upper()))
            if ok and pairs:
                for num, ans in pairs:
                    entries.append(
                        {
                            "number": num,
                            "answer": ans,
                            "page": pi + 1,
                        }
                    )
    if not saw_header or len(entries) < 5:
        return None
    # de-dupe by number
    seen: dict[int, dict[str, Any]] = {}
    for e in entries:
        seen.setdefault(e["number"], e)
    if len(seen) < 5:
        return None
    return [seen[k] for k in sorted(seen)]


# ---------------------------------------------------------------------------
# Assembly
# ---------------------------------------------------------------------------


ISLAM_SYLLABUSES = {"2058", "0493"}
_ISLAM_LEVEL_JUNK_RE = re.compile(
    r"includes only a small amount|fairly accurate and slightly wider|knowledge of the subject matter in great detail|"
    r"considerable detail and with evident|level descriptor|the candidate attempts, though with limited success|"
    r"a purely descriptive approach|limited understanding of the subject",
    re.I,
)
_ISLAM_LABEL_RE = re.compile(r"^(\d+)(?:\(([a-z])\))?((?:\((?:[ivxlcdm]+|[a-z])\))*)$")


def _islam_default_marks(group: int, part: str | None) -> int | None:
    # 2058/0493: Q1(a) and Q1(b) are 4 marks each; Q2-Q5 part (a) is 10 and
    # part (b) is 4. The published mark schemes occasionally leave the Marks
    # column blank (merged cells, level-based pages) even though the allocation
    # is fixed by the syllabus.
    if part not in ("a", "b"):
        return None
    if group == 1:
        return 4
    return 10 if part == "a" else 4


def _merge_islam_question(dst: dict[str, Any], src: dict[str, Any], prefix: bool = False) -> None:
    """Fold src's answer/guidance/pages into dst (dst keeps its label)."""
    a_dst = (dst.get("answer") or "").strip()
    a_src = (src.get("answer") or "").strip()
    if a_src:
        if prefix:
            dst["answer"] = (a_src + ("\n" + a_dst if a_dst else "")).strip()
        else:
            dst["answer"] = (a_dst + ("\n" + a_src if a_dst else a_src)).strip()
    g_dst = (dst.get("guidance") or "").strip()
    g_src = (src.get("guidance") or "").strip()
    if g_src:
        dst["guidance"] = (g_dst + ("\n" + g_src if g_dst else g_src)).strip()
    ps = min(int(dst.get("pageStart") or dst.get("pages", [1])[0]), int(src.get("pageStart") or src.get("pages", [1])[0]))
    pe = max(int(dst.get("pageEnd") or dst.get("pages", [1])[-1]), int(src.get("pageEnd") or src.get("pages", [1])[-1]))
    dst["pageStart"] = ps
    dst["pageEnd"] = pe
    dst["pages"] = list(range(ps, pe + 1))
    if dst.get("marks") is None and src.get("marks") is not None:
        dst["marks"] = src["marks"]
        dst["marksText"] = src.get("marksText")
        dst["marksEstimated"] = src.get("marksEstimated", False)
    dst["hasGuidance"] = bool((dst.get("guidance") or "").strip())
    dst["guidanceTags"] = sorted(set(m.group(0).upper() for m in GUIDANCE_TAG_RE.finditer(dst.get("guidance") or "")))


def normalise_islamiyat_questions(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Repair the structure of 2058/0493 mark schemes.

    Islamiyat papers always have five questions, each split into (a) and (b).
    Q1 prints its Qur'an/Hadith passages as "(1) Sura ..." / "(i) Hadith ..."
    lines, which look like sub-question labels; flowing-text and table parsers
    therefore split them into phantom questions such as 1(a)(i) or 1(i) and
    sometimes attach Q1's marks to a "1" stem row instead of 1(a)/1(b). Fold
    such fragments back into the canonical N(a)/N(b) slots and fill marks the
    printed scheme leaves blank with the fixed syllabus allocation.
    """
    if not questions:
        return questions

    parsed: list[tuple[dict[str, Any], int | None, str | None, list[str]]] = []
    for q in questions:
        label = q.get("label") or ""
        m = _ISLAM_LABEL_RE.match(label)
        if not m:
            if re.match(r"^A[O0]\d", label, re.I):
                continue
            parsed.append((q, None, None, []))
            continue
        g = int(m.group(1))
        p = m.group(2)
        subs = re.findall(r"\(([ivxlcdm]+|[a-z])\)", m.group(3) or "")
        if g == 0:
            g = 1
        if p is None and not subs and _ISLAM_LEVEL_JUNK_RE.search(q.get("answer") or ""):
            continue
        parsed.append((q, g, p, subs))

    groups_with_parts = {g for (_, g, p, subs) in parsed if g is not None and (p or subs)}

    out: list[dict[str, Any]] = []
    slot_index: dict[tuple[int, str], dict[str, Any]] = {}
    last_slot: dict[int, str] = {}
    stems: dict[int, dict[str, Any]] = {}
    extras: list[dict[str, Any]] = []

    for q, g, p, subs in parsed:
        if g is None:
            extras.append(q)
            continue
        if p == "a" or p == "b":
            key = (g, p)
            if subs:
                # 1(a)(i) / 1(b)(ii): fold into the parent N(a)/N(b) slot.
                dst = slot_index.get(key)
                if dst is None:
                    dst = q
                    dst["label"] = f"{g}({p})"
                    dst["group"] = str(g)
                    dst["parts"] = [p]
                    out.append(dst)
                    slot_index[key] = dst
                else:
                    _merge_islam_question(dst, q)
                last_slot[g] = p
                continue
            dst = slot_index.get(key)
            if dst is not None:
                _merge_islam_question(dst, q)
            else:
                q["label"] = f"{g}({p})"
                q["group"] = str(g)
                q["parts"] = [p]
                out.append(q)
                slot_index[key] = q
            last_slot[g] = p
            continue
        if subs:
            # "1(i)" / "1(ii)" after the last part: attach to the most recent
            # N(a)/N(b) slot of this group (defaulting to N(b) when present).
            target_p = last_slot.get(g)
            if target_p is None:
                target_p = "b" if (g, "b") in slot_index else "a"
            key = (g, target_p)
            dst = slot_index.get(key)
            if dst is None:
                dst = q
                dst["label"] = f"{g}({target_p})"
                dst["group"] = str(g)
                dst["parts"] = [target_p]
                out.append(dst)
                slot_index[key] = dst
            else:
                _merge_islam_question(dst, q)
            continue
        # Bare top-level label "N".
        if g in groups_with_parts:
            stems[g] = q
        else:
            out.append(q)

    # Attach stems ("1 Choose any two ... (a) ... (b) ...") as a prefix of the
    # first part of their question instead of keeping them as a separate row.
    for g, stem in stems.items():
        target = slot_index.get((g, "a")) or slot_index.get((g, "b"))
        if target is not None:
            _merge_islam_question(target, stem, prefix=True)
        else:
            extras.append(stem)

    # Fill marks that the printed scheme leaves blank from the fixed syllabus
    # allocation (Q1: 4+4, Q2-Q5: 10+4).
    for q in out:
        m = _ISLAM_LABEL_RE.match(q.get("label") or "")
        if not m:
            continue
        g = int(m.group(1)) or 1
        p = m.group(2)
        subs = m.group(3) or ""
        if p in ("a", "b") and not subs:
            default = _islam_default_marks(g, p)
            if default is not None:
                if q.get("marks") is None:
                    q["marks"] = default
                    q["marksText"] = f"[{default}]"
                elif q["marks"] > default:
                    # Repeated marks cells / over-merged rows: the syllabus
                    # allocation is fixed, so cap at the printed maximum.
                    q["marks"] = default
                    q["marksText"] = f"[{default}]"
        q["group"] = str(g)

    def _sort_key(q: dict[str, Any]) -> tuple[int, int, int]:
        m = _ISLAM_LABEL_RE.match(q.get("label") or "")
        if not m:
            return (99, 0, 0)
        g = int(m.group(1)) or 1
        if m.group(2) == "a":
            order = 0
        elif m.group(2) == "b":
            order = 1
        else:
            order = 2
        return (g, order, 0)

    out.sort(key=_sort_key)
    return out + extras


def finalise_questions(questions: list[dict[str, Any]]) -> list[dict[str, Any]]:
    # Drop stem / intro rows such as "1(a) What is meant by the following terms:"
    # that only introduce sub-questions and carry no marks or guidance.
    all_labels = [q["label"] for q in questions]
    questions = [
        q
        for q in questions
        if not (
            any(l.startswith(q["label"] + "(") for l in all_labels if l != q["label"])
            and q.get("marks") is None
            and not (q.get("guidance") or "").strip()
        )
    ]
    # de-dupe consecutive identical labels with merged content is handled by parsers;
    # here sort naturally, assign ids, clean answer/guidance noise.
    seen_labels: set[str] = set()
    cleaned: list[dict[str, Any]] = []
    for q in questions:
        label = q["label"]
        # answers sometimes contain stray page headers inside tables
        for field in ("answer", "guidance", "extra"):
            v = q.get(field)
            if not v:
                continue
            lines = []
            for ln in v.split("\n"):
                s = norm_space(ln)
                if not s:
                    continue
                if re.match(r"^(Question|Answer|Marks|Guidance|Notes|Part marks|Additional guidance)$", s, re.I):
                    continue
                if re.match(r"^Page \d+ of \d+$", s, re.I) or re.match(r"^\d{4}/\d{1,2}$", s):
                    continue
                if re.match(r"^Cambridge .{0,40}Mark Scheme$", s, re.I) or s in ("PUBLISHED",):
                    continue
                if re.match(r"^(May/June|Oct/Nov|October/November|February/March)\s+\d{4}$", s, re.I):
                    continue
                if re.match(r"^©", s):
                    continue
                lines.append(s)
            q[field] = "\n".join(lines).strip() if lines else None
        if not q.get("answer") and not q.get("guidance") and q.get("marks") is None:
            continue
        # collapse exact duplicate labels (same label repeated) by merging
        if label in seen_labels and cleaned:
            prev = cleaned[-1] if cleaned[-1]["label"] == label else None
            if prev is not None:
                for field in ("answer", "guidance", "extra"):
                    if q.get(field):
                        prev[field] = ((prev.get(field) or "") + "\n" + q[field]).strip()
                if prev.get("marks") is None and q.get("marks") is not None:
                    prev["marks"] = q["marks"]
                if q.get("marks") is not None and prev.get("marks") is not None and q["marks"] != prev["marks"]:
                    prev["marks"] = max(prev["marks"], q["marks"])
                prev["pageEnd"] = max(prev["pageEnd"], q["pageEnd"])
                prev["pages"] = list(range(prev["pageStart"], prev["pageEnd"] + 1))
                prev["guidanceTags"] = sorted(set(prev["guidanceTags"]) | set(q["guidanceTags"]))
                prev["hasGuidance"] = bool(prev.get("guidance"))
                continue
        seen_labels.add(label)
        cleaned.append(q)

    cleaned.sort(key=lambda q: natural_key(q["label"]))
    for i, q in enumerate(cleaned, 1):
        q["id"] = f"q{i}"
    return cleaned


def build_mcq_questions(key: list[dict[str, Any]]) -> list[dict[str, Any]]:
    out = []
    for e in key:
        label = str(e["number"])
        out.append(
            {
                "id": "",
                "label": label,
                "group": label,
                "parts": [],
                "answer": e["answer"],
                "marks": 1,
                "marksText": "1",
                "marksEstimated": False,
                "guidance": None,
                "extra": None,
                "guidanceTags": [],
                "hasGuidance": False,
                "pages": [e["page"]],
                "pageStart": e["page"],
                "pageEnd": e["page"],
                "section": None,
                "isMcq": True,
                "mcqAnswer": e["answer"],
                "rawLines": None,
                "declaredTotal": None,
            }
        )
    return finalise_questions(out)


def parse_mcq_rows_from_text(ctx: PdfContext, start: int, end: int, cover_pages: set[int]) -> list[dict[str, Any]]:
    """Recover 'number / letter / 1' rows straight from the text layer.

    Safety net for MCQ tables whose grid lines are damaged or overlaid (e.g.
    watermarks): find_tables can then drop a whole column or some rows even
    though the text layer still contains every answer.
    """
    found: list[dict[str, Any]] = []
    for pi in range(start, end):
        if pi in cover_pages:
            continue
        lines = [norm_space(ln) for ln in ctx.text(pi).splitlines()]
        lines = [ln for ln in lines if ln]
        i = 0
        while i < len(lines):
            single = re.fullmatch(r"(\d{1,2})\s+([A-Ha-h])\s+1", lines[i])
            if single:
                found.append({"number": int(single.group(1)), "answer": single.group(2).upper(), "page": pi + 1})
                i += 1
                continue
            if (
                i + 2 < len(lines)
                and re.fullmatch(r"\d{1,2}", lines[i])
                and re.fullmatch(r"[A-Ha-h]", lines[i + 1])
                and lines[i + 2] == "1"
            ):
                # Only accept the triple when the *next* token starts a new row
                # or the page ends, so stray prose can never be mistaken for a key.
                nxt = lines[i + 3] if i + 3 < len(lines) else ""
                if not nxt or re.fullmatch(r"\d{1,2}", nxt) or re.match(r"^(PapaCambridge|Downloaded|Licensed|Re-uploading|Trace ID|©|Page\b)", nxt):
                    found.append({"number": int(lines[i]), "answer": lines[i + 1].upper(), "page": pi + 1})
                    i += 3
                    continue
            i += 1
    return found


def is_plain_mcq_question(q: dict[str, Any]) -> bool:
    return (
        bool(re.fullmatch(r"\d{1,2}", q.get("label") or ""))
        and bool(re.fullmatch(r"[A-H]|(question\s+)?discounted", (q.get("answer") or "").strip(), re.I))
        and q.get("marks") in (1, None)
        and not (q.get("guidance") or "").strip()
    )


def repair_mcq_questions(
    ctx: PdfContext, start: int, end: int, cover_pages: set[int], questions: list[dict[str, Any]], meta: dict[str, Any]
) -> list[dict[str, Any]]:
    """Complete an MCQ paper from its text layer when table parsing missed rows."""
    if questions and not all(is_plain_mcq_question(q) for q in questions):
        return questions
    title_mcq = "multiple choice" in (meta.get("paperTitle") or "").lower() or "multiple choice" in (meta.get("syllabusTitle") or "").lower()
    if questions and not title_mcq:
        return questions
    if not questions and not (title_mcq or meta.get("maxMark")):
        return questions
    text_rows = parse_mcq_rows_from_text(ctx, start, end, cover_pages)
    if len(text_rows) < 5:
        return questions
    # sanity: numbers must be unique and look like a key (1..N) rather than prose triples
    nums = [r["number"] for r in text_rows]
    if len(set(nums)) != len(nums):
        return questions
    merged: dict[int, dict[str, Any]] = {}
    for r in text_rows:
        merged[r["number"]] = {"answer": r["answer"], "page": r["page"]}
    for q in questions:
        if is_plain_mcq_question(q):
            row = merged.setdefault(int(q["label"]), {"answer": "", "page": q["pageStart"]})
            if q.get("mcqAnswer"):
                row["answer"] = q["mcqAnswer"]
            row["page"] = q["pageStart"]
    if len(merged) <= len(questions) and all(q.get("isMcq") for q in questions):
        return questions
    rebuilt = [
        make_question(str(num), {"answer": row["answer"], "marks": "1", "page": row["page"]}, None)
        for num, row in sorted(merged.items())
    ]
    return rebuilt if len(rebuilt) >= len(questions) else questions


def build_document(
    ctx: PdfContext,
    index: int,
    start: int,
    end: int,
    cover_pages: set[int],
    filename: str,
) -> dict[str, Any]:
    # cover text = any cover page inside range, else first two pages
    covers_in_doc = [i for i in range(start, end) if i in cover_pages]
    cover_text = "\n".join(ctx.text(i) for i in covers_in_doc)
    first_pages_text = "\n".join(ctx.text(i) for i in range(start, min(end, start + 2)))
    running_text = "\n".join(ctx.text(i) for i in (start, min(end - 1, start + 1), max(start, end - 1)))
    meta = parse_metadata(cover_text or first_pages_text, running_text, filename)

    # 1) bordered tables
    questions, used_tables = parse_document_tables(ctx, start, end, cover_pages)

    mode = "tables" if used_tables and questions else None

    # 2) legacy MCQ key
    if not questions:
        mcq_key = parse_legacy_mcq(ctx, start, end, cover_pages)
        if mcq_key:
            questions = build_mcq_questions(mcq_key)
            mode = "mcq-key"

    # 3) flowing text layout
    if not questions:
        text_questions = parse_document_text(ctx, start, end, cover_pages)
        if text_questions:
            questions = text_questions
            mode = "text"
        else:
            questions = []
            mode = "none"

    syllabus_code = str(meta.get("syllabusCode") or "")
    if syllabus_code in ISLAM_SYLLABUSES:
        questions = normalise_islamiyat_questions(questions)

    questions = finalise_questions(questions)
    # 4) MCQ safety net: fill rows/columns that damaged table grids hid from find_tables
    questions = finalise_questions(repair_mcq_questions(ctx, start, end, cover_pages, questions, meta))

    # drop rawLines from final payload (kept only during processing)
    for q in questions:
        q.pop("rawLines", None)
        q.pop("declaredTotal", None)

    all_mcq = bool(questions) and all(q.get("isMcq") for q in questions)
    pure_mcq_labels = bool(questions) and all(re.fullmatch(r"\d{1,2}", q["label"]) for q in questions)
    kind = "mcq" if all_mcq and pure_mcq_labels else "structured"

    # groups
    groups: dict[str, dict[str, Any]] = {}
    for q in questions:
        g = groups.setdefault(q["group"], {"label": q["group"], "marks": 0, "declaredTotal": None, "count": 0, "questions": []})
        g["count"] += 1
        g["questions"].append(q["label"])
        if q.get("marks") is not None and not q.get("marksEstimated"):
            g["marks"] += int(q["marks"]) if kind == "structured" else 0
    group_list = []
    for g in groups.values():
        group_list.append(
            {
                "label": g["label"],
                "marks": g["marks"] if kind == "structured" else None,
                "count": g["count"],
                "questions": g["questions"],
            }
        )
    group_list.sort(key=lambda g: natural_key(g["label"]))

    sections = []
    for q in questions:
        s = q.get("section")
        if s and s not in sections:
            sections.append(s)

    guidance_tags: Counter[str] = Counter()
    for q in questions:
        for t in q.get("guidanceTags") or []:
            guidance_tags[t] += 1

    questions_with_guidance = sum(1 for q in questions if q.get("guidance"))
    total_marks = sum(int(q["marks"]) for q in questions if q.get("marks") is not None and not q.get("marksEstimated")) if kind == "structured" else (len(questions) if kind == "mcq" else 0)
    has_estimated = any(q.get("marksEstimated") for q in questions)

    stats = {
        "questionCount": len(questions),
        "groupCount": len(group_list),
        "withGuidance": questions_with_guidance,
        "withMarks": sum(1 for q in questions if q.get("marks") is not None),
        "totalMarksCounted": total_marks,
        "guidanceTags": dict(guidance_tags),
        "pages": end - start + 1,
        "marksEstimated": has_estimated,
        "mcqCount": sum(1 for q in questions if q.get("isMcq")),
    }

    capabilities = {
        "guidance": questions_with_guidance > 0,
        "marks": stats["withMarks"] > 0,
        "sections": len(sections) > 0,
        "mcq": kind == "mcq",
        "mcqKey": kind == "mcq",
        "pageRefs": True,
        "groups": len(group_list) > 1,
        "multiDocument": False,
        "questionPdfExport": True,
        "estimatedMarks": has_estimated,
        "extractionMode": mode,
    }

    doc_obj = {
        "id": f"doc-{index}",
        "title": doc_display_title(meta, filename.replace(".pdf", "")),
        "fileName": filename,
        "pageStart": start + 1,
        "pageEnd": end,
        "metadata": meta,
        "kind": kind,
        "mode": mode,
        "sections": sections,
        "groups": group_list,
        "mcqKey": (
            [{"number": int(q["label"]), "answer": q["mcqAnswer"], "page": q["pageStart"]} for q in questions if q.get("isMcq")]
            if kind == "mcq"
            else []
        ),
        "questions": questions,
        "stats": stats,
        "capabilities": capabilities,
        "warnings": [],
    }

    if kind == "structured" and has_estimated:
        doc_obj["warnings"].append(
            "Some mark allocations are estimated from flowing text because this mark scheme does not print marks in a dedicated column."
        )
    if meta.get("maxMark") and kind == "structured" and total_marks and total_marks < meta["maxMark"]:
        # A sum above the cover maximum is normally expected: Islamiyat papers
        # print marks for every optional question (64 printed vs a 50-mark
        # paper) and maths schemes print alternative methods in addition to the
        # main one. Only an under-count indicates missed marks worth flagging.
        doc_obj["warnings"].append(
            f"Extracted marks sum to {total_marks}; the cover states a maximum of {meta['maxMark']} "
            "(some marks may not have been captured)."
        )
    return doc_obj


def extract_pdf(path: str, display_name: str | None = None) -> dict[str, Any]:
    filename = display_name or os.path.basename(path)
    try:
        doc = pymupdf.open(path)
    except Exception as exc:
        return {"ok": False, "error": f"Could not open PDF: {exc}", "fileName": filename}
    try:
        if doc.needs_pass:
            return {"ok": False, "error": "This PDF is password protected.", "fileName": filename}
        ctx = PdfContext(doc)
        if ctx.page_count == 0:
            return {"ok": False, "error": "PDF has no pages.", "fileName": filename}

        full_text = "\n".join(ctx.text(i) for i in range(min(ctx.page_count, 6)))
        running_all = "\n".join(ctx.text(i) for i in range(ctx.page_count))
        cambridge = has_cambridge_marker(running_all)
        other = OTHER_BOARD_RE.search(running_all)
        inferred = False

        if not cambridge:
            if other:
                return {
                    "ok": False,
                    "code": "NOT_CAMBRIDGE",
                    "error": "Not a Cambridge mark scheme. Only Cambridge (CAIE) mark schemes are supported.",
                    "detail": f"Detected other board reference: {other.group(0)}",
                    "fileName": filename,
                }
            # A table using the unmistakable Cambridge column layout and
            # ALLOW/REJECT/IGNORE guidance vocabulary is accepted even when the
            # cover pages were stripped (e.g. topic-compiled mark scheme booklets).
            structural = bool(
                re.search(r"Question\s+Answer\s+Marks", running_all)
                or re.search(r"Question\s*\n\s*Answer\s*\n\s*Marks\s*\n\s*Guidance", running_all)
            ) and len(re.findall(r"\b(ALLOW|REJECT|IGNORE|NOTE)\b", running_all)) >= 3
            if OFFICIAL_FILENAME_RE.match(filename) or structural:
                cambridge = True
                inferred = True  # official CAIE file naming + structural validation below
            else:
                return {
                    "ok": False,
                    "code": "NOT_CAMBRIDGE",
                    "error": "This does not look like a Cambridge mark scheme. No Cambridge / UCLES identifiers were found.",
                    "fileName": filename,
                }

        cover_pages = find_cover_pages(ctx)

        ranges: list[tuple[int, int]] = []
        if cover_pages:
            # pages before the first cover (e.g. a blank/turn-over page) belong to doc 1
            for ci, p in enumerate(cover_pages):
                nxt = cover_pages[ci + 1] if ci + 1 < len(cover_pages) else ctx.page_count
                if ci == 0:
                    ranges.append((0, nxt))
                else:
                    ranges.append((p, nxt))
            ranges = [(s, e) for s, e in ranges if e > s]
        else:
            ranges = [(0, ctx.page_count)]

        documents: list[dict[str, Any]] = []
        for di, (s, e) in enumerate(ranges, 1):
            d = build_document(ctx, di, s, e, set(cover_pages), filename)
            documents.append(d)

        # keep documents that produced questions; if all empty -> structured failure
        # A question paper can fool the flowing-text parser (question stems look
        # like answers), so text-mode parses are discarded for question papers.
        question_paper = looks_like_question_paper(running_all)
        nonempty = [
            d for d in documents if d["questions"] and not (question_paper and d["mode"] == "text")
        ]
        if not nonempty:
            checked = min(ctx.page_count, 8)
            scanned = sum(1 for i in range(checked) if len(ctx.text(i).strip()) < 20)
            if question_paper:
                detail = "This PDF is a question paper (exam instructions / answer lines, no mark scheme headers). Upload the matching mark scheme instead."
            elif scanned:
                detail = f"{scanned} of the first {checked} pages have no text layer (scanned/image-only PDF)."
            else:
                detail = "Text was found, but no Cambridge question/answer rows could be parsed. It may be a question paper, examiner report or an unsupported layout."
            return {
                "ok": False,
                "code": "NO_QUESTIONS",
                "error": "This looks like a Cambridge PDF, but no mark scheme questions could be extracted. It may be a question paper, a scanned image-only file, or an unsupported mark scheme layout.",
                "fileName": filename,
                "detail": detail,
                "pageCount": ctx.page_count,
            }

        # bundle support: multiple documents with content
        for d in nonempty:
            d["capabilities"]["multiDocument"] = len(nonempty) > 1
            if inferred:
                d["warnings"].append(
                    "Cambridge identity was inferred from the mark scheme structure because the cover/header was not present."
                )

        result = {
            "ok": True,
            "extractorVersion": EXTRACTOR_VERSION,
            "fileName": filename,
            "pageCount": ctx.page_count,
            "documentCount": len(nonempty),
            "bundle": len(nonempty) > 1,
            "identityInferred": inferred,
            "documents": nonempty,
        }
        return result
    finally:
        try:
            doc.close()
        except Exception:
            pass


def main(argv: list[str]) -> int:
    args = [a for a in argv[1:] if not a.startswith("--")]
    pretty = "--pretty" in argv
    if not args:
        print(json.dumps({"ok": False, "error": "Usage: ms_extractor.py <file.pdf> [--pretty]"}))
        return 2
    path = args[0]
    if not os.path.exists(path):
        print(json.dumps({"ok": False, "error": f"File not found: {path}"}))
        return 2

    # MuPDF occasionally prints C-level diagnostics ("MuPDF error: ...") to
    # stdout for damaged PDFs, which would corrupt the JSON channel. Route all
    # native stdout writes to stderr while extracting, then restore stdout and
    # emit the JSON result on the real stdout.
    try:
        sys.stdout.flush()
    except Exception:
        pass
    saved_stdout = None
    try:
        saved_stdout = os.dup(1)
        os.dup2(2, 1)
    except Exception:
        saved_stdout = None
    try:
        res = extract_pdf(path, args[1] if len(args) > 1 else None)
    finally:
        if saved_stdout is not None:
            try:
                sys.stdout.flush()
                os.dup2(saved_stdout, 1)
                os.close(saved_stdout)
            except Exception:
                pass
    # ensure ASCII-safe JSON? Keep unicode for the UI (UTF-8 stdout)
    try:
        sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]
    except Exception:
        pass
    print(json.dumps(res, ensure_ascii=False, indent=2 if pretty else None))
    return 0 if res.get("ok") else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
