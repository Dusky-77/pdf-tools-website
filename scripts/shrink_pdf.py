#!/usr/bin/env python3
"""Web/CLI bridge for the ported pdfshrink compression engine.

Always writes a single JSON result object to stdout so the Next.js API route
can return structured metadata (profile, gs_used, reverted, image count...)
alongside the compressed PDF stream.
"""
from __future__ import annotations

import argparse
import json
import logging
import sys
from pathlib import Path
from typing import List, Optional

log = logging.getLogger("shrink_pdf")


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Compress a PDF with pdfshrink.")
    p.add_argument("input", type=Path)
    p.add_argument("-o", "--output", type=Path, required=True)
    p.add_argument(
        "-p",
        "--profile",
        default="balanced",
        choices=["lossless", "balanced", "aggressive", "screen", "printer"],
    )
    p.add_argument("--jpeg-quality", type=int, default=None)
    p.add_argument("--max-dpi", type=int, default=None)
    p.add_argument("--grayscale", action="store_true")
    p.add_argument(
        "--strip-metadata",
        dest="strip_metadata",
        action="store_true",
        default=None,
    )
    p.add_argument(
        "--no-strip-metadata",
        dest="strip_metadata",
        action="store_false",
    )
    p.add_argument(
        "--strip-attachments",
        dest="strip_attachments",
        action="store_true",
        default=None,
    )
    p.add_argument(
        "--no-strip-attachments",
        dest="strip_attachments",
        action="store_false",
    )
    p.add_argument("--linearize", dest="linearize", action="store_true", default=None)
    p.add_argument("--no-linearize", dest="linearize", action="store_false")
    p.add_argument("--pages", default=None)
    p.add_argument("--password", default=None)
    p.add_argument(
        "--force",
        action="store_true",
        help="Keep compressed output even when it is not smaller than the input.",
    )
    p.add_argument("--json", action="store_true")
    p.add_argument("-v", "--verbose", action="count", default=0)
    return p


def emit(payload: dict, as_json: bool) -> None:
    if as_json:
        print(json.dumps(payload))
        return
    if payload.get("ok"):
        s = payload["summary"]
        action = "Kept original (not smaller)" if s.get("reverted") else "Compressed"
        print(
            f"{action}: {s['input_bytes']:,} -> {s['output_bytes']:,} bytes "
            f"({s['ratio'] * 100:.1f}%) [{s['profile']}]"
        )
    else:
        print(f"ERROR [{payload.get('code')}]: {payload.get('error')}", file=sys.stderr)


def main(argv: Optional[List[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.DEBUG if args.verbose >= 2 else logging.INFO if args.verbose else logging.WARNING,
        stream=sys.stderr,
        format="%(levelname)s %(name)s: %(message)s",
    )

    try:
        # Imported lazily so a missing dependency still returns JSON to the API.
        from pdfshrink.core import CompressOptions, compress

        if args.jpeg_quality is not None and not (1 <= args.jpeg_quality <= 100):
            raise ValueError("JPEG quality must be between 1 and 100")
        if args.max_dpi is not None and not (24 <= args.max_dpi <= 1200):
            raise ValueError("Max DPI must be between 24 and 1200")
        if args.linearize and args.profile == "lossless":
            log.info("Linearize requested on lossless profile")

        opts = CompressOptions(
            profile=args.profile,
            pages=args.pages,
            linearize=args.linearize,
            strip_metadata=args.strip_metadata,
            strip_attachments=args.strip_attachments,
            jpeg_quality=args.jpeg_quality,
            max_image_dpi=args.max_dpi,
            grayscale=True if args.grayscale else None,
            keep_if_larger=not args.force,
        )
        summary = compress(args.input, args.output, opts)
        emit({"ok": True, "summary": summary}, args.json)
        return 0
    except ModuleNotFoundError as exc:
        missing = exc.name or "dependency"
        msg = (
            f"Python dependency missing ({missing}). Run: pip install -r requirements.txt"
            if missing in ("pikepdf", "PIL")
            else str(exc)
        )
        code = "PIKEPDF_MISSING" if missing == "pikepdf" else "PYTHON_DEP_MISSING"
        emit({"ok": False, "code": code, "error": msg}, args.json)
        return 1
    except FileNotFoundError as exc:
        emit({"ok": False, "code": "MISSING_FILE", "error": f"Input file not found: {exc}"}, args.json)
        return 1
    except ValueError as exc:
        emit({"ok": False, "code": "INVALID_INPUT", "error": str(exc)}, args.json)
        return 1
    except Exception as exc:  # pikepdf PasswordError / PdfError + unexpected errors
        name = type(exc).__name__
        if name == "PasswordError":
            emit(
                {
                    "ok": False,
                    "code": "ENCRYPTED",
                    "error": "This PDF is password-protected and cannot be compressed without a password.",
                },
                args.json,
            )
            return 1
        if name in ("PdfError", "PdfPasswordError"):
            emit(
                {
                    "ok": False,
                    "code": "BAD_PDF",
                    "error": "Could not read this PDF. It may be corrupt or not a valid PDF file.",
                    "detail": str(exc)[:500],
                },
                args.json,
            )
            return 1
        emit(
            {
                "ok": False,
                "code": "COMPRESS_FAILED",
                "error": str(exc) or name,
            },
            args.json,
        )
        return 1


if __name__ == "__main__":
    sys.exit(main())
