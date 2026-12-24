#!/usr/bin/env python3
"""Fast, sampled PDF structure analysis for the Compress PDF tool.

Reads up to ``--max-sample`` evenly spaced pages with PyMuPDF and reports
text/raster balance, image coverage, effective image DPI and existing image
compression filters. A small heuristic then recommends the profile expected
to give the best size reduction without hurting readability:

- text/vector or already-efficient JPEGs -> ``lossless``
- high-DPI Flate images or high-resolution scans -> ``aggressive``
  (Ghostscript /ebook)
- mixed text + JPEG photos, or light imagery -> ``balanced``

Prints one JSON object to stdout. Never modifies the input file.
"""
from __future__ import annotations

import argparse
import json
import logging
import math
import os
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Dict, List, Optional

log = logging.getLogger("analyze_pdf")

SAMPLE_MAX = 40
HIGH_DPI = 160.0
LOW_DPI = 100.0


def _round(value: float, digits: int = 4) -> float:
    if not math.isfinite(value):
        return 0.0
    return round(float(value), digits)


def _quantile(values: List[float], p: float) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    idx = min(len(ordered) - 1, max(0, int(round((len(ordered) - 1) * p))))
    return float(ordered[idx])


def _page_label(pages: int) -> str:
    return f"{pages:,} page" if pages == 1 else f"{pages:,} pages"


def _filter_category(key: str) -> str:
    if "DCTDecode" in key:
        return "jpeg"
    if "JPXDecode" in key:
        return "jpeg2000"
    if "JBIG2Decode" in key:
        return "jbig2"
    if "CCITTFaxDecode" in key:
        return "ccitt"
    if "FlateDecode" in key:
        return "flate"
    return "other"


def _timeout_guard(seconds: float):
    """Best-effort wall-clock limit on POSIX; Windows relies on API timeout."""
    if os.name != "posix":
        return None
    import signal

    def _raise(_signum, _frame):
        raise TimeoutError("analysis timed out")

    signal.signal(signal.SIGALRM, _raise)
    signal.setitimer(signal.ITIMER_REAL, seconds)

    def _stop():
        signal.setitimer(signal.ITIMER_REAL, 0)

    return _stop


