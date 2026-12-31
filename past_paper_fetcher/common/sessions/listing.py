from ..config.settings import BASE, SESSION_TO_SKIP_FOR_ALL_SUBJECTS
from .rules import MARCH_FIRST_YEAR, NO_MARCH, PST_0448_WINTER, PST_0448_WINTER_FROM


def get_sessions(subject_path, extra_sessions=None, year_from=None, year_to=None, code=None):
    yf = year_from if year_from is not None else 2010
    yt = year_to if year_to is not None else 2026

    skip = {(int(y), s.lower()) for y, s in SESSION_TO_SKIP_FOR_ALL_SUBJECTS}

    sessions = []
    seen = set()

    for year in range(yf, yt + 1):
        candidates = [
            (f"{year}-May-June", "may-june", "s"),
            (f"{year}-Oct-Nov", "oct-nov", "w"),
        ]
        # March series became common for most subjects from ~2016 onward
        if year >= MARCH_FIRST_YEAR and code not in NO_MARCH:
            candidates.insert(0, (f"{year}-March", "march", "m"))

        if code == "0448" and year < PST_0448_WINTER_FROM and year not in PST_0448_WINTER:
            candidates = [c for c in candidates if c[2] != "w"]

        for name, slug, season in candidates:
            if (year, season) in skip:
                continue
            full = f"{BASE}/papers/caie/{subject_path}-{year}-{slug}"
            if full in seen:
                continue
            seen.add(full)
            sessions.append((name, full))

    if extra_sessions:
        for name, full in extra_sessions:
            at = next((i for i, (n, _) in enumerate(sessions) if n == name), None)
            if at is not None:
                sessions[at] = (name, full)
                seen.add(full)
            elif full not in seen and not (year_from and year_to and not year_from <= int(name[:4]) <= year_to):
                # Also respect skip list for extra sessions when year/season can be parsed
                y = None
                season = None
                for part in name.replace("_", "-").split("-"):
                    if part.isdigit() and len(part) == 4:
                        y = int(part)
                    low = part.lower()
                    if low in ("march", "mar"):
                        season = "m"
                    elif low in ("may", "june", "jun"):
                        season = "s"
                    elif low in ("oct", "nov", "october", "november"):
                        season = "w"
                if y is not None and season is not None and (y, season) in skip:
                    continue
                sessions.append((name, full))
                seen.add(full)

    return sessions
