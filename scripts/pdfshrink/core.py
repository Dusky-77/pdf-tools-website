from __future__ import annotations

import gc
import logging
import os
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Union

from pikepdf import Name, PasswordError, Pdf, PdfError

from .ghostscript import find_gs, run_ghostscript
from .images import process_page_images
from .profiles import Profile, get_profile
from .structure import (
    remove_unreferenced_best_effort,
    save_optimized,
    strip_attachments,
    strip_metadata,
    strip_thumbnails,
)

log = logging.getLogger("pdfshrink")


@dataclass
class CompressOptions:
    profile: str = "balanced"
    pages: Optional[str] = None
    linearize: Optional[bool] = None
    strip_metadata: Optional[bool] = None
    strip_attachments: Optional[bool] = None
    strip_thumbs: bool = True
    jpeg_quality: Optional[int] = None
    max_image_dpi: Optional[int] = None
    grayscale: Optional[bool] = None
    use_gs: Optional[bool] = None
    gs_preset: Optional[str] = None
    password: Optional[str] = None
    target_bytes: Optional[int] = None
    keep_if_larger: bool = True
    deterministic: bool = False
    object_streams: Optional[str] = None
    recompress_flate: Optional[bool] = None


def parse_page_range(spec: Optional[str], n_pages: int) -> List[int]:
    if not spec or spec.strip() in ("*", "all", ""):
        return list(range(n_pages))
    result: List[int] = []
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            start = int(a.strip()) - 1 if a.strip() else 0
            end = int(b.strip()) if b.strip() else n_pages
            result.extend(range(max(0, start), min(n_pages, end)))
        else:
            idx = int(part) - 1
            if 0 <= idx < n_pages:
                result.append(idx)
    return sorted(set(result))


def _merge_opts(opts: CompressOptions) -> Profile:
    base = get_profile(opts.profile)
    quality_override = opts.jpeg_quality is not None or opts.max_image_dpi is not None
    return Profile(
        name=base.name,
        description=base.description,
        object_streams=opts.object_streams if opts.object_streams is not None else base.object_streams,
        recompress_flate=opts.recompress_flate if opts.recompress_flate is not None else base.recompress_flate,
        compression_level=base.compression_level,
        linearize=opts.linearize if opts.linearize is not None else base.linearize,
        strip_metadata=opts.strip_metadata if opts.strip_metadata is not None else base.strip_metadata,
        strip_attachments=opts.strip_attachments if opts.strip_attachments is not None else base.strip_attachments,
        optimize_images=base.optimize_images or quality_override or bool(opts.grayscale),
        jpeg_quality=opts.jpeg_quality if opts.jpeg_quality is not None else base.jpeg_quality,
        max_image_dpi=opts.max_image_dpi if opts.max_image_dpi is not None else base.max_image_dpi,
        grayscale=opts.grayscale if opts.grayscale is not None else base.grayscale,
        use_ghostscript=opts.use_gs if opts.use_gs is not None else base.use_ghostscript,
        gs_preset=opts.gs_preset if opts.gs_preset is not None else base.gs_preset,
        jbig2_lossy=base.jbig2_lossy,
    )


