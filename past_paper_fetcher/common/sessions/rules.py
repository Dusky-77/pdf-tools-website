import re

OLEVEL_CODES = {
    "2058",
    "2059",
    "2210",
    "2217",
    "2251",
    "2281",
    "4024",
    "4037",
    "5014",
    "5054",
    "5070",
    "5090",
    "7081",
    "7115",
    "7707",
}
NO_MARCH = {"0493", "0448", "9696"} | OLEVEL_CODES
MARCH_COMPONENTS = {
    "0417": ["12", "21", "31"],
    "0450": ["12", "22"],
    "0452": ["12", "22"],
    "0455": ["12", "22"],
    "0460": ["12", "22", "42"],
    "0478": ["12", "22"],
    "0580": ["12", "22", "32", "42"],
    "0606": ["12", "22"],
    "0610": ["12", "22", "32", "42", "52", "62"],
    "0620": ["12", "22", "32", "42", "52", "62"],
    "0625": ["12", "22", "32", "42", "52", "62"],
    "0680": ["12", "22"],
    "9609": ["12", "22", "32", "42"],
    "9626": ["02", "04", "12", "32"],
    "9699": ["12", "22", "32", "42"],
    "9700": ["12", "22", "33", "42", "52"],
    "9701": ["12", "22", "33", "42", "52"],
    "9702": ["12", "22", "33", "42", "52"],
    "9706": ["12", "22", "32", "42"],
    "9708": ["12", "22", "32", "42"],
    "9709": ["12", "22", "32", "42", "52", "62"],
    "9990": ["12", "22", "32", "42"],
}
MARCH_FIRST_YEAR = 2015
ISLAMIYAT = {"0493", "2058"}
PAKISTAN_STUDIES = {"0448", "2059"}


def islamiyat_papers(yy):
    if yy <= 10:
        return ["1", "2"]
    if yy <= 12:
        return ["1", "2", "11", "12", "21", "22"]
    if yy == 13:
        return ["1", "2", "11", "12", "21", "22", "41", "42"]
    return ["11", "12", "21", "22"]


PST_0448_WINTER = {2013, 2020}
PST_0448_WINTER_FROM = 2028
PST_RESITS = {("0448", "s", 13), ("2059", "s", 13)}
PST_UNAVAILABLE = {
    ("0448", "s", 10): {("in", 2)},
    ("0448", "s", 12): {("ms", 2)},
    ("0448", "w", 13): {("in", 1), ("in", 2), ("qp", 2)},
}


def pakistan_components(code, season, yy, kind):
    if kind == "in":
        papers = [1, 2] if yy >= 15 else [2]
    else:
        papers = [1, 2]
    gone = PST_UNAVAILABLE.get((code, season, yy), set())
    out = [f"{p}" if kind == "ms" or yy <= 15 else f"0{p}" for p in papers if (kind, p) not in gone]
    if (code, season, yy) in PST_RESITS:
        out += ["42"] if kind == "in" else ["41", "42"]
    return out


def pakistan_aliases(name):
    m = re.fullmatch(r"(\d{4}_[swm]\d{2}_(?:qp|ms|in)_)0?([12])\.pdf", name)
    if m:
        stem, p = m.groups()
        out = [name, f"{stem}{p}.pdf", f"{stem}0{p}.pdf"]
        if "_s13_ms_" in name:
            out += [f"{stem}{p}_final.pdf", f"{stem}{p}_.pdf"]
        if name.startswith("0448_s12_in_"):
            out.append("0448_s12_qp_02insert.pdf")
        return list(dict.fromkeys(out))
    if name == "0448_s13_qp_41.pdf":
        return [name, "0448_s13_qp_41[1].pdf"]
    return [name]
