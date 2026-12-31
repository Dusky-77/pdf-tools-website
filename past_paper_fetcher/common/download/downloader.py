import os
import re
import sys
import time
from datetime import date
from urllib.parse import quote

from ..config.settings import BASE, DELAY, HEADERS
from ..config.subjects_bestexamhelp import BESTEXAMHELP_SUBJECTS
from ..config.urls import DYNAMICOPERS_BASE
from ..files.naming import output_name
from ..net.http import get as http_get
from ..sessions.rules import PAKISTAN_STUDIES, pakistan_aliases
from ..sources.bestexamhelp import find_file as beh_find
from ..sources.cambridgeassistant import find_file as ca_find
from ..sources.pastpapers_co import find_file as ppco_find
from ..sources.xtremepapers import find_file as xtreme_find
from .dynamic import _dynamic_is_dead, _dynamic_long_names, _record_dynamic_failure, _record_dynamic_success
from .fetch import _try_url
from .parse import _parse_name
from .stats import SOURCES, _record



_UNSAFE_NAME_CHARS = re.compile(r'[\x00-\x1f<>:"/\\|?*]')


def _safe_save_name(name):
    """Web hardening: never let a source-supplied name escape its folder."""
    if not isinstance(name, str):
        return None
    name = name.strip()
    if (
        not name
        or not name.lower().endswith(".pdf")
        or name.startswith(".")
        or os.path.basename(name) != name
        or ".." in name
        or _UNSAFE_NAME_CHARS.search(name)
    ):
        return None
    # Windows reserved device names (CON.pdf, NUL.pdf, ...)
    if name.split(".", 1)[0].upper() in {
        "CON", "PRN", "AUX", "NUL",
        *(f"COM{i}" for i in range(1, 10)),
        *(f"LPT{i}" for i in range(1, 10)),
    }:
        return None
    return name


def download_one(name, url, folder, code, only_source=None, naming="technical"):
    save_name = output_name(name, naming)
    if _safe_save_name(save_name) is None or _safe_save_name(name) is None:
        return "bad  unsafe filename rejected"
    names = pakistan_aliases(name) if code in PAKISTAN_STUDIES else [name]
    result = f"bad  {save_name}"
    for alias in names:
        result = _download_as(
            alias,
            url if alias == name else "",
            save_name,
            folder,
            code,
            only_source,
            naming,
        )
        if not result.startswith("bad"):
            break
    return result