def analyze(path: Path, max_sample: int = SAMPLE_MAX) -> Dict[str, Any]:
    import pymupdf

    size = path.stat().st_size
    doc = pymupdf.open(str(path))
    try:
        pages = int(doc.page_count)
        analysis: Dict[str, Any] = {
            "bytes": size,
            "pages": pages,
            "sampled_pages": 0,
            "encrypted": False,
            "valid": True,
        }

        if pages <= 0:
            raise ValueError("PDF has no pages")

        if doc.needs_pass:
            # Owner-password-only PDFs open with an empty user password.
            if not doc.authenticate(""):
                analysis.update(
                    encrypted=True,
                    recommended_profile=None,
                    doc_type="encrypted",
                    reason="This PDF is password-protected. Remove the password before compressing.",
                    tags=["Encrypted", _page_label(pages)],
                )
                return analysis

        n_sample = min(pages, max(1, max_sample))
        if n_sample == 1:
            indices = [0]
        else:
            indices = sorted(
                {round(i * (pages - 1) / (n_sample - 1)) for i in range(n_sample)}
            )

        text_pages = 0
        image_pages = 0
        scanned_pages = 0
        raster_major_pages = 0
        text_chars = 0
        placements = 0
        meaningful = 0
        max_covs: List[float] = []
        sum_covs: List[float] = []
        dpis: List[float] = []
        dpi_areas: List[float] = []
        high_areas: List[float] = []
        low_areas: List[float] = []
        filter_counts: Counter = Counter()
        filter_areas: Counter = Counter()
        xref_cache: Dict[int, str] = {}

        for page_index in indices:
            try:
                page = doc[page_index]
                chars = len(page.get_text("text").strip())
                text_chars += chars
                if chars >= 80:
                    text_pages += 1

                infos = page.get_image_info(xrefs=True)
                if infos:
                    image_pages += 1

                rect = page.rect
                page_area = max(1.0, float(rect.width) * float(rect.height))
                max_cov = 0.0
                sum_cov = 0.0

                for info in infos:
                    placements += 1
                    px_w = int(info.get("width") or 0)
                    px_h = int(info.get("height") or 0)
                    bbox = info.get("bbox") or (0, 0, 0, 0)
                    try:
                        clip = pymupdf.Rect(bbox) & rect
                        if clip.is_empty or clip.width <= 0 or clip.height <= 0:
                            continue
                        width_pt = float(clip.width)
                        height_pt = float(clip.height)
                        coverage = min(1.0, (width_pt * height_pt) / page_area)
                    except Exception:
                        continue
                    if coverage < 0.0005:
                        continue

                    if coverage > max_cov:
                        max_cov = coverage
                    sum_cov = min(1.0, sum_cov + coverage)

                    # Skip tiny icons/bullets: they never justify image passes.
                    if width_pt < 14 or height_pt < 14:
                        continue
                    meaningful += 1

                    dpi_x = px_w / (width_pt / 72.0) if px_w else 0.0
                    dpi_y = px_h / (height_pt / 72.0) if px_h else 0.0
                    dpi = max(dpi_x, dpi_y)
                    if not (dpi > 0 and math.isfinite(dpi)):
                        continue

                    xref = int(info.get("xref") or 0)
                    key = "none"
                    if xref:
                        if xref in xref_cache:
                            key = xref_cache[xref]
                        else:
                            try:
                                kind, value = doc.xref_get_key(xref, "Filter")
                                key = str(value) if kind != "null" else "none"
                            except Exception:
                                key = "?"
                            xref_cache[xref] = key
                    category = _filter_category(key)
                    filter_counts[category] += 1
                    filter_areas[category] += coverage
                    dpis.append(dpi)
                    dpi_areas.append(coverage)
                    if dpi > HIGH_DPI:
                        high_areas.append(coverage)
                    elif dpi <= LOW_DPI:
                        low_areas.append(coverage)

                if max_cov >= 0.55 and chars < 120:
                    scanned_pages += 1
                if max_cov >= 0.40 or sum_cov >= 0.55:
                    raster_major_pages += 1
                max_covs.append(max_cov)
                sum_covs.append(sum_cov)
            except Exception as exc:  # skip a damaged page, keep the analysis useful
                log.debug("page %s skipped: %s", page_index, exc)

        n = len(indices)
        total_area = sum(dpi_areas) or 1.0
        area_ratio = sum(sum_covs) / n if n else 0.0
        raster_ratio = raster_major_pages / n if n else 0.0
        scanned_ratio = scanned_pages / n if n else 0.0
        high_area_abs = sum(high_areas) / n if n else 0.0
        high_area_share = sum(high_areas) / total_area
        low_area_share = sum(low_areas) / total_area
        flate_share = filter_areas.get("flate", 0.0) / total_area
        jpeg_share = filter_areas.get("jpeg", 0.0) / total_area

        profile, doc_type, reason, tags = _recommend(
            pages=pages,
            sampled=n,
            text_char_avg=(text_chars / n if n else 0.0),
            area_ratio=area_ratio,
            raster_ratio=raster_ratio,
            scanned_ratio=scanned_ratio,
            high_area_abs=high_area_abs,
            high_area_share=high_area_share,
            low_area_share=low_area_share,
            flate_share=flate_share,
            jpeg_share=jpeg_share,
            meaningful=meaningful,
            filters=filter_counts,
        )

        analysis.update(
            {
                "sampled_pages": n,
                "text_pages_ratio": _round(text_pages / n if n else 0.0),
                "chars_per_page": int(round(text_chars / n if n else 0.0)),
                "image_pages_ratio": _round(image_pages / n if n else 0.0),
                "scanned_ratio": _round(scanned_ratio),
                "raster_major_ratio": _round(raster_ratio),
                "image_area_ratio": _round(area_ratio),
                "avg_max_image_coverage": _round(sum(max_covs) / n if n else 0.0),
                "image_placements": placements,
                "meaningful_images": meaningful,
                "dpi_median": int(round(_quantile(dpis, 0.5))),
                "dpi_p90": int(round(_quantile(dpis, 0.9))),
                "high_dpi_area_share": _round(high_area_share),
                "low_dpi_area_share": _round(low_area_share),
                "high_dpi_page_area": _round(high_area_abs),
                "filter_area_share": {
                    k: _round(v / total_area, 3) for k, v in sorted(filter_areas.items())
                },
                "filters": {k: int(v) for k, v in sorted(filter_counts.items())},
                "doc_type": doc_type,
                "recommended_profile": profile,
                "reason": reason,
                "tags": tags,
                "heuristic": "auto-v1",
            }
        )
        return analysis
    finally:
        doc.close()


