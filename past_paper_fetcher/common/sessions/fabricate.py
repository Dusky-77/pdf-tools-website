from ..config.session_variants import SESSION_VARIANTS
from ..config.settings import WANT
from .rules import ISLAMIYAT, MARCH_COMPONENTS, PAKISTAN_STUDIES, islamiyat_papers, pakistan_papers


def _fabricate(code, season, expected_yy, papers):
    pdfs = _fabricate_base(code, season, expected_yy, papers)
    if code == "0460":
        extra = []
        if season == "m":
            extra += [("in", "12"), ("in", "22"), ("in", "42"), ("i2", "22")]
        else:
            extra += [("in", f"{p}{v}") for p in (1, 2, 4) for v in (1, 2, 3)]
            extra += [("i2", f"2{v}") for v in (1, 2, 3)]
        for kind, var in extra:
            fname = f"{code}_{season}{expected_yy}_{kind}_{var}.pdf"
            pdfs.append((fname, f"https://dummy/{fname}"))
    return list(dict.fromkeys(pdfs))


def _fabricate_base(code, season, expected_yy, papers):
    yy = int(expected_yy)
    if code in ("0620", "0625", "0610") and yy < 16:
        papers = [p for p in papers if p != 4]
    if code == "5090":
        if yy < 23:
            papers = [p for p in papers if p in (1, 2, 3, 6)]
        else:
            papers = [p for p in papers if p in (1, 2, 3, 4)]
    pdfs = []
    kinds = [k for k in WANT if k in ("qp", "ms")]
    if code in ISLAMIYAT:
        for kind in kinds:
            for pn in islamiyat_papers(yy):
                fname = f"{code}_{season}{expected_yy}_{kind}_{pn}.pdf"
                pdfs.append((fname, f"https://dummy/{fname}"))
        if "er" in WANT:
            fname = f"{code}_{season}{expected_yy}_er.pdf"
            pdfs.append((fname, f"https://dummy/{fname}"))
        return list(dict.fromkeys(pdfs))
    if code in PAKISTAN_STUDIES:
        for kind in kinds:
            for pn in pakistan_papers(yy):
                fname = f"{code}_{season}{expected_yy}_{kind}_{pn}.pdf"
                pdfs.append((fname, f"https://dummy/{fname}"))
        if "er" in WANT:
            fname = f"{code}_{season}{expected_yy}_er.pdf"
            pdfs.append((fname, f"https://dummy/{fname}"))
        # Inserts for Pakistan Studies (0448 / 2059)
        # Common patterns: in_01 / in_02 and older in_1 / in_2
        if "in" in WANT or "in1" in WANT or "in2" in WANT:
            for pn in ("01", "02", "1", "2"):
                fname = f"{code}_{season}{expected_yy}_in_{pn}.pdf"
                pdfs.append((fname, f"https://dummy/{fname}"))
        return list(dict.fromkeys(pdfs))
    if season == "m" and code in MARCH_COMPONENTS:
        allowed = {str(p) for p in papers}
        for kind in kinds:
            for comp in MARCH_COMPONENTS[code]:
                if comp[0] in allowed:
                    fname = f"{code}_{season}{expected_yy}_{kind}_{comp}.pdf"
                    pdfs.append((fname, f"https://dummy/{fname}"))
        return list(dict.fromkeys(pdfs))
    for p in papers:
        for kind in kinds:
            variants = SESSION_VARIANTS.get(code, {}).get(season, (2,) if season == "m" else (1, 2, 3))
            for v in variants:
                fname = f"{code}_{season}{expected_yy}_{kind}_{p}{v}.pdf"
                pdfs.append((fname, f"https://dummy/{fname}"))
            if yy <= 11:
                fname = f"{code}_{season}{expected_yy}_{kind}_{p}.pdf"
                pdfs.append((fname, f"https://dummy/{fname}"))
    if "er" in WANT:
        fname = f"{code}_{season}{expected_yy}_er.pdf"
        pdfs.append((fname, f"https://dummy/{fname}"))
    return list(dict.fromkeys(pdfs))
