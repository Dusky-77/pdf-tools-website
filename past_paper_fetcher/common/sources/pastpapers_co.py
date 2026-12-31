import json
import re
import sys
from urllib.parse import quote, unquote, urljoin

import time

import requests
from bs4 import BeautifulSoup

from ..config.settings import HEADERS
from ..config.subjects_pastpapers_co import PASTPAPERS_CO_SUBJECTS
from ..config.urls import PASTPAPERS_CO_BASE
from ..net.http import get as http_get, is_transient

_cache = {}
_fail_until = {}
_diagnosed = set()

SEASON_SLUGS_NEW = {"s": ["may-june"], "w": ["oct-nov"], "m": ["march"]}
SEASON_SLUGS_OLD = {"s": ["jun"], "w": ["nov"], "m": ["mar"]}


_CHALLENGE_MARKERS = (
    "cf-browser-verification",
    "cf-challenge",
    "checking your browser",
    "captcha",
)


_REL_PATH = re.compile(r'''\\?"relPath\\?":\\?"((?:(?!\\?")[^"])+?\.pdf)\\?"''', re.I)


def _listed_files(html):
    out = []
    for raw in _REL_PATH.findall(html):
        try:
            path = json.loads(f'"{raw}"')
        except ValueError:
            path = raw
        out.append(f"{PASTPAPERS_CO_BASE}/api/file/caie/{quote(path)}?download=true")
    return list(dict.fromkeys(out))


def _to_download_url(pdf_url):
    if "/api/file/" in pdf_url:
        return pdf_url
    path = pdf_url.split(PASTPAPERS_CO_BASE, 1)[-1].lstrip("/")
    return f"{PASTPAPERS_CO_BASE}/api/file/{path}?download=1"


_KINDS = (
    ("question paper", "qp"),
    ("mark scheme", "ms"),
    ("examiner report", "er"),
    ("insert", "in"),
)

_VARIANTS = ("11", "12", "13", "21", "22", "23")


def _normalize_name(raw, code=None):
    stem = unquote(raw).rsplit(".", 1)[0]
    if re.fullmatch(r"\d{4}_[swm]\d{2}_(?:qp|ms|in|i2|in1|in2)_\d{1,2}|\d{4}_[swm]\d{2}_er", stem, re.I):
        return stem.lower() + ".pdf"
    text = re.sub(r"\s+", " ", re.sub(r"[_-]", " ", stem)).strip().lower()
    if re.search(r"\b(gt|grade thresholds?|specimen|syllabus)\b", text):
        return None
    m = re.match(r"(\d{4})(?=\s|$)", text)
    code_s = m.group(1) if m and (code is None or m.group(1) == code) else code
    year = re.search(r"\b(20\d{2})\b", text[m.end():] if m else text)
    if not code_s or not year:
        return None
    sm = re.search(r"\b(june|jun|may)\b", text)
    wm = re.search(r"\b(november|nov|october|oct)\b", text)
    mm = re.search(r"\b(march|mar|february|feb)\b", text)
    season = "s" if sm else "w" if wm else "m" if mm else None
    if not season:
        sc = re.search(r"\b([swm])(\d{2})\b", text)
        if not sc:
            return None
        season = sc.group(1)
    kind = next((k for phrase, k in _KINDS if phrase in text), None)
    if not kind:
        kc = re.search(r"\b(qp|ms|er)\b", text)
        if not kc:
            return None
        kind = kc.group(1)
    base = f"{code_s}_{season}{year.group(1)[2:]}_{kind}"
    if kind == "er":
        return f"{base}.pdf"
    variant = re.search(r"(?<!\d)(\d{1,2})$", text)
    if not variant:
        return None
    return f"{base}_{variant.group(1)}.pdf"


def _session_folders(base, year, season):
    new = [f"{base}/{year}-{slug}" for slug in SEASON_SLUGS_NEW[season]]
    old = [f"{base}/{year}/{year}-{slug}" for slug in SEASON_SLUGS_OLD[season]]
    return new + old if year >= 2018 else old + new


