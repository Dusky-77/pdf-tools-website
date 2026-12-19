import re
import threading
import time

from ..config.subjects_xtreme import XTREME_SUBJECTS


_dynamic_dead_lock = threading.Lock()
_dynamic_failures = 0
_dynamic_dead_until = 0.0
_DYNAMIC_FAILURE_LIMIT = 8
_DYNAMIC_COOLDOWN = 120


def _dynamic_is_dead():
    return time.time() < _dynamic_dead_until


def _record_dynamic_failure():
    global _dynamic_failures, _dynamic_dead_until
    with _dynamic_dead_lock:
        _dynamic_failures += 1
        if _dynamic_failures >= _DYNAMIC_FAILURE_LIMIT:
            _dynamic_dead_until = time.time() + _DYNAMIC_COOLDOWN
            _dynamic_failures = 0


def _record_dynamic_success():
    global _dynamic_failures
    with _dynamic_dead_lock:
        _dynamic_failures = 0


_DYN_MONTHS = {"s": ["June"], "w": ["November", "October"], "m": ["March"]}
_DYN_KINDS = {
    "qp": "Question Paper",
    "ms": "Mark Scheme",
    "in": "Insert",
    "i2": "Insert 2",
    "in1": "Insert 1",
    "in2": "Insert 2",
    "er": "Examiner Report",
}
# Long form dynamic names appear from ~2020 onward; short names still tried first
_DYN_FIRST_YEAR = 2020


def _dynamic_subjects(code):
    entry = XTREME_SUBJECTS.get(code)
    if not entry:
        return []
    base = re.sub(r"\s*\(\d{4}\)\s*$", "", entry[1])
    base = re.sub(r"\s*\(for first examination in \d{4}\)", "", base).strip()
    base = re.sub(r"\s+[A-Z]$", "", base)
    out = [base]
    if " - " in base:
        a, b = base.split(" - ", 1)
        out.append(f"{b} {a}")
        # also "Additional Mathematics" style without the leading subject word order
        out.append(b)
    # Common alternate for Additional Maths
    if "Additional" in base:
        out.append(re.sub(r"^Mathematics\s*-\s*", "", base).strip())
        out.append("Additional Mathematics")
    return list(dict.fromkeys(out))


def _dynamic_long_names(code, season, year, kind, paper):
    label = _DYN_KINDS.get(kind)
    if not label or year < _DYN_FIRST_YEAR:
        return []
    out = []
    for subj in _dynamic_subjects(code):
        for month in _DYN_MONTHS[season]:
            stem = f"{code} {subj} {month} {year} {label}"
            out.append(f"{stem}  {paper}" if paper else stem)
            # without the leading subject code (some uploads omit it)
            stem2 = f"{subj} {month} {year} {label}"
            out.append(f"{stem2}  {paper}" if paper else stem2)
    return list(dict.fromkeys(out))
