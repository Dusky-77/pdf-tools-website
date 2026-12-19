import re
from urllib.parse import unquote, urljoin

from bs4 import BeautifulSoup

from ..config.settings import BASE, HEADERS, WANT
from ..net.http import get as http_get

_SLUGS = {
    "may-june": ("may-june", "jun", "may-jun", "june", "may"),
    "oct-nov": ("oct-nov", "nov", "october-november", "oct"),
    "march": ("march", "feb-mar", "mar", "february-march"),
}
_URL = re.compile(r"^(.*-\d{4}-)(may-june|oct-nov|march)$")
_UPLOAD = "directories/CAIE/CAIE-pastpapers/upload/"
_VIEWER = re.compile(r"viewer/caie/.*?-(\d{4})-([swm])(\d{2})-(qp|ms|er|in|i2|in1|in2)(?:-(\d+))?-pdf$", re.I)
_cache = {}


def _candidates(session_url):
    m = _URL.match(session_url)
    if not m:
        return [session_url]
    return [m.group(1) + s for s in _SLUGS[m.group(2)]]


def _parse_page(html, code):
    soup = BeautifulSoup(html, "html.parser")
    pdfs = []
    for a in soup.find_all("a", href=True):
        href = unquote(a["href"].strip())
        full = None
        if _UPLOAD in href and href.lower().endswith(".pdf"):
            m = re.search(r"files=(https?://[^&]+\.pdf)", href, re.I)
            full = m.group(1) if m else (href if href.startswith("http") else urljoin(BASE, href))
        else:
            v = _VIEWER.search(href)
            if v and v.group(1) == code:
                _, s, yy, kind, paper = v.groups()
                name = f"{code}_{s}{yy}_{kind}" + (f"_{paper}" if paper else "") + ".pdf"
                full = f"{BASE}/{_UPLOAD}{name}"
        if not full:
            continue
        name = full.split("/")[-1]
        parts = name.split("_")
        if name.startswith(code) and len(parts) >= 3 and parts[2].split(".")[0] in WANT:
            pdfs.append((name, full))
    return list(dict.fromkeys(pdfs))


def get_pdfs(session_url, code):
    key = (session_url, code)
    if key in _cache:
        return _cache[key]
    found = []
    for url in _candidates(session_url):
        try:
            r = http_get(url, attempts=2, headers=HEADERS, timeout=30)
        except Exception:
            continue
        if r.status_code != 200:
            continue
        found = _parse_page(r.text, code)
        if found:
            break
    _cache[key] = found
    return found
