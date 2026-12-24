"""Selective image recompression helpers for pdfshrink (Pillow + pikepdf)."""
from __future__ import annotations

import logging
from io import BytesIO
from typing import Any, Optional, Set, Tuple

from pikepdf import Array, Name, Object, Pdf, PdfImage
from PIL import Image

log = logging.getLogger("pdfshrink.images")


def _filter_str(obj: Object) -> str:
    try:
        f = obj.get("/Filter")
        if f is None:
            return ""
        if isinstance(f, Array):
            return " ".join(str(x) for x in f)
        return str(f)
    except Exception:
        return ""


def _is_image(obj: Object) -> bool:
    try:
        return obj.get("/Subtype") == Name.Image
    except Exception:
        return False


def _is_dct(obj: Object) -> bool:
    return "DCTDecode" in _filter_str(obj)


def _image_dpi(obj: Object, page_width_pt: float, page_height_pt: float) -> Optional[float]:
    try:
        w = int(obj.get("/Width", 0))
        h = int(obj.get("/Height", 0))
        if w <= 0 or h <= 0 or page_width_pt <= 0 or page_height_pt <= 0:
            return None
        return max(w / (page_width_pt / 72.0), h / (page_height_pt / 72.0))
    except Exception:
        return None


def recompress_image(
    pdf: Pdf,
    obj: Object,
    jpeg_quality: int,
    max_dpi: Optional[int],
    page_w: float,
    page_h: float,
    grayscale: bool,
    skip_dct_if_ok: bool = True,
) -> bool:
    if not _is_image(obj):
        return False
    try:
        w = int(obj.get("/Width", 0))
        h = int(obj.get("/Height", 0))
    except Exception:
        return False
    if w * h < 64:
        return False

    dpi = _image_dpi(obj, page_w, page_h)
    needs_downsample = max_dpi is not None and dpi is not None and dpi > max_dpi * 1.15
    if skip_dct_if_ok and _is_dct(obj) and not needs_downsample and not grayscale:
        return False

    try:
        pim = PdfImage(obj)
        pil = pim.as_pil_image()
    except Exception as e:
        log.debug("extract failed: %s", e)
        return False

    try:
        if grayscale and pil.mode not in ("L", "1"):
            pil = pil.convert("L")
        elif pil.mode not in ("RGB", "L", "1"):
            pil = pil.convert("RGB")

        if needs_downsample and max_dpi and dpi:
            scale = max_dpi / dpi
            nw = max(1, int(round(w * scale)))
            nh = max(1, int(round(h * scale)))
            if nw != w or nh != h:
                pil = pil.resize((nw, nh), Image.Resampling.LANCZOS)

        buf = BytesIO()
        if pil.mode == "1":
            pil = pil.convert("L")
        if pil.mode == "L":
            pil.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
            data = buf.getvalue()
            obj.write(data, filter=Name.DCTDecode)
            obj.Width = pil.width
            obj.Height = pil.height
            obj.ColorSpace = Name.DeviceGray
            obj.BitsPerComponent = 8
        else:
            if pil.mode != "RGB":
                pil = pil.convert("RGB")
            pil.save(buf, format="JPEG", quality=jpeg_quality, optimize=True)
            data = buf.getvalue()
            obj.write(data, filter=Name.DCTDecode)
            obj.Width = pil.width
            obj.Height = pil.height
            obj.ColorSpace = Name.DeviceRGB
            obj.BitsPerComponent = 8
        for key in (Name.Decode, Name.DecodeParms, Name.SMask):
            if key in obj:
                try:
                    del obj[key]
                except Exception:
                    pass
        return True
    except Exception as e:
        log.debug("recompress failed: %s", e)
        return False


def _walk_resources(
    pdf: Pdf,
    resources: Any,
    jpeg_quality: Optional[int],
    max_dpi: Optional[int],
    page_w: float,
    page_h: float,
    grayscale: bool,
    visited: Set[Tuple[int, int]],
    depth: int = 0,
) -> int:
    """Recompress images in a page/form resource dictionary.

    Recurses into Form XObjects sharing the same visited set so repeated images
    and cyclic XObject references are only processed once.
    """
    if depth > 12 or resources is None:
        return 0
    changed = 0
    try:
        if Name.XObject not in resources:
            return 0
        xobjects = resources[Name.XObject]
        for name in list(xobjects.keys()):
            try:
                obj = xobjects[name]
                if hasattr(obj, "is_indirect") and not obj.is_indirect:
                    key = (id(obj), 0)
                elif hasattr(obj, "objgen"):
                    key = (int(obj.objgen[0]), int(obj.objgen[1]))
                else:
                    key = (id(obj), 0)
                if key in visited:
                    continue
                visited.add(key)
                if _is_image(obj):
                    q = jpeg_quality if jpeg_quality is not None else 85
                    if recompress_image(
                        pdf,
                        obj,
                        q,
                        max_dpi,
                        page_w,
                        page_h,
                        grayscale,
                    ):
                        changed += 1
                elif obj.get("/Subtype") == Name.Form:
                    try:
                        if Name.Resources in obj:
                            changed += _walk_resources(
                                pdf,
                                obj[Name.Resources],
                                jpeg_quality,
                                max_dpi,
                                page_w,
                                page_h,
                                grayscale,
                                visited,
                                depth + 1,
                            )
                    except Exception as e:
                        log.debug("form resources: %s", e)
            except Exception as e:
                log.debug("xobject walk: %s", e)
    except Exception as e:
        log.debug("resource walk: %s", e)
    return changed


def process_page_images(
    pdf: Pdf,
    page: Any,
    jpeg_quality: Optional[int],
    max_dpi: Optional[int],
    grayscale: bool,
    visited: Optional[Set[Tuple[int, int]]] = None,
) -> int:
    if jpeg_quality is None and max_dpi is None and not grayscale:
        return 0
    if visited is None:
        visited = set()
    try:
        mb = page.MediaBox
        pw = abs(float(mb[2]) - float(mb[0]))
        ph = abs(float(mb[3]) - float(mb[1]))
    except Exception:
        pw, ph = 612.0, 792.0
    try:
        resources = page.get("/Resources")
        if resources is None:
            return 0
        return _walk_resources(
            pdf,
            resources,
            jpeg_quality,
            max_dpi,
            pw,
            ph,
            grayscale,
            visited,
        )
    except Exception as e:
        log.debug("page images: %s", e)
        return 0
