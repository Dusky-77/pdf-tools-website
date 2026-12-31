#!/usr/bin/env python3
"""Web bridge for the Past Paper Fetcher.

This script is the only glue between the Next.js API route
(src/app/api/past-papers/session/route.ts) and the copied fetcher package in
``past_paper_fetcher/``. It does not reimplement or alter the fetching rules:

  * the subject modules are imported unchanged and their ``run_subject`` calls
    are captured through a tiny shim, so paper ranges, extra session URLs,
    March/O-Level rules and the 0450 -> 0264 / 7115 -> 7081 business migration
    all come straight from the original subject files;
  * sessions are resolved by the original ``get_sessions`` and processed by the
    original ``process_session`` (same fallback chain, naming and merging data);
  * stdout is a newline-delimited JSON event stream (NDJSON) consumed by the
    browser. Binary PDFs are sent base64-encoded inside ``file`` events;
  * every file is written inside the throw-away work directory created by the
    API route (passed as argv[1]), never in the repository.

Run (by the API route only):
    python3 scripts/past_papers_bridge.py <work-dir> < config.json
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import sys
import threading
import traceback
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FETCHER_DIR = ROOT / "past_paper_fetcher"
if str(FETCHER_DIR) not in sys.path:
    sys.path.insert(0, str(FETCHER_DIR))

_REAL_STDOUT = sys.stdout
_EMIT_LOCK = threading.Lock()
_MAX_LOG_LINE = 600


def emit(event: dict) -> None:
    """Write one NDJSON event to the real stdout."""
    line = json.dumps(event, ensure_ascii=False, separators=(",", ":"))
    with _EMIT_LOCK:
        _REAL_STDOUT.write(line + "\n")
        _REAL_STDOUT.flush()


class _NDJSONLogWriter(io.TextIOBase):
    """Redirect fetcher ``print`` output to NDJSON ``log`` events."""

    def __init__(self) -> None:
        self._buffer = ""
        self._buffer_lock = threading.Lock()

    def write(self, text: str) -> int:  # type: ignore[override]
        if not isinstance(text, str):
            text = str(text)
        lines: list[str] = []
        with self._buffer_lock:
            self._buffer += text
            while "\n" in self._buffer:
                line, self._buffer = self._buffer.split("\n", 1)
                lines.append(line)
        for line in lines:
            _emit_log_line(line)
        return len(text)

    def flush(self) -> None:
        with self._buffer_lock:
            pending, self._buffer = self._buffer, ""
        if pending.strip():
            _emit_log_line(pending)

    def isatty(self) -> bool:  # pragma: no cover - diagnostic nicety
        return False


def _emit_log_line(line: str) -> None:
    cleaned = line.rstrip("\r")
    if not cleaned.strip():
        return
    if len(cleaned) > _MAX_LOG_LINE:
        cleaned = cleaned[: _MAX_LOG_LINE - 1] + "…"
    emit({"type": "log", "line": cleaned})


_TECH_RE = re.compile(
    r"^(\d{4})_([swm])(\d{2})_(qp|ms|er|in|i2|in1|in2)(?:_(\d+))?\.pdf$", re.I
)
_FRIENDLY_RE = re.compile(
    r"^(Mar|Jun|Oct) (\d{4}) (?:P(\d+) )?(Q|MS|ER|IN|IN2)\.pdf$", re.I
)
_MONTH_TO_SEASON = {"mar": "m", "jun": "s", "oct": "w"}
_FRIENDLY_KINDS = {"q": "qp", "ms": "ms", "er": "er", "in": "in", "in2": "i2"}


def parse_meta(filename: str, naming: str, fallback_code: str) -> dict:
    """Return merge metadata for a downloaded paper.

    Technical filenames carry every field themselves. Friendly filenames omit
    the subject code, which is supplied from the captured subject spec.
    """
    m = _TECH_RE.match(filename)
    if m:
        code, season, yy, kind, paper = m.groups()
        return {
            "code": code,
            "season": season.lower(),
            "year": 2000 + int(yy),
            "kind": kind.lower(),
            "paper": paper or None,
        }
    m = _FRIENDLY_RE.match(filename)
    if m:
        month, year, paper, friendly_kind = m.groups()
        kind = _FRIENDLY_KINDS.get((friendly_kind or "").lower())
        if kind:
            return {
                "code": fallback_code,
                "season": _MONTH_TO_SEASON[month.lower()],
                "year": int(year),
                "kind": kind,
                "paper": paper or None,
            }
    return {
        "code": fallback_code,
        "season": None,
        "year": None,
        "kind": "unknown",
        "paper": None,
    }


def _season_of(name: str) -> str:
    """Same season inference as common.sessions.process.process_session."""
    low = (name or "").lower()
    if "oct" in low or "nov" in low:
        return "w"
    if "mar" in low:
        return "m"
    return "s"


def _year_of(name: str):
    m = re.search(r"20\d{2}", name or "")
    return int(m.group()) if m else None


def _is_within(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def _valid_config(cfg: object) -> dict:
    if not isinstance(cfg, dict):
        raise ValueError("Invalid configuration.")
    code = str(cfg.get("code") or "").strip()
    if not re.fullmatch(r"\d{4}", code):
        raise ValueError("Invalid subject code.")
    year = int(cfg.get("year"))
    if not (2000 <= year <= 2100):
        raise ValueError("Invalid year.")
    season = str(cfg.get("season") or "").lower()
    if season not in ("m", "s", "w"):
        raise ValueError("Invalid exam series.")
    kinds = cfg.get("kinds")
    allowed = {"qp", "ms", "er", "in"}
    if not isinstance(kinds, list) or not kinds:
        raise ValueError("Choose at least one paper type.")
    clean_kinds = []
    for kind in kinds:
        k = str(kind).lower()
        if k not in allowed:
            raise ValueError(f"Unsupported paper type: {kind}")
        if k not in clean_kinds:
            clean_kinds.append(k)
    source = cfg.get("source") or None
    if source is not None and source not in (
        "bestexamhelp",
        "pastpapers.co",
        "xtremepapers",
        "dynamic",
        "primary",
    ):
        raise ValueError("Unsupported source.")
    naming = str(cfg.get("naming") or "technical").lower()
    if naming not in ("technical", "friendly"):
        raise ValueError("Unsupported naming style.")
    layout = str(cfg.get("layout") or "folders").lower()
    if layout not in ("folders", "flat"):
        raise ValueError("Unsupported layout.")
    return {
        "code": code,
        "year": year,
        "season": season,
        "kinds": clean_kinds,
        "source": source,
        "naming": naming,
        "flat": layout == "flat",
    }


def run(cfg: dict, work_dir: Path) -> int:
    # 1. Configure the copied package before importing the session pipeline so
    #    every "from ..config.settings import WANT" binds to the same set object.
    import common.config.settings as settings

    settings.WANT.clear()
    settings.WANT.update(cfg["kinds"])

    # 2. Capture subject specs from the original subject modules instead of
    #    duplicating their paper ranges / extras / business migration logic.
    import common.runner as runner

    captured: list[dict] = []

    def _collect_subject(
        code,
        name,
        path,
        papers,
        year_from,
        year_to,
        dry_run,
        extra_sessions=None,
        only_source=None,
        naming="technical",
        flat=False,
    ):
        captured.append(
            {
                "code": code,
                "name": name,
                "path": path,
                "papers": list(papers),
                "year_from": year_from,
                "year_to": year_to,
                "extra_sessions": list(extra_sessions or []),
                "only_source": only_source,
                "naming": naming,
                "flat": flat,
            }
        )

    runner.run_subject = _collect_subject  # type: ignore[assignment]
    import main as fetcher_main  # noqa: E402  (import after the shim is installed)

    entry = fetcher_main.SUBJECTS.get(cfg["code"])
    if not entry:
        raise ValueError("Unknown subject code.")
    _name, module = entry
    module.run(
        cfg["year"],
        cfg["year"],
        False,
        only_source=cfg["source"],
        naming=cfg["naming"],
        flat=cfg["flat"],
    )
    if not captured:
        raise RuntimeError("Subject module did not describe any paper set.")

    from common.sessions.listing import get_sessions  # noqa: E402
    from common.sessions.process import process_session  # noqa: E402

    os.chdir(work_dir)
    sent: set[Path] = set()
    logfiles: list[dict] = []
    out_roots: list[Path] = []
    total_files = 0
    total_bytes = 0
    matched_any = False

    emit(
        {
            "type": "ready",
            "code": cfg["code"],
            "year": cfg["year"],
            "season": cfg["season"],
        }
    )

    for spec in captured:
        code = spec["code"]
        flat = cfg["flat"]
        if flat:
            out_dir = Path(f"{code} {spec['name']}")
        else:
            out_dir = Path(f"{code}_{spec['name'].replace(' ', '_')}")
        out_dir.mkdir(exist_ok=True)
        if out_dir not in out_roots:
            out_roots.append(out_dir)

        sessions = get_sessions(
            spec["path"],
            spec.get("extra_sessions"),
            year_from=spec["year_from"],
            year_to=spec["year_to"],
            code=code,
        )
        matching = [
            (sname, surl)
            for sname, surl in sessions
            if _year_of(sname) == cfg["year"] and _season_of(sname) == cfg["season"]
        ]

        for sname, surl in matching:
            matched_any = True
            emit(
                {
                    "type": "session_start",
                    "code": code,
                    "label": sname,
                    "root": out_dir.name,
                }
            )
            process_session(
                sname,
                surl,
                code,
                spec["year_from"],
                spec["year_to"],
                False,
                out_dir,
                spec["papers"],
                spec["only_source"],
                spec["naming"],
                flat=flat,
            )
            emit({"type": "session_done", "code": code, "label": sname})

            # Stream every PDF produced by this session, sorted for stable zips.
            for pdf in sorted(out_dir.rglob("*.pdf")):
                resolved = pdf.resolve()
                if resolved in sent or not resolved.is_file():
                    continue
                if not _is_within(resolved, work_dir):
                    print(f"skipping unsafe path outside work dir: {pdf.name}", file=sys.stderr)
                    continue
                relative = resolved.relative_to(out_dir.resolve())
                zip_path = f"{out_dir.name}/{relative.as_posix()}"
                data = resolved.read_bytes()
                sent.add(resolved)
                total_files += 1
                total_bytes += len(data)
                emit(
                    {
                        "type": "file",
                        "name": pdf.name,
                        "path": zip_path,
                        "size": len(data),
                        "session": sname,
                        "root": out_dir.name,
                        "data": base64.b64encode(data).decode("ascii"),
                        "meta": parse_meta(pdf.name, spec["naming"], code),
                    }
                )

        # Session-less jobs can still produce logs? Only collect existing logs.
        log_path = out_dir / "missing.log"
        if log_path.is_file() and _is_within(log_path, work_dir):
            text = log_path.read_text(encoding="utf-8", errors="replace")
            if text.strip():
                logfiles.append({"path": f"{out_dir.name}/missing.log", "text": text})

    if not matched_any:
        emit(
            {
                "type": "empty",
                "message": "No matching exam series exists for this subject and year.",
            }
        )

    for lf in logfiles:
        emit({"type": "logfile", "path": lf["path"], "text": lf["text"]})

    return {
        "outDirs": [root.name for root in out_roots],
        "files": total_files,
        "bytes": total_bytes,
        "matched": matched_any,
    }


def _emit_run_log(work_dir: Path, log_path: Path) -> None:
    """Send the full run log (created by common.logs.run_log) to the browser."""
    try:
        resolved = log_path.resolve()
        if not resolved.is_file() or not _is_within(resolved, work_dir):
            return
        rel = resolved.relative_to(work_dir.resolve()).as_posix()
        text = resolved.read_text(encoding="utf-8", errors="replace")
    except Exception:
        return
    if text.strip():
        emit({"type": "logfile", "path": rel, "text": text})


def main() -> int:
    if len(sys.argv) < 2:
        print("usage: past_papers_bridge.py <work_dir>", file=sys.stderr)
        return 2
    work_dir = Path(sys.argv[1]).resolve()
    work_dir.mkdir(parents=True, exist_ok=True)
    try:
        raw = sys.stdin.read() if not sys.stdin.isatty() else "{}"
        cfg = _valid_config(json.loads(raw or "{}"))
    except Exception as exc:  # noqa: BLE001 - reported to the client as an event
        emit({"type": "error", "code": "BAD_REQUEST", "message": str(exc)})
        return 65

    real_stdout = sys.stdout
    real_stdout_ref = _REAL_STDOUT
    sys.stdout = _NDJSONLogWriter()  # type: ignore[assignment]
    log_path: Path | None = None
    try:
        # Match the CLI's log/TXT feature: tee stdout, stderr and tracebacks into
        # logs/fetch_<timestamp>.txt inside the throw-away work directory, then
        # emit that file to the browser so it can be saved or added to the ZIP.
        os.chdir(work_dir)
        from common.logs import run_log  # noqa: E402

        with run_log() as log_path:
            result = run(cfg, work_dir)
            try:
                sys.stdout.flush()
            except Exception:
                pass
        _emit_run_log(work_dir, log_path)
        emit({"type": "done", **result})
        return 0
    except Exception as exc:  # noqa: BLE001 - surface a clean event + traceback
        traceback.print_exc(file=sys.stderr)
        if log_path is not None:
            _emit_run_log(work_dir, log_path)
        emit(
            {
                "type": "error",
                "code": "FETCH_FAILED",
                "message": f"{type(exc).__name__}: {exc}",
            }
        )
        return 65
    finally:
        sys.stdout = real_stdout if real_stdout is not None else real_stdout_ref


if __name__ == "__main__":
    raise SystemExit(main())