def _recommend(
    *,
    pages: int,
    sampled: int,
    text_char_avg: float,
    area_ratio: float,
    raster_ratio: float,
    scanned_ratio: float,
    high_area_abs: float,
    high_area_share: float,
    low_area_share: float,
    flate_share: float,
    jpeg_share: float,
    meaningful: int,
    filters: Counter,
) -> tuple[str, str, str, List[str]]:
    page_tag = (
        f"{_page_label(pages)} (sampled {sampled})" if pages > sampled else _page_label(pages)
    )
    high_pct = int(round(high_area_share * 100))
    flate_pct = int(round(flate_share * 100))
    jpeg_pct = int(round(jpeg_share * 100))

    tags: List[str] = []
    if area_ratio < 0.02:
        tags = ["Text/vector heavy", page_tag]
        return (
            "lossless",
            "vector-text",
            "Mostly text and vector pages — images cover under 2% of page area, so lossless "
            "structure optimization is the safest win without re-encoding anything.",
            tags,
        )

    if scanned_ratio >= 0.5 and area_ratio >= 0.5:
        tags = ["Scanned/raster pages"]
        if high_area_abs >= 0.25 or flate_share >= 0.35:
            tags += ["High-DPI scans", page_tag]
            return (
                "aggressive",
                "scanned",
                "Page-filling raster scans carry excess resolution. Ghostscript /ebook "
                "downsamples them to roughly 150 DPI for the lowest size while preserving "
                "vector text on any mixed pages.",
                tags,
            )
        tags += ["Already near target DPI", page_tag]
        return (
            "lossless",
            "scanned",
            "Page-filling scans are already near screen/print resolution, so downsampling "
            "would mostly add generation loss. Lossless structure optimization is safer.",
            tags,
        )

    # Image-heavy pages that already use efficient JPEGs at or near the target
    # resolution: recompressing them barely helps and costs quality.
    if jpeg_share >= 0.8 and flate_share < 0.1 and high_area_share < 0.35 and area_ratio >= 0.6:
        tags = ["Raster-heavy", "JPEG images", page_tag]
        return (
            "lossless",
            "raster-efficient",
            "Images cover most pages but are already JPEG-compressed near the target DPI. "
            "Lossless structure optimization avoids re-encoding them for about the same saving.",
            tags,
        )

    # Lossless (Flate) images at high DPI are the one mixed-content case where
    # Ghostscript /ebook is worth it: converting them to downsampled JPEG cuts
    # far more than the structure pass alone. Pure JPEG mixtures stay on
    # Balanced below, because a full Ghostscript rewrite is slow and only
    # marginally smaller for them.
    if high_area_abs >= 0.02 and flate_share >= 0.4:
        tags = ["Lossless (Flate) images", f"{high_pct}% high-DPI image area", page_tag]
        return (
            "aggressive",
            "mixed",
            f"{flate_pct}% of image area uses lossless Flate compression and {high_pct}% sits "
            "above 160 DPI. Ghostscript /ebook can downsample and re-encode those images "
            "for the lowest size while keeping text sharp.",
            tags,
        )

    if meaningful > 0 and high_area_abs >= 0.02 and high_area_share >= 0.15:
        tags = ["Mixed text + JPEG photos", "Some high-DPI images", page_tag]
        return (
            "balanced",
            "mixed",
            "Mixed text and mostly JPEG photos with a subset of oversized images. Balanced "
            "recompresses just those (JPEG q82 + 150 DPI) and leaves efficient images and "
            "text untouched; a full Ghostscript rewrite would be slower for a marginal "
            "extra saving.",
            tags,
        )

    if meaningful > 0 and high_area_abs > 0.001:
        tags = ["Mixed content", "Some high-DPI images", page_tag]
        return (
            "balanced",
            "mixed",
            "Mixed text and images with only a small amount of excess resolution. The "
            "balanced pass (JPEG q82 + 150 DPI cap) trims oversized images safely without a "
            "full Ghostscript rewrite.",
            tags,
        )

    tags = ["Light imagery", page_tag]
    return (
        "balanced",
        "mixed",
        "Images are too small or already near target DPI for aggressive downsampling to "
        "help much; the balanced structure pass is the safe default.",
        tags,
    )


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Analyze a PDF for compression settings.")
    parser.add_argument("input", type=Path)
    parser.add_argument("--max-sample", type=int, default=SAMPLE_MAX)
    parser.add_argument("--json", action="store_true", help="accepted for symmetry; output is always JSON")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.WARNING, stream=sys.stderr)

    path: Path = args.input
    if not path.is_file():
        print(json.dumps({"ok": False, "code": "MISSING_FILE", "error": "Input file not found."}))
        return 1
    if path.stat().st_size == 0:
        print(json.dumps({"ok": False, "code": "EMPTY_FILE", "error": "The PDF file is empty."}))
        return 1

    stop_guard = None
    try:
        stop_guard = _timeout_guard(55.0)
        analysis = analyze(path, max(4, min(80, args.max_sample)))
        print(json.dumps({"ok": True, "analysis": analysis}))
        return 0
    except ModuleNotFoundError as exc:
        missing = exc.name or "pymupdf"
        print(
            json.dumps(
                {
                    "ok": False,
                    "code": "PYTHON_DEP_MISSING",
                    "error": f"Python dependency missing ({missing}). Run: pip install -r requirements.txt",
                }
            )
        )
        return 1
    except TimeoutError:
        print(
            json.dumps(
                {
                    "ok": False,
                    "code": "ANALYSIS_TIMEOUT",
                    "error": "Analysis timed out. The file may be unusually complex; Balanced will be used.",
                }
            )
        )
        return 1
    except ValueError as exc:
        print(json.dumps({"ok": False, "code": "BAD_PDF", "error": str(exc) or "Invalid PDF."}))
        return 1
    except Exception as exc:  # PyMuPDF raises FileDataError/RuntimeError for corrupt PDFs
        if type(exc).__name__ in ("FileDataError", "FileNotFoundError", "EmptyFileError"):
            code = "BAD_PDF"
            message = "Could not read this PDF. It may be corrupt or not a valid PDF file."
        else:
            code = "ANALYSIS_FAILED"
            message = str(exc) or type(exc).__name__
        print(
            json.dumps(
                {
                    "ok": False,
                    "code": code,
                    "error": message,
                    "detail": type(exc).__name__,
                }
            )
        )
        return 1
    finally:
        if stop_guard:
            try:
                stop_guard()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())
