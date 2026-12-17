"""
High-Quality PDF Flattener
==========================
Two main modes:

1. outlines  (recommended) – Convert all text to vector paths/outlines.
   - Text becomes unselectable
   - Still 100% vector → no pixels at any zoom level
   - Much smaller files than rasterizing

2. raster    – Full page rasterization at chosen DPI (last resort).
   - Text unselectable
   - Will eventually show pixels when zoomed

Also includes classic form/annotation flattening.
"""

from __future__ import annotations

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import List, Optional

try:
    import pymupdf
except ImportError:
    pymupdf = None

try:
    from PIL import Image
except ImportError:
    Image = None


def find_ghostscript() -> Optional[str]:
    # Prefer an explicitly installed Ghostscript over the bundled copy. This
    # lets users select a tested/fixed release without removing the fallback.
    candidates = ["gs", "gswin64c", "gswin32c", "gswin64c.exe", "gswin32c.exe"]
    for name in candidates:
        path = shutil.which(name)
        if path:
            return path

    project_root = Path(__file__).resolve().parent.parent
    local_gs_dirs = [
        project_root / "bin" / "gs",
        project_root / "bin" / "gs" / "bin",
        project_root / "bin",
    ]
    local_names = ("gswin64c.exe", "gswin32c.exe", "gs.exe", "gswin64c", "gswin32c", "gs")

    for gs_dir in local_gs_dirs:
        if gs_dir.is_dir():
            for exe_name in local_names:
                candidate = gs_dir / exe_name
                if candidate.is_file():
                    return str(candidate)
            for folder in sorted(gs_dir.glob("gs*"), reverse=True):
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
            if root.exists():
                for folder in sorted(root.glob("gs*"), reverse=True):
                    for exe_name in ("gswin64c.exe", "gswin32c.exe", "gs.exe"):
                        candidate = folder / "bin" / exe_name
                        if candidate.is_file():
                            return str(candidate)
    return None


def find_pdftoppm() -> Optional[str]:
    return shutil.which("pdftoppm")


def page_file_sort_key(path: Path) -> int:
    """Sort rendered page files by their numeric page suffix."""
    import re

    match = re.search(r"(\d+)(?=\.png$)", path.name)
    return int(match.group(1)) if match else 0


def run(cmd: List[str], check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, check=check, capture_output=True, text=True)


# ---------------------------------------------------------------------------
# Mode 1: Text → Vector Outlines (best quality)
# ---------------------------------------------------------------------------

