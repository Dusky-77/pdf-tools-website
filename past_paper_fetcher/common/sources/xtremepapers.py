import re
import sys
import time
from urllib.parse import quote, unquote, urljoin

import requests
from bs4 import BeautifulSoup

from ..config.settings import HEADERS
from ..config.subjects_xtreme import XTREME_SUBJECTS
from ..config.urls import XTREME_BASE
from ..net.http import get as http_get, is_transient

_cache = {}
_fail_until = {}
_diagnosed = set()

_CHALLENGE_MARKERS = (
    "cf-browser-verification",
    "cf-challenge",
    "checking your browser",
    "captcha",
)


def _subject_path(code):
    if code not in XTREME_SUBJECTS:
        return None
    level, folder = XTREME_SUBJECTS[code]
    return f"CAIE/{level}/{folder}"


def _list_url(code):
    path = _subject_path(code)
    if not path:
        return None
    return f"{XTREME_BASE}/index.php?dirpath=./{quote(path)}/&order=0"


def _direct_url(code, filename):
    path = _subject_path(code)
    if not path:
        return None
    return f"{XTREME_BASE}/{quote(path)}/{quote(filename)}"


def _fetch_listing(code):
    key = code
    if key in _cache:
        return _cache[key]
    if _fail_until.get(key, 0) > time.time():
        return {}
    trace = []
    url = _list_url(code)
    if not url:
        trace.append(f"code {code} not in XTREME_SUBJECTS")
        _cache[key] = {}
        _diagnose(key, trace)
        return {}
    try:
        r = http_get(url, attempts=2, headers=HEADERS, timeout=45)
    except Exception as e:
        trace.append(f"{url} -----> EXCEPTION {e}")
        _fail_until[key] = time.time() + 60
        _diagnose(key, trace)
        return {}
    if r.status_code != 200:
        trace.append(f"{url} -----> HTTP {r.status_code}")
        if is_transient(r.status_code):
            _fail_until[key] = time.time() + 60
        else:
            _cache[key] = {}
        _diagnose(key, trace)
        return {}
    body_lower = r.text.lower()
    if any(m in body_lower for m in _CHALLENGE_MARKERS):
        trace.append(f"{url} -----> anti-bot challenge")
        _cache[key] = {}
        _diagnose(key, trace)
        return {}
    soup = BeautifulSoup(r.text, "html.parser")
    by_name = {}
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        name = a.get_text(strip=True)
        if not name.lower().endswith(".pdf"):
            name = unquote(href.split("?")[0].rstrip("/").split("/")[-1])
        if not name.lower().endswith(".pdf"):
            continue
        if name.startswith(code):
            direct = urljoin(url, href) if href.lower().split("?")[0].endswith(".pdf") else _direct_url(code, name)
            by_name[name.lower()] = direct
    trace.append(f"{url} -----> {len(by_name)} matching pdfs")
    _cache[key] = by_name
    _diagnose(key, trace, by_name)
    return by_name


def _diagnose(key, trace, by_name=None):
    if key in _diagnosed:
        return
    _diagnosed.add(key)
    for line in trace:
        print(f"  [xtremepapers probe] {line}", file=sys.stderr)
    if by_name:
        sample = sorted(by_name.keys())
        print(f"  [xtremepapers probe] sample: {sample[:8]}", file=sys.stderr)


def find_file(code, filename):
    files = _fetch_listing(code)
    return files.get(filename.lower())


def get_all_files(code):
    return _fetch_listing(code)


def covered_years(code):
    out = set()
    for n in _fetch_listing(code):
        m = re.match(r"\d{4}_[swm](\d{2})_", n)
        if m:
            out.add(m.group(1))
    return out

_ORDER = {"m": 0, "s": 1, "w": 2}


def has_later_session(code, yy, season):
    cur = (int(yy), _ORDER[season])
    for n in _fetch_listing(code):
        m = re.match(r"\d{4}_([swm])(\d{2})_", n)
        if m and (int(m.group(2)), _ORDER[m.group(1)]) > cur:
            return True
    return False
