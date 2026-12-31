BASE = "https://pastpapers.papacambridge.com"
DELAY = 3
MAX_WORKERS = 6

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
    "Accept-Encoding": "gzip, deflate",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
}

WANT = {"ms","qp", "in", "i2", "in1", "in2"}
# "in", "i2", "in1", "in2" (for 0460 inserts)
# "qp", "ms"

# Sessions to skip completely for every subject (year, season)
# season codes: "m" = March, "s" = May/June, "w" = Oct/Nov
# Example: skip 2026 Oct/Nov for all subjects until papers are released (remove it later when u want to fetch them)
SESSION_TO_SKIP_FOR_ALL_SUBJECTS = [
    (2026, "w"),
    # (2027, "m"),
]
