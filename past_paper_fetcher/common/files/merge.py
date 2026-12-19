from pathlib import Path

from pypdf import PdfReader, PdfWriter

from .naming import matches_kind


def _select_files(out_dir, kind, paper, code, naming):
    if naming == "friendly":
        return sorted(
            p
            for p in out_dir.rglob("*.pdf")
            if matches_kind(p.name, kind, paper)
        )
    found = set(out_dir.rglob(f"{code}_*_{kind}_{paper}*.pdf"))
    found.update(out_dir.rglob(f"{code}_*_{kind}_0{paper}*.pdf"))
    return sorted(found)


def _select_er_files(out_dir, code, naming):
    if naming == "friendly":
        return sorted(
            p for p in out_dir.rglob("*.pdf") if matches_kind(p.name, "er")
        )
    return sorted(out_dir.rglob(f"{code}_*_er.pdf"))


def _select_in_files(out_dir, code, naming):
    """Select all insert files (in / in1 / in2 / i2)"""
    if naming == "friendly":
        return sorted(
            p
            for p in out_dir.rglob("*.pdf")
            if matches_kind(p.name, "in") or matches_kind(p.name, "i2")
        )
    files = []
    for kind in ("in", "in1", "in2", "i2"):
        files.extend(out_dir.rglob(f"{code}_*_{kind}_*.pdf"))
    return sorted(set(files))


def collect_and_merge(kind, paper, year_from, year_to, code, out_dir, naming="technical"):
    files = _select_files(out_dir, kind, paper, code, naming)
    if not files:
        print(f"no {kind} P{paper} files")
        return
    writer = PdfWriter()
    for f in files:
        try:
            reader = PdfReader(str(f))
            for page in reader.pages:
                writer.add_page(page)
        except Exception as e:
            print(f"skip {f.name}: {e}")
    out_name = f"{year_from}-{year_to} {code} P{paper} {kind.upper()} Yearlies.pdf"
    out_path = out_dir / out_name
    with open(out_path, "wb") as fp:
        writer.write(fp)
    print(f"wrote {out_name} ({len(writer.pages)} pages)")


def collect_and_merge_er(year_from, year_to, code, out_dir, naming="technical"):
    files = _select_er_files(out_dir, code, naming)
    if not files:
        print("no ER files")
        return
    writer = PdfWriter()
    for f in files:
        try:
            reader = PdfReader(str(f))
            for page in reader.pages:
                writer.add_page(page)
        except Exception as e:
            print(f"skip {f.name}: {e}")
            continue
    if len(writer.pages) == 0:
        print("no valid ER pages to write")
        return
    out_name = f"{year_from}-{year_to} {code} ER Yearlies.pdf"
    with open(out_dir / out_name, "wb") as fp:
        writer.write(fp)
    print(f"wrote {out_name} ({len(writer.pages)} pages)")


def collect_and_merge_in(year_from, year_to, code, out_dir, naming="technical"):
    """Merge all insert files into one Yearlies PDF"""
    files = _select_in_files(out_dir, code, naming)
    if not files:
        print("no IN files")
        return
    writer = PdfWriter()
    for f in files:
        try:
            reader = PdfReader(str(f))
            for page in reader.pages:
                writer.add_page(page)
        except Exception as e:
            print(f"skip {f.name}: {e}")
            continue
    if len(writer.pages) == 0:
        print("no valid IN pages to write")
        return
    out_name = f"{year_from}-{year_to} {code} IN Yearlies.pdf"
    with open(out_dir / out_name, "wb") as fp:
        writer.write(fp)
    print(f"wrote {out_name} ({len(writer.pages)} pages)")
