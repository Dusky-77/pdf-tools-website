import re

from ..config.naming_modes import KIND_PATTERN



def _parse_name(name):
    m = re.match(rf"(\d{{4}})_([swm])(\d{{2}})_({KIND_PATTERN})(?:_(\d+))?\.pdf", name, re.I)
    if not m:
        return None
    c, season, yy, kind, paper = m.groups()
    return c, season, 2000 + int(yy), kind, paper