def compress(
    input_path: Union[str, Path],
    output_path: Union[str, Path],
    options: Optional[CompressOptions] = None,
) -> Dict[str, Any]:
    opts = options or CompressOptions()
    input_path = Path(input_path)
    output_path = Path(output_path)
    if not input_path.is_file():
        raise FileNotFoundError(str(input_path))
    if input_path.stat().st_size == 0:
        raise ValueError("PDF file is empty")

    profile = _merge_opts(opts)
    in_size = input_path.stat().st_size
    summary: Dict[str, Any] = {
        "input": str(input_path),
        "output": str(output_path),
        "profile": profile.name,
        "input_bytes": in_size,
        "output_bytes": 0,
        "ratio": 1.0,
        "saved_bytes": 0,
        "images_touched": 0,
        "gs_used": False,
        "reverted": False,
        "errors": [],
    }

    work = input_path
    tmp_gs: Optional[str] = None
    tmp_out: Optional[str] = None
    try:
        if profile.use_ghostscript:
            if find_gs() is None:
                log.warning("GS requested but not found; continuing without GS")
            else:
                fd, tmp_gs = tempfile.mkstemp(suffix=".pdf", prefix="pdfshrink_gs_")
                os.close(fd)
                ok = run_ghostscript(
                    str(input_path),
                    tmp_gs,
                    preset=profile.gs_preset or "ebook",
                )
                if ok and os.path.exists(tmp_gs) and os.path.getsize(tmp_gs) > 0:
                    work = Path(tmp_gs)
                    summary["gs_used"] = True
                else:
                    if os.path.exists(tmp_gs):
                        try:
                            os.unlink(tmp_gs)
                        except OSError:
                            pass
                    tmp_gs = None

        open_kw: Dict[str, Any] = {}
        if opts.password:
            open_kw["password"] = opts.password

        with Pdf.open(work, **open_kw) as pdf:
            n = len(pdf.pages)
            if n == 0:
                raise ValueError("PDF has no pages")
            indices = parse_page_range(opts.pages, n)
            summary["pages"] = n
            summary["pages_processed"] = len(indices)

            if profile.strip_metadata:
                strip_metadata(pdf)
            if profile.strip_attachments:
                strip_attachments(pdf)
            if opts.strip_thumbs:
                strip_thumbnails(pdf)

            visited: set = set()
            img_count = 0
            if profile.optimize_images and indices:
                for i in indices:
                    img_count += process_page_images(
                        pdf,
                        pdf.pages[i],
                        profile.jpeg_quality,
                        profile.max_image_dpi,
                        profile.grayscale,
                        visited,
                    )
            summary["images_touched"] = img_count

            remove_unreferenced_best_effort(pdf)

            output_path.parent.mkdir(parents=True, exist_ok=True)
            tmp_out = str(output_path) + ".tmp"
            save_optimized(
                pdf,
                tmp_out,
                object_streams=profile.object_streams,
                recompress_flate=profile.recompress_flate,
                linearize=profile.linearize,
                deterministic=opts.deterministic,
            )

        out_size = Path(tmp_out).stat().st_size
        if out_size == 0:
            raise ValueError("Compressed output is empty")
        if opts.keep_if_larger and out_size >= in_size:
            os.unlink(tmp_out)
            tmp_out = None
            shutil.copy2(input_path, output_path)
            summary["output_bytes"] = in_size
            summary["ratio"] = 1.0
            summary["saved_bytes"] = 0
            summary["images_touched"] = 0
            summary["gs_used"] = False
            summary["reverted"] = True
            log.info("Output not smaller; kept original (%d >= %d)", out_size, in_size)
        else:
            os.replace(tmp_out, output_path)
            tmp_out = None
            summary["output_bytes"] = out_size
            summary["ratio"] = out_size / in_size if in_size else 1.0
            summary["saved_bytes"] = max(0, in_size - out_size)

        if (
            opts.target_bytes
            and summary["output_bytes"] > opts.target_bytes
            and not summary["reverted"]
        ):
            log.info(
                "Target %d not met (got %d); consider aggressive/screen profile",
                opts.target_bytes,
                summary["output_bytes"],
            )

    except PasswordError:
        summary["errors"].append("encrypted: password required or incorrect")
        raise
    except PdfError as e:
        summary["errors"].append(str(e))
        raise
    finally:
        if tmp_out and os.path.exists(tmp_out):
            try:
                os.unlink(tmp_out)
            except OSError:
                pass
        if tmp_gs and os.path.exists(tmp_gs):
            try:
                os.unlink(tmp_gs)
            except OSError:
                pass
        gc.collect()
    return summary


def inspect_pdf(path: Union[str, Path], password: Optional[str] = None) -> Dict[str, Any]:
    path = Path(path)
    info: Dict[str, Any] = {
        "path": str(path),
        "bytes": path.stat().st_size if path.is_file() else 0,
        "pages": 0,
        "encrypted": False,
        "producer": None,
        "images": 0,
        "forms": 0,
        "has_text": False,
        "filters": {},
        "warnings": [],
    }
    try:
        kw = {"password": password} if password else {}
        with Pdf.open(path, **kw) as pdf:
            info["pages"] = len(pdf.pages)
            info["encrypted"] = pdf.is_encrypted
            try:
                info["producer"] = str(pdf.docinfo.get("/Producer", ""))
            except Exception:
                pass
            filt_counts: Dict[str, int] = {}
            for page in pdf.pages:
                try:
                    from pikepdf import parse_content_stream

                    for operands, operator in parse_content_stream(page):
                        op = str(operator)
                        if op in ("Tj", "TJ", "'", '"'):
                            info["has_text"] = True
                except Exception:
                    pass
                try:
                    res = page.get("/Resources")
                    if res and Name.XObject in res:
                        for n, obj in res[Name.XObject].items():
                            st = obj.get("/Subtype")
                            if st == Name.Image:
                                info["images"] += 1
                                try:
                                    f = obj.get("/Filter")
                                    key = str(f) if f is not None else "none"
                                    filt_counts[key] = filt_counts.get(key, 0) + 1
                                except Exception:
                                    pass
                            elif st == Name.Form:
                                info["forms"] += 1
                except Exception:
                    pass
            info["filters"] = filt_counts
    except PasswordError:
        info["encrypted"] = True
        info["warnings"].append("password required")
    except Exception as e:
        info["warnings"].append(str(e))
    return info
