from ..config.session_variants import SESSION_VARIANTS
from ..download.downloader import download_one
from ..files.naming import output_name
from .rules import PAKISTAN_STUDIES



def _probe_exists(code, season, yy, papers, folder, naming):
    """Check whether this session exists on any source.

    Always fethces QP filenames even when WANT is ER-only otherwise an ER-only run sees empty fabricate-QP list, fetch fails, and the whole session is
    skipped before dynamic is ever tried for the ER.
    """
    # Build QP candidates independent of current WANT
    variants = SESSION_VARIANTS.get(code, {}).get(season, (2,) if season == "m" else (1, 2, 3))
    cands = []
    for p in list(papers)[:2]:
        for v in variants[:2]:
            cands.append(f"{code}_{season}{yy}_qp_{p}{v}.pdf")
    cands = cands[:4]
    if code in PAKISTAN_STUDIES:
        cands = [f"{code}_{season}{yy}_qp_01.pdf", f"{code}_{season}{yy}_qp_02.pdf"]
    for n in cands:
        if download_one(n, f"https://dummy/{n}", folder, code, None, naming).startswith("get"):
            return True
    return False


def session_already_done(folder, pdfs, naming, exact):
    #Return True only if every file we intend to fetch is already present.
    if not folder.exists():
        return False
    if not pdfs:
        return False
    for n, _ in pdfs:
        p = folder / output_name(n, naming)
        if not (p.exists() and p.stat().st_size > 2000):
            return False
    return True
