"""Ghostscript pdfwrite pass for pdfshrink (optional, used by aggressive/screen/printer)."""
from __future__ import annotations

import logging
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

log = logging.getLogger("pdfshrink.gs")

GS_PRESETS = {
    "screen": "/screen",
    "ebook": "/ebook",
    "printer": "/printer",
    "prepress": "/prepress",
}

# Keep serverless routes responsive; a single PDF should finish well under this.
GS_TIMEOUT_SECONDS = 240


def find_gs() -> Optional[str]:
    """Prefer a system Ghostscript, then fall back to the repo's bundled copy.

    Mirrors scripts/flattener.py so local dev and the Vercel container resolve
    Ghostscript the same way. Debian/containers expose `gs` on PATH; Windows
    uses the bundled `bin/gs/gs*/bin/gswin64c.exe` tree.
    """
    for name in ("gs", "gswin64c", "gswin32c", "gswin64c.exe", "gswin32c.exe"):
        path = shutil.which(name)
        if path:
            return path

    project_root = Path(__file__).resolve().parents[2]
    local_gs_dirs = [
        project_root / "bin" / "gs",
        project_root / "bin" / "gs" / "bin",
        project_root / "bin",
    ]
    local_names = (
        "gswin64c.exe",
        "gswin32c.exe",
        "gs.exe",
        "gswin64c",
        "gswin32c",
        "gs",
    )

    for gs_dir in local_gs_dirs:
        if not gs_dir.is_dir():
            continue
        for exe_name in local_names:
            candidate = gs_dir / exe_name
            if candidate.is_file():
                return str(candidate)
        for folder in sorted(gs_dir.glob("gs*"), reverse=True):
            if not folder.is_dir():
                continue
            for exe_name in local_names:
                for sub in (folder / "bin" / exe_name, folder / exe_name):
                    if sub.is_file():
                        return str(sub)

    if sys.platform == "win32":
        possible_roots = [
            Path(r"C:\Program Files\gs"),
            Path(r"C:\Program Files (x86)\gs"),
            Path.home() / "AppData" / "Local" / "Programs" / "gs",
        ]
        for root in possible_roots:
            if not root.exists():
                continue
            for folder in sorted(root.glob("gs*"), reverse=True):
                for exe_name in ("gswin64c.exe", "gswin32c.exe", "gs.exe"):
                    candidate = folder / "bin" / exe_name
                    if candidate.is_file():
                        return str(candidate)
    return None


def run_ghostscript(
    input_path: str,
    output_path: str,
    preset: str = "ebook",
    compatibility: str = "1.5",
    color_strategy: str = "LeaveColorUnchanged",
    extra_args: Optional[List[str]] = None,
) -> bool:
    gs = find_gs()
    if not gs:
        log.warning("Ghostscript not found on PATH; skipping GS pass")
        return False
    pdfsettings = GS_PRESETS.get(preset, f"/{preset.lstrip('/')}")
    cmd = [
        gs,
        "-sDEVICE=pdfwrite",
        f"-dCompatibilityLevel={compatibility}",
        f"-dPDFSETTINGS={pdfsettings}",
        "-dNOPAUSE",
        "-dQUIET",
        "-dBATCH",
        "-dSAFER",
        f"-sColorConversionStrategy={color_strategy}",
        "-dDetectDuplicateImages=true",
        "-dCompressFonts=true",
        "-dSubsetFonts=true",
        f"-sOutputFile={output_path}",
        input_path,
    ]
    if extra_args:
        cmd[1:1] = extra_args
    log.info("Running: %s", " ".join(cmd))
    try:
        r = subprocess.run(
            cmd,
            capture_output=True,
            timeout=GS_TIMEOUT_SECONDS,
            env={**os.environ, "PYTHONIOENCODING": "utf-8"},
        )
        if r.returncode != 0:
            stderr = r.stderr.decode("utf-8", errors="replace") if r.stderr else ""
            log.warning("Ghostscript failed rc=%s stderr=%s", r.returncode, stderr[:500])
            return False
        return Path(output_path).is_file() and Path(output_path).stat().st_size > 0
    except subprocess.TimeoutExpired:
        log.warning("Ghostscript timed out after %ss", GS_TIMEOUT_SECONDS)
        return False
    except Exception as e:
        log.warning("Ghostscript error: %s", e)
        return False
