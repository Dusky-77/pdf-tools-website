import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed

from ..config.settings import MAX_WORKERS, WANT
from ..download.downloader import download_one
from ..files.naming import output_name
from ..sources.papacambridge import get_pdfs
from ..sources.xtremepapers import has_later_session
from .checks import _probe_exists, session_already_done
from .fabricate import _fabricate
from .listed import _listed
from .rules import MARCH_COMPONENTS, PAKISTAN_STUDIES



def process_session(name, surl, code, year_from, year_to, dry_run, out_dir, papers, only_source=None, naming="technical", flat=False):
    y = re.search(r"20\d{2}", name or surl)
    if not y:
        return
    year = int(y.group())
    if not (year_from <= year <= year_to):
        return
    folder = out_dir if flat else (out_dir / name.replace(" ", "_"))
    expected_season = (
        "w" if "oct" in name.lower() or "nov" in name.lower()
        else "m" if "mar" in name.lower() else "s"
    )
    expected_yy = f"{year % 100:02d}"
    if only_source and only_source != "primary":
        listed = _listed(only_source, code, year, expected_season, expected_yy)
        if listed:
            pdfs = sorted(listed.items())
            if "er" in WANT:
                er_name = f"{code}_{expected_season}{expected_yy}_er.pdf"
                if not any(n.lower() == er_name for n, _ in pdfs):
                    pdfs = sorted(dict(pdfs + [(er_name, f"https://dummy/{er_name}")]).items())
            exact = True
        else:
            pdfs = _fabricate(code, expected_season, expected_yy, papers)
            exact = False
    else:
        listed = {}
        for src in ("bestexamhelp", "xtremepapers", "pastpapers.co"):
            for n, u in _listed(src, code, year, expected_season, expected_yy).items():
                listed.setdefault(n, u)
        if len(listed) < 4:
            for n, u in get_pdfs(surl, code):
                if f"_{expected_season}{expected_yy}_" in n:
                    listed.setdefault(n, u)
        if not listed and not dry_run:
            """When WANT is ER-only, listings are often empty even for real sessions
            (sources list QP/MS, not ER). Never skip those and always fabricate the ER name and let multi-source download (dynamic) try.
            """
            er_only = WANT and set(WANT) <= {"er"}
            doubtful = (expected_season == "m" and code not in MARCH_COMPONENTS) or has_later_session(
                code, expected_yy, expected_season
            )
            if doubtful and not er_only:
                folder.mkdir(exist_ok=True)
                if not _probe_exists(code, expected_season, expected_yy, papers, folder, naming):
                    print(
                        f"{name}: not found on any source "
                        f"(listings empty, probe files missing everywhere), skipping"
                    )
                    return
        exact = len(listed) >= 4
        if exact:
            pdfs = sorted(listed.items())
            # Listings from bestexamhelp/xtreme/pastpapers.co almost never
            # include examiner reports. When the user only (or also) wants ER,
            # always inject the standard ER filename so multi-source download
            # (especially dynamicpapers) still runs for it.
            if "er" in WANT:
                er_name = f"{code}_{expected_season}{expected_yy}_er.pdf"
                if not any(n.lower() == er_name for n, _ in pdfs):
                    pdfs = sorted(dict(pdfs + [(er_name, f"https://dummy/{er_name}")]).items())
        else:
            print(f"{name}: no source listed this session – generating standard filenames for multi-source fetch")
            merged = dict(listed)
            for n, u in _fabricate(code, expected_season, expected_yy, papers):
                merged.setdefault(n, u)
            pdfs = sorted(merged.items())
    if code in PAKISTAN_STUDIES:
        unique = {}
        for n, u in pdfs + _fabricate(code, expected_season, expected_yy, papers):
            if "insert" in n:
                continue
            m = re.search(r"_(qp|ms|in)_(\d+)", n)
            unique.setdefault((m.group(1), int(m.group(2))) if m else n, (re.sub(r"(_\d+)_(?:final)?(?=\.pdf)", r"\1", n), u))
        pdfs = sorted(unique.values())
    if not pdfs:
        print(f"{name}: no pdfs")
        return
    if (not flat) and session_already_done(folder, pdfs, naming, exact) and not dry_run:
        print(f"{name}: already done, skip")
        return
    src_note = f" [{only_source}]" if only_source else ""
    print(f"\n=== {name} ({len(pdfs)} files){src_note} ===")
    folder.mkdir(exist_ok=True)
    if dry_run:
        for pname, _ in pdfs:
            print(f"would get {output_name(pname, naming)}")
        return
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        futures = {
            ex.submit(download_one, n, u, folder, code, only_source, naming): n
            for n, u in pdfs
        }
        results = [fut.result() for fut in as_completed(futures)]
    bad = [r for r in results if r.startswith("bad")]
    if bad:
        print(f"{name}: retrying {len(bad)} missing file(s) after a short pause")
        time.sleep(5)
        urls = dict(pdfs)
        by_save = {output_name(n, naming): n for n, _ in pdfs}
        for r in bad:
            n = by_save.get(r[3:].strip().split(" (")[0])
            if n:
                results[results.index(r)] = download_one(n, urls[n], folder, code, only_source, naming)
    for r in sorted(results):
        print(r)
    bad = [r for r in results if r.startswith("bad")]
    if bad:
        bad_names = [r[3:].strip() for r in bad]
        print(f"{name}: {len(bad)}/{len(results)} missing -> {bad_names}")
        with open(out_dir / "missing.log", "a") as f:
            for n in bad_names:
                f.write(f"[{code}] {name}: {n}\n")
