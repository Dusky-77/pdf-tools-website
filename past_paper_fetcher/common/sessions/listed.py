import re

from ..config.settings import WANT
from ..sources.bestexamhelp import get_session_files as beh_files
from ..sources.pastpapers_co import get_session_files as ppco_files
from ..sources.xtremepapers import get_all_files as xtreme_files



def _listed(source, code, year, season, yy):
    if source == "bestexamhelp":
        files = beh_files(code, year, season)
    elif source == "pastpapers.co":
        files = ppco_files(code, year, season)
    elif source == "xtremepapers":
        files = xtreme_files(code)
    else:
        return {}
    from ..config.naming_modes import KIND_PATTERN

    tag = f"{code}_{season}{yy}_"
    out = {}
    for n in files:
        m = re.fullmatch(
            rf"\d{{4}}_[swm]\d{{2}}_({KIND_PATTERN})(?:_\d+)?\.pdf", n, re.I
        )
        if n.startswith(tag) and m and m.group(1).lower() in WANT:
            out[n] = f"https://dummy/{n}"
    return out
