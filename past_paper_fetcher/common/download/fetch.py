import sys

from ..config.settings import HEADERS
from ..net.http import get as http_get



def _try_url(url, path, label="", referer=None, status_out=None):
    headers = dict(HEADERS)
    headers["Accept"] = "application/pdf,*/*;q=0.8"
    if referer:
        headers["Referer"] = referer
    try:
        r = http_get(url, attempts=3, headers=headers, timeout=60)
    except Exception as e:
        if label:
            print(f"    [{label}] {url} -> EXCEPTION {e}", file=sys.stderr)
        return False
    if status_out is not None:
        status_out.append(r.status_code)
    if r.status_code != 200:
        if label:
            print(f"    [{label}] {url} -> HTTP {r.status_code}", file=sys.stderr)
        return False
    data = r.content
    if len(data) >= 2000 and data.startswith(b"%PDF"):
        path.write_bytes(data)
        return True
    if label:
        print(
            f"    [{label}] {url} -> HTTP 200 but not a valid PDF "
            f"({len(data)} bytes, starts with {data[:20]!r})",
            file=sys.stderr,
        )
    return False