def _verify_soft_mask_images_preserved(source_path: Path, output_path: Path) -> None:
    """Reject output if Ghostscript silently drops soft-masked image placements.

    Matching is deliberately tolerant about two harmless differences:

    * Ghostscript re-encodes some images and may round placement coordinates
      by a few hundredths of a point, so coordinates are compared within
      ``_RECT_TOLERANCE`` instead of exact rounded keys.
    * Source PDFs often contain several duplicate image XObjects placed on
      top of each other (identical content, identical rectangle). Ghostscript
      deduplicates those into a single output image, which is visually
      identical. Expected placements are therefore deduplicated by content
      signature + rectangle, so only genuinely distinct placements must
      survive.

    A real drop (e.g. Ghostscript 10.08.0 silently omitting ICCBased images
    with soft masks) leaves an unmatched expected rectangle and is rejected.
    """
    if pymupdf is None:
        return

    import hashlib

    _RECT_TOLERANCE = 0.5
    _DIM_TOLERANCE = 1

    def rect_close(a, b):
        return all(abs(x - y) <= _RECT_TOLERANCE for x, y in zip(a, b))

    def image_signature(doc, xref):
        """Identify duplicate XObjects by decoded pixel bytes + dimensions."""
        try:
            info = doc.extract_image(xref)
            data = info.get("image") or b""
            digest = hashlib.sha1(data).hexdigest()
            return (info.get("width"), info.get("height"), digest)
        except Exception:
            return None

    def page_placements(doc, page, dedupe):
        """Return [(width, height, signature, rect), ...] for SMask images."""
        placements = []
        seen_xrefs = set()
        for image in page.get_images(full=True):
            if len(image) < 2 or not image[1]:
                continue
            xref = image[0]
            if xref in seen_xrefs:
                continue
            seen_xrefs.add(xref)
            width = image[2] if len(image) > 2 else 0
            height = image[3] if len(image) > 3 else 0
            signature = image_signature(doc, xref) if dedupe else None
            if signature is None:
                signature = (width, height, None)
            try:
                rects = page.get_image_rects(xref)
            except Exception:
                continue
            for rect in rects:
                item = (width, height, signature, (rect.x0, rect.y0, rect.x1, rect.y1))
                if dedupe:
                    duplicate = False
                    for prev in placements:
                        if (
                            prev[0] == width
                            and prev[1] == height
                            and prev[2] == signature
                            and rect_close(prev[3], item[3])
                        ):
                            duplicate = True
                            break
                    if duplicate:
                        continue
                placements.append(item)
        return placements

    source = pymupdf.open(source_path)
    output = pymupdf.open(output_path)
    try:
        if source.page_count != output.page_count:
            raise RuntimeError("Image verification failed: page count changed.")

        missing = []
        for page_index, source_page in enumerate(source):
            output_page = output[page_index]
            expected = page_placements(source, source_page, dedupe=True)
            if not expected:
                continue
            actual = page_placements(output, output_page, dedupe=False)

            used = [False] * len(actual)
            page_missing = False
            for exp_w, exp_h, _sig, exp_rect in expected:
                matched = False
                for idx, (act_w, act_h, _asig, act_rect) in enumerate(actual):
                    if used[idx]:
                        continue
                    if (
                        abs(exp_w - act_w) <= _DIM_TOLERANCE
                        and abs(exp_h - act_h) <= _DIM_TOLERANCE
                        and rect_close(exp_rect, act_rect)
                    ):
                        used[idx] = True
                        matched = True
                        break
                if not matched:
                    page_missing = True
                    break

            if page_missing:
                missing.append(page_index + 1)

        if missing:
            pages = ", ".join(str(page) for page in missing)
            raise RuntimeError(
                "Ghostscript removed one or more transparent/soft-masked images "
                f"from page(s) {pages}. The output was rejected to prevent a "
                "visually damaged PDF. Install a Ghostscript build that preserves "
                "these images (10.05.1 is verified) and ensure it is available on "
                "PATH, then retry."
            )
    finally:
        source.close()
        output.close()


