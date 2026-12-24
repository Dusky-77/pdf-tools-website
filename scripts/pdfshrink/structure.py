from __future__ import annotations
from typing import Any, Optional
import logging

from pikepdf import Pdf, Name, ObjectStreamMode, Array, Dictionary

log = logging.getLogger("pdfshrink.structure")

def strip_metadata(pdf: Pdf) -> None:
    try:
        with pdf.open_metadata(set_pikepdf_as_editor=False) as meta:
            meta.clear()
    except Exception as e:
        log.debug("metadata clear: %s", e)
    try:
        if Name.Info in pdf.trailer:
            del pdf.trailer[Name.Info]
    except Exception:
        pass
    try:
        root = pdf.Root
        if Name.Metadata in root:
            del root[Name.Metadata]
    except Exception:
        pass

def strip_attachments(pdf: Pdf) -> None:
    try:
        root = pdf.Root
        if Name.Names in root:
            names = root[Name.Names]
            if Name.EmbeddedFiles in names:
                del names[Name.EmbeddedFiles]
        if Name.AF in root:
            del root[Name.AF]
    except Exception as e:
        log.debug("attachments strip: %s", e)

def strip_thumbnails(pdf: Pdf) -> None:
    for page in pdf.pages:
        try:
            if Name.Thumb in page:
                del page[Name.Thumb]
        except Exception:
            pass

def remove_unreferenced_best_effort(pdf: Pdf) -> None:
    for page in pdf.pages:
        try:
            if hasattr(page, "remove_unreferenced_resources"):
                page.remove_unreferenced_resources()
        except Exception as e:
            log.debug("unreferenced: %s", e)

def save_optimized(
    pdf: Pdf,
    path: str,
    *,
    object_streams: str = "generate",
    recompress_flate: bool = True,
    linearize: bool = False,
    deterministic: bool = False,
) -> None:
    mode = {
        "generate": ObjectStreamMode.generate,
        "preserve": ObjectStreamMode.preserve,
        "disable": ObjectStreamMode.disable,
    }.get(object_streams, ObjectStreamMode.generate)
    kwargs: dict[str, Any] = {
        "compress_streams": True,
        "object_stream_mode": mode,
        "recompress_flate": recompress_flate,
        "linearize": linearize,
    }
    if deterministic:
        kwargs["deterministic_id"] = True
    pdf.save(path, **kwargs)
