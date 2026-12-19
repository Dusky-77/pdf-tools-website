import re

from ..config.naming_modes import KIND_NAMES, KIND_PATTERN, MONTH_NAMES

# 0620_w24_qp_11.pdf / 0460_s24_in_12.pdf / 0460_s24_i2_22.pdf
_TECHNICAL = re.compile(
    rf"(\d{{4}})_([swm])(\d{{2}})_({KIND_PATTERN})(?:_(\d+))?\.pdf", re.I
)

# Oct 2024 P11 Q.pdf / Jun 2024 P12 IN.pdf / Jun 2024 P22 IN2.pdf
_FRIENDLY = re.compile(
    r"([A-Za-z]{3}) (\d{4}) (?:P(\d+) )?(Q|MS|ER|IN|IN2)\.pdf", re.I
)


def _normalize_paper(paper):
    """Map single-digit papers to consistent XX form (variant 1).

    Sources use qp_2 / qp_02 for ICT practicals (and similar early papers).
    Friendly naming turns those into P21/P31 instead of P2/P3 so that every paper has a two-digit code: 11, 21, 31, …
    """
    if not paper:
        return paper
    p = paper.lstrip("0") or "0"
    if len(p) == 1:
        return f"{p}1"
    return paper


def friendly_name(technical):
    """Convert a technical filename into the down.py style, if possible"""
    m = _TECHNICAL.fullmatch(technical)
    if not m:
        return technical
    _code, season, yy, kind, paper = m.groups()
    month = MONTH_NAMES.get(season.lower(), season)
    year = 2000 + int(yy)
    if kind.lower() == "er":
        return f"{month} {year} ER.pdf"
    paper = _normalize_paper(paper)
    return f"{month} {year} P{paper} {KIND_NAMES[kind.lower()]}.pdf"


def output_name(technical, naming="technical"):
    """Map a technical filename to the name used on disk"""
    if naming == "friendly":
        return friendly_name(technical)
    return technical


def matches_kind(filename, kind, paper=None):
    """True if filename is a paper of the given kind (and paper number)"""
    m = _FRIENDLY.fullmatch(filename)
    if not m:
        return False
    _month, _year, paper_digits, file_kind = m.groups()
    if file_kind.upper() != KIND_NAMES[kind.lower()]:
        return False
    if paper is None:
        return True
    if not paper_digits:
        return False
    # "P11" -> paper 1, variant 1; "P1" -> paper 1
    lead = paper_digits[1] if len(paper_digits) == 2 and paper_digits[0] == "0" else paper_digits[0]
    return int(lead) == int(paper)