def flatten_outlines(
    input_path: Path,
    output_path: Path,
    extra_args: Optional[List[str]] = None,
) -> None:
    """Outline text with Ghostscript while retaining native PDF image objects.

    Do not use the former PDF -> SVG -> PDF route here: SVG conversion can
    discard image alpha / soft masks, making transparent images render with
    the wrong background. Ghostscript's PDF writer can keep those masks when
    writing PDF 1.4 or newer. PDF 1.7 is used to avoid forcing transparency
    flattening to the PDF 1.3 model.
    """
    gs = find_ghostscript()
    if not gs:
        raise RuntimeError(
            "Ghostscript is required for Vector Outlines so embedded images "
            "and transparency can be preserved. Install Ghostscript or add "
            "its bin folder to PATH."
        )

    print(f"[*] Using Ghostscript: {gs}")
    print("[*] Mode: outlines (text → vector paths; embedded images retained)")

    # Bake form fields and annotations before rewriting the page content.
    # PyMuPDF's bake operation keeps page content as PDF objects rather than
    # routing images through SVG or a raster intermediate.
    with tempfile.TemporaryDirectory(prefix="pdf_flatten_outline_") as tmp:
        baked_path = Path(tmp) / "baked_input.pdf"
        source_for_gs = input_path

        if pymupdf is not None:
            src = pymupdf.open(input_path)
            try:
                src.bake(annots=True, widgets=True)
                src.save(baked_path, garbage=4, deflate=True)
                source_for_gs = baked_path
            finally:
                src.close()

        cmd = [
            gs,
            "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dQUIET",
            "-sDEVICE=pdfwrite",
            "-dNoOutputFonts",
            "-dCompatibilityLevel=1.7",
            "-dDownsampleColorImages=false",
            "-dDownsampleGrayImages=false",
            "-dDownsampleMonoImages=false",
            "-dPassThroughJPEGImages=true",
            "-dPassThroughJPXImages=true",
            f"-sOutputFile={output_path}",
            str(source_for_gs),
        ]

        if extra_args:
            cmd[1:1] = extra_args

        result = run(cmd, check=False)
        if result.returncode != 0:
            print("Ghostscript stderr:", result.stderr, file=sys.stderr)
            raise RuntimeError(f"Ghostscript failed with code {result.returncode}")

    if not output_path.exists() or output_path.stat().st_size == 0:
        raise RuntimeError("Output file was not created or is empty")

    # Ghostscript 10.08.0 can silently omit some ICCBased images with soft
    # masks in the supplied Chapter 4 PDF. Never return an output with missing
    # image placements; a verified Ghostscript build must be used instead.
    try:
        _verify_soft_mask_images_preserved(input_path, output_path)
    except Exception:
        output_path.unlink(missing_ok=True)
        raise

    # Catch incomplete/corrupt output before returning it to the caller.
    if pymupdf is not None:
        check = pymupdf.open(output_path)
        try:
            source = pymupdf.open(input_path)
            try:
                if check.page_count != source.page_count:
                    raise RuntimeError(
                        f"Flattened PDF page count changed "
                        f"({source.page_count} → {check.page_count})"
                    )
            finally:
                source.close()
        finally:
            check.close()

    size_mb = output_path.stat().st_size / 1024 / 1024
    print(f"[+] Outline-flattened PDF written to: {output_path}")
    print(f"    Size: {size_mb:.2f} MB")


# ---------------------------------------------------------------------------
# Mode 2: Full raster (fallback)
# ---------------------------------------------------------------------------

def render_pages(input_pdf: Path, out_dir: Path, dpi: int, pages: Optional[str] = None) -> List[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)

    pdftoppm = find_pdftoppm()
    if pdftoppm:
        prefix = out_dir / "page"
        cmd = [pdftoppm, "-png", "-r", str(dpi)]
        if pages:
            if "-" in pages:
                start, end = pages.split("-", 1)
                cmd.extend(["-f", start, "-l", end])
            else:
                cmd.extend(["-f", pages, "-l", pages])
        cmd.extend([str(input_pdf), str(prefix)])
        print(f"[*] Rendering with pdftoppm at {dpi} DPI …")
        result = run(cmd, check=False)
        if result.returncode == 0:
            pngs = sorted(out_dir.glob("page-*.png"), key=page_file_sort_key) or sorted(out_dir.glob("page*.png"), key=page_file_sort_key)
            if pngs:
                return pngs

    gs = find_ghostscript()
    if not gs:
        raise RuntimeError("Neither pdftoppm nor Ghostscript found for raster mode")

    output_pattern = str(out_dir / "page-%02d.png")
    cmd = [
        gs, "-dSAFER", "-dBATCH", "-dNOPAUSE", "-dQUIET",
        f"-r{dpi}", "-sDEVICE=png16m", f"-sOutputFile={output_pattern}",
    ]
    if pages:
        if "-" in pages:
            start, end = pages.split("-", 1)
            cmd.extend([f"-dFirstPage={start}", f"-dLastPage={end}"])
        else:
            cmd.extend([f"-dFirstPage={pages}", f"-dLastPage={pages}"])
    cmd.append(str(input_pdf))

    print(f"[*] Rendering with Ghostscript at {dpi} DPI …")
    result = run(cmd, check=False)
    if result.returncode != 0:
        print(result.stderr, file=sys.stderr)
        raise RuntimeError("Ghostscript rendering failed")

    pngs = sorted(out_dir.glob("page-*.png"), key=page_file_sort_key)
    if not pngs:
        raise RuntimeError("No PNG files produced")
    return pngs


