import sys
from pathlib import Path

import pymupdf


def convert(pdf_path: Path, text_as_path: bool) -> None:
    base = pdf_path.stem
    folder = pdf_path.parent
    doc = pymupdf.open(pdf_path)
    print(f"Converting {pdf_path.name} ({doc.page_count} page(s))...")
    for i, page in enumerate(doc, start=1):
        out_svg = folder / f"{base}_page{i}.svg"
        svg = page.get_svg_image(text_as_path=text_as_path)
        out_svg.write_text(svg, encoding="utf-8")
        print(f"  Created: {out_svg.name} ({len(svg) / 1024:.1f} KB)")
    doc.close()
    print(f"Done: {pdf_path.name}")


def main():
    if len(sys.argv) < 2:
        print('Usage: python ptos.py "/path/to/folder" [--paths]')
        sys.exit(1)

    text_as_path = "--paths" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--paths"]
    folder = Path(args[0]).resolve()
    if not folder.is_dir():
        print(f"Not a directory: {folder}")
        sys.exit(1)

    pdfs = list(folder.glob("*.pdf")) + list(folder.glob("*.PDF"))
    if not pdfs:
        print("No PDF files found")
        sys.exit(0)

    for pdf in sorted(set(pdfs)):
        convert(pdf, text_as_path)


if __name__ == "__main__":
    main()
