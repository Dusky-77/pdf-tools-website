import ipaddress
import socket
import threading
import time
from urllib.parse import urljoin, urlparse

import requests

TRANSIENT = {429, 500, 502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527}
_local = threading.local()

# Web hardening: the fetcher runs on a public server, so every URL it follows
# (including redirects) must stay on the public internet. The original CLI
# trusts its hard-coded sources; here a hostile/compromised listing page could
# otherwise point the server at localhost or private metadata addresses.
_MAX_REDIRECTS = 6


def is_transient(status):
    return status in TRANSIENT


def _session():
    if not hasattr(_local, "session"):
        _local.session = requests.Session()
    return _local.session


def _ensure_public_url(url):
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError(f"blocked URL scheme: {parsed.scheme!r}")
    host = parsed.hostname
    if not host:
        raise ValueError("blocked URL without host")
    port = parsed.port or (443 if parsed.scheme == "https" else 80)
    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except socket.gaierror as exc:
        raise requests.ConnectionError(f"DNS lookup failed for {host}: {exc}") from exc
    if not infos:
        raise requests.ConnectionError(f"DNS lookup returned no addresses for {host}")
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%", 1)[0])
        if not ip.is_global or ip.is_multicast:
            raise ValueError(f"blocked non-public address for {host}")


def _request_following_public_redirects(url, **kwargs):
    current = url
    for _ in range(_MAX_REDIRECTS + 1):
        _ensure_public_url(current)
        r = _session().get(current, allow_redirects=False, **kwargs)
        location = r.headers.get("location") if r.status_code in (301, 302, 303, 307, 308) else None
        if not location:
            return r
        current = urljoin(current, location)
    raise requests.TooManyRedirects(f"Too many redirects for {url}", response=None)


def get(url, attempts=3, **kwargs):
    last = None
    for i in range(attempts):
        try:
            r = _request_following_public_redirects(url, **kwargs)
        except ValueError:
            # Policy blocks are deterministic; retrying cannot help.
            raise
        except Exception as e:
            last = e
            if i < attempts - 1:
                time.sleep(2 * (i + 1))
            continue
        if r.status_code in TRANSIENT and i < attempts - 1:
            time.sleep(2 * (i + 1))
            continue
        return r
    raise last