def images_to_pdf(png_paths: List[Path], output_pdf: Path, dpi: int) -> None:
    if Image is None:
        raise RuntimeError("Pillow is required for raster mode. Install with: pip install Pillow")

    print(f"[*] Assembling {len(png_paths)} pages into PDF …")
    images = []
    for p in png_paths:
        im = Image.open(p)
        if im.mode in ("RGBA", "P"):
            im = im.convert("RGB")
        images.append(im)

    first, rest = images[0], images[1:]
    first.save(output_pdf, "PDF", resolution=float(dpi), save_all=True, append_images=rest)
    for im in images:
        im.close()

    size_mb = output_pdf.stat().st_size / 1024 / 1024
    print(f"[+] Raster-flattened PDF written to: {output_pdf}")
    print(f"    Size: {size_mb:.2f} MB  |  Pages: {len(png_paths)}")


def flatten_raster(
    input_path: Path,
    output_path: Path,
    dpi: int = 300,
    pages: Optional[str] = None,
) -> None:
    if not 72 <= dpi <= 600:
        raise ValueError("DPI must be between 72 and 600")

    if pages:
        if pymupdf is None:
            raise RuntimeError("PyMuPDF is required to validate selected page ranges")
        doc = pymupdf.open(input_path)
        try:
            parts = pages.split("-", 1)
            start = int(parts[0])
            end = int(parts[1]) if len(parts) == 2 else start
            if start < 1 or end < start or end > doc.page_count:
                raise ValueError(
                    f"Page range {pages} is outside this PDF (1-{doc.page_count})"
                )
        finally:
            doc.close()

    with tempfile.TemporaryDirectory(prefix="pdf_flatten_") as tmp:
        pngs = render_pages(input_path, Path(tmp), dpi=dpi, pages=pages)
        images_to_pdf(pngs, output_path, dpi=dpi)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def main() -> None:
    parser = argparse.ArgumentParser(
        description="High-quality PDF flattener – prefer 'outlines' mode",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Recommended usage (vector text, embedded images retained):
  python flattener.py "Chapter 7 (1).pdf" -o Chapter7_outlines.pdf --mode outlines

Raster fallback (only if you really need pure images):
  python flattener.py input.pdf -o out.pdf --mode raster --dpi 400

Vector mode uses Ghostscript PDF 1.7 output so transparency soft masks remain
supported. Embedded images are not routed through SVG or page rasterization.
""",
    )
    parser.add_argument("input", type=Path, help="Input PDF")
    parser.add_argument("-o", "--output", type=Path, help="Output PDF")
    parser.add_argument(
        "--mode",
        choices=["outlines", "raster"],
        default="outlines",
        help="outlines = text→vector paths (default, best). raster = full image pages",
    )
    parser.add_argument("--dpi", type=int, default=300, help="Only for raster mode (default 300)")
    parser.add_argument("--pages", default=None, help="Only for raster mode, e.g. 1-3")
    parser.add_argument("--extra", nargs=argparse.REMAINDER, help="Extra Ghostscript flags")

    args = parser.parse_args()

    input_path = args.input.resolve()
    if not input_path.is_file():
        parser.error(f"Input not found: {input_path}")

    if args.output:
        output_path = args.output.resolve()
    else:
        suffix = "_outlines" if args.mode == "outlines" else "_raster"
        output_path = input_path.with_name(input_path.stem + suffix + ".pdf")

    if output_path == input_path:
        parser.error("Output must be different from input")

    print(f"[*] Input : {input_path}")
    print(f"[*] Output: {output_path}")
    print(f"[*] Mode  : {args.mode}")

    try:
        if args.mode == "outlines":
            flatten_outlines(input_path, output_path, extra_args=args.extra)
        else:
            flatten_raster(input_path, output_path, dpi=args.dpi, pages=args.pages)
    except Exception as exc:
        parser.exit(1, f"Error: {exc}\n")

    print("\nDone.")
    if args.mode == "outlines":
        print("→ Try selecting text in the output. It should no longer be possible.")
        print("→ Text is vector outlines; embedded images retain their original pixel dimensions.")
    else:
        print("→ Text is unselectable (it's an image).")
        print("→ If you still see pixels when zooming, use higher --dpi or switch to --mode outlines.")


if __name__ == "__main__":
    main()