def _download_as(name, url, save_name, folder, code, only_source, naming):
    path = folder / save_name
    if path.exists() and path.stat().st_size > 2000:
        return f"skip {save_name}"

    parsed = _parse_name(name)

    def try_bestexamhelp():
        if not parsed:
            return False
        c, season, year, _, _ = parsed
        # Subject not hosted on bestexamhelp at all so skip silently
        if c not in BESTEXAMHELP_SUBJECTS:
            return False
        real = beh_find(c, year, season, name)
        if real is None:
            # Session may simply not exist for early years; stay quiet
            return False
        return _try_url(
            real, path, "bestexamhelp", referer="https://bestexamhelp.com/"
        )

    def try_ppco():
        if not parsed:
            return False
        c, season, year, _, _ = parsed
        real = ppco_find(c, year, season, name)
        if real is None:
            print(
                f"    [pastpapers.co] {name} -> not found in session listing",
                file=sys.stderr,
            )
            return False
        if _try_url(real, path, "pastpapers.co", referer="https://pastpapers.co/"):
            return True
        direct = real.split("?")[0].replace("/api/file/", "/", 1)
        if direct != real:
            return _try_url(direct, path, "pastpapers.co", referer="https://pastpapers.co/")
        return False

    def try_xtreme():
        real = xtreme_find(code, name)
        if real is None:
            print(
                f"    [xtremepapers] {name} -> not found in subject listing",
                file=sys.stderr,
            )
            return False
        return _try_url(
            real, path, "xtremepapers", referer="https://papers.xtremepape.rs/"
        )

    def try_dynamic():
        if _dynamic_is_dead():
            return False
        status = []
        # 1) Classic short name on the legacy 2015/09 root (covers most files)
        url = f"{DYNAMICOPERS_BASE}/{name}?dl=1"
        if _try_url(url, path, "dynamic", status_out=status):
            _record_dynamic_success()
            return True

        if not parsed:
            if status and status[0] not in (404, 410):
                _record_dynamic_failure()
            return False

        c, season, year, kind, paper = parsed
        long_names = _dynamic_long_names(c, season, year, kind.lower(), paper)

        # 2) Long names on the legacy root
        for long_name in long_names:
            long_url = f"{DYNAMICOPERS_BASE}/{quote(long_name)}.pdf?dl=1"
            if _try_url(long_url, path, "dynamic", status_out=status):
                _record_dynamic_success()
                return True

        # 3) Recent years only: year/month upload folders (2025+)
        #    Newer dynamicpapers uploads under /uploads/YYYY/MM/
        if year >= 2025:
            first = (year, {"m": 3, "s": 6, "w": 10}[season.lower()])
            today = date.today()
            for y in (year, year + 1):
                for mo in ("11", "10", "09", "12", "08", "07", "06"):
                    if not first <= (y, int(mo)) <= (today.year, today.month):
                        continue
                    base = f"https://dynamicpapers.com/wp-content/uploads/{y}/{mo}"
                    if _try_url(f"{base}/{name}?dl=1", path, "dynamic", status_out=status):
                        _record_dynamic_success()
                        return True
                    for long_name in long_names:
                        if _try_url(
                            f"{base}/{quote(long_name)}.pdf?dl=1",
                            path,
                            "dynamic",
                            status_out=status,
                        ):
                            _record_dynamic_success()
                            return True

        if status and status[0] not in (404, 410):
            # Only real errors (5xx, connection, etc.) trigger cooldown
            # Missing files (404) are normal for older/non-existent ERs and must not disable dynamic for the rest of the run.
            _record_dynamic_failure()
        return False

    def try_cambridgeassistant():
        if not parsed:
            return False
        c, season, year, _, _ = parsed
        real = ca_find(c, year, season, name)
        if real is None:
            return False
        headers = dict(HEADERS)
        headers.update(
            {
                "Accept": "application/pdf,*/*;q=0.8",
                "Origin": "https://cambridgeassistant.com",
                "Referer": "https://cambridgeassistant.com/",
            }
        )
        try:
            r = http_get(real, attempts=2, headers=headers, timeout=60)
        except Exception as e:
            print(f"    [cambridgeassistant] {name} -> EXCEPTION {e}", file=sys.stderr)
            return False
        if r.status_code != 200:
            print(
                f"    [cambridgeassistant] {name} -> HTTP {r.status_code}",
                file=sys.stderr,
            )
            return False
        data = r.content
        if len(data) >= 2000 and data.startswith(b"%PDF"):
            path.write_bytes(data)
            return True
        print(
            f"    [cambridgeassistant] {name} -> HTTP 200 but not a valid PDF "
            f"({len(data)} bytes, starts with {data[:20]!r})",
            file=sys.stderr,
        )
        return False

    def try_primary():
        if url and not url.startswith("https://dummy/"):
            if _try_url(url, path, "primary"):
                return True
        direct = f"{BASE}/directories/CAIE/CAIE-pastpapers/upload/{name}"
        return _try_url(direct, path, "primary")

    order = {
        "bestexamhelp": try_bestexamhelp,
        "pastpapers.co": try_ppco,
        "xtremepapers": try_xtreme,
        "dynamic": try_dynamic,
        "cambridgeassistant": try_cambridgeassistant,
        "primary": try_primary,
    }

    if only_source:
        if only_source not in order:
            return f"bad  {save_name} (unknown source {only_source})"
        if order[only_source]():
            _record(only_source)
            time.sleep(DELAY)
            return f"get  {save_name} ({only_source})"
        return f"bad  {save_name}"

    # Examiner reports for recent years almost only on dynamicpapers
    # Try it first for ER so we dont waste time on sources that never list them.
    is_er = parsed is not None and str(parsed[3]).lower() == "er"
    src_order = (
        ("dynamic",) + tuple(s for s in SOURCES if s != "dynamic")
        if is_er
        else SOURCES
    )

    for src in src_order:
        if order[src]():
            _record(src)
            time.sleep(DELAY)
            label = "" if src == "bestexamhelp" else f" ({src})"
            return f"get  {save_name}{label}"
    return f"bad  {save_name}"
