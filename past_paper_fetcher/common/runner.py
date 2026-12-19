from pathlib import Path

from .config.settings import WANT
from .download.stats import reset_stats, stats_report
from .files.merge import collect_and_merge, collect_and_merge_er, collect_and_merge_in
from .sessions.listing import get_sessions
from .sessions.process import process_session


def run_subject(code, name, path, papers, year_from, year_to, dry_run, extra_sessions=None, only_source=None, naming="technical", flat=False):
    if flat:
        # Subject-named single folder, e.g. "0417 IGCSE ICT"
        out_dir = Path(f"{code} {name}")
    else:
        out_dir = Path(f"{code}_{name.replace(' ', '_')}")
    out_dir.mkdir(exist_ok=True)
    log = out_dir / "missing.log"
    if log.exists() and not dry_run:
        kept = [l for l in log.read_text().splitlines() if l.strip() and not l.startswith(f"[{code}] ")]
        log.write_text("".join(l + "\n" for l in kept))
    reset_stats()
    sessions = get_sessions(
        path, extra_sessions, year_from=year_from, year_to=year_to, code=code
    )
    print(f"\n[{code}] found {len(sessions)} sessions → {out_dir}")
    for sname, surl in sessions:
        process_session(sname, surl, code, year_from, year_to, dry_run, out_dir, papers, only_source, naming, flat=flat)
    if not dry_run and not flat:
        # Yearly merges with the folder-per-session layout
        print("\nmerging per paper...")
        merged_in = False
        for kind in WANT:
            if kind in ("qp", "ms"):
                for paper in papers:
                    collect_and_merge(kind, paper, year_from, year_to, code, out_dir, naming)
            elif kind == "er":
                collect_and_merge_er(year_from, year_to, code, out_dir, naming)
            elif kind in ("in", "in1", "in2", "i2") and not merged_in:
                collect_and_merge_in(year_from, year_to, code, out_dir, naming)
                merged_in = True
    if not dry_run:
        print("\n" + stats_report())
    print(f"\n[{code}] done")


def _report_missing(out_dir, code):
    log_path = out_dir / "missing.log"
    if not log_path.exists():
        print(f"\n{code}: coverage report -> no gaps recorded")
        return
    lines = [l for l in log_path.read_text().splitlines() if l.strip()]
    print(f"\n{code}: coverage report -> {len(lines)} files never obtained")
    for l in lines:
        print(f"  {l}")
