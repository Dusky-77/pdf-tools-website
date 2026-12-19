import threading


SOURCES = (
    "bestexamhelp",
    "xtremepapers",
    "dynamic",
    "pastpapers.co",
    "cambridgeassistant",
    "primary",
)


_stats = {}
_stats_lock = threading.Lock()


def reset_stats():
    with _stats_lock:
        _stats.clear()


def _record(src):
    with _stats_lock:
        _stats[src] = _stats.get(src, 0) + 1


def stats_report():
    lines = ["Files fetched:"]
    total = 0
    for i, src in enumerate((s for s in SOURCES if _stats.get(s)), 1):
        lines.append(f"{i}. {src}: {_stats[src]} files")
        total += _stats[src]
    if total == 0:
        lines.append("none")
    else:
        lines.append(f"total: {total} files")
    return "\n".join(lines)