def _fetch_links(url, trace):
    try:
        r = http_get(url, attempts=2, headers=HEADERS, timeout=30)
    except Exception as e:
        trace.append(f"{url} -----> EXCEPTION {e}")
        return None
    if r.status_code != 200:
        trace.append(f"{url} -----> HTTP {r.status_code}")
        return None if is_transient(r.status_code) else []
    body_lower = r.text.lower()
    if any(marker in body_lower for marker in _CHALLENGE_MARKERS):
        trace.append(
            f"{url} -----> HTTP 200 but anti-bot challenge page, not real content"
        )
        return []
    out = _listed_files(r.text)
    if not out:
        for a in BeautifulSoup(r.text, "html.parser").find_all("a", href=True):
            if a["href"].endswith(".pdf"):
                out.append(urljoin(PASTPAPERS_CO_BASE, a["href"]))
    if not out:
        trace.append(
            f"{url} -----> HTTP 200, 0 pdf links, page length {len(r.text)} chars"
        )
    else:
        trace.append(f"{url} -----> HTTP 200, {len(out)} pdf links")
    return out


_slug_cache = {}


def _discover_slug(code, level, trace):
    key = (code, level)
    if key in _slug_cache:
        return _slug_cache[key]
    slug = None
    try:
        r = requests.get(f"{PASTPAPERS_CO_BASE}/caie/{level}", headers=HEADERS, timeout=30)
        if r.status_code == 200:
            for a in BeautifulSoup(r.text, "html.parser").find_all("a", href=True):
                m = re.search(rf"/caie/{re.escape(level)}/([^/?#]*-{code})/?$", a["href"])
                if m:
                    slug = m.group(1)
                    break
    except Exception as e:
        trace.append(f"slug discovery EXCEPTION {e}")
    _slug_cache[key] = slug
    return slug


def get_session_files(code, year, season):
    key = (code, year, season)
    if key in _cache:
        return _cache[key]
    if _fail_until.get(key, 0) > time.time():
        return {}
    trace = []
    if code not in PASTPAPERS_CO_SUBJECTS:
        trace.append(f"code {code} not in PASTPAPERS_CO_SUBJECTS")
        _cache[key] = {}
        _diagnose(key, trace)
        return {}
    level, slug = PASTPAPERS_CO_SUBJECTS[code]
    base = f"{PASTPAPERS_CO_BASE}/caie/{level}/{slug}"
    links = []
    transient = False
    for folder in _session_folders(base, year, season):
        got = _fetch_links(folder, trace)
        if got is None:
            transient = True
        elif got:
            links = got
            break
    if not links and transient:
        _fail_until[key] = time.time() + 60
        _diagnose(key, trace)
        return {}
    if not links:
        found = _discover_slug(code, level, trace)
        if found and found != slug:
            base = f"{PASTPAPERS_CO_BASE}/caie/{level}/{found}"
            for folder in _session_folders(base, year, season):
                links = _fetch_links(folder, trace) or []
                if links:
                    break
    by_name = {}
    for link in links:
        raw = unquote(link.split("?")[0].split("/")[-1])
        url = _to_download_url(link)
        by_name[raw] = url
        norm = _normalize_name(raw, code)
        if norm:
            by_name.setdefault(norm, url)
    _cache[key] = by_name
    _diagnose(key, trace, by_name)
    return by_name


def _diagnose(key, trace, by_name=None):
    if key in _diagnosed:
        return
    _diagnosed.add(key)
    for line in trace:
        print(f"  [pastpapers.co probe] {line}", file=sys.stderr)
    if by_name:
        sample = sorted(by_name.keys())
        print(
            f"  [pastpapers.co probe] sample filenames found: {sample[:8]}",
            file=sys.stderr,
        )
        qp_ms = [n for n in sample if "_qp_" in n or "_ms_" in n]
        print(
            f"  [pastpapers.co probe] {len(qp_ms)}/{len(sample)} are qp/ms files: {qp_ms[:10]}",
            file=sys.stderr,
        )


def find_file(code, year, season, filename):
    files = get_session_files(code, year, season)
    if files:
        return files.get(filename)
    if code not in PASTPAPERS_CO_SUBJECTS:
        return None
    level, slug = PASTPAPERS_CO_SUBJECTS[code]
    folder = _session_folders(f"caie/{level}/{slug}", year, season)[0]
    return f"{PASTPAPERS_CO_BASE}/api/file/{folder}/{filename}?download=1"
