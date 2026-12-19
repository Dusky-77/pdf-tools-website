#https://cambridgeassistant.com/api/public/yearly/local_pdf/{LEVEL}/{CODE}/Theory/{filename}

from __future__ import annotations

import re
from typing import Optional

from ..config.settings import HEADERS

CA_BASE = "https://cambridgeassistant.com"
CA_API = f"{CA_BASE}/api/public/yearly/local_pdf"

_LEVEL_MAP = {
    "0610": "IGCSE", "0620": "IGCSE", "0625": "IGCSE", "0580": "IGCSE",
    "0606": "IGCSE", "0478": "IGCSE", "0452": "IGCSE", "0455": "IGCSE",
    "0417": "IGCSE", "0450": "IGCSE", "0493": "IGCSE", "0680": "IGCSE",
    "0460": "IGCSE", "0495": "IGCSE", "0264": "IGCSE", "0448": "IGCSE",

    "5090": "O-Level", "5070": "O-Level", "5054": "O-Level", "4024": "O-Level",
    "4037": "O-Level", "2210": "O-Level", "7707": "O-Level", "2281": "O-Level",
    "7115": "O-Level", "2058": "O-Level", "5014": "O-Level", "2217": "O-Level",
    "2251": "O-Level", "7081": "O-Level", "2059": "O-Level",

    "9700": "A-Level", "9701": "A-Level", "9702": "A-Level", "9709": "A-Level",
    "9231": "A-Level", "9618": "A-Level", "9706": "A-Level", "9708": "A-Level",
    "9609": "A-Level", "9626": "A-Level", "9696": "A-Level", "9699": "A-Level",
    "9990": "A-Level",
}


def find_file(code: str, year: int, season: str, filename: str) -> Optional[str]:
    """
    Return the direct public API URL for a Cambridge filename, or None, if we do not know how to map this subject.
    """
    level = _LEVEL_MAP.get(code)
    if not level:
        return None
    # Theory is the folder used for QP/MS on the site for the subjects we support
    return f"{CA_API}/{level}/{code}/Theory/{filename}"


def build_referer(code: str, year: int, season: str, paper: Optional[str] = None) -> str:
    """Build a page Referer that the API accepts."""
    level = _LEVEL_MAP.get(code, "IGCSE").lower()
    season_slug = {
        "s": "may-june",
        "w": "october-november",
        "m": "february-march",
    }.get(season, "may-june")
    # Subject slug is approximate and a top-level or year page is enough for the API
    return f"{CA_BASE}/yearlypastpapers/{level}/environmental-management-{code}/{year}/{season_slug}"
