from common.constants import BASE
from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    extra = [
        (
            "2020-May-June",
            f"{BASE}/papers/caie/igcse-pakistan-studies-0448-may-june-2020",
        ),
    ]
    run_subject(
        code="0448",
        name="IGCSE Pakistan Studies",
        path="igcse-pakistan-studies-0448",
        papers=range(1, 3),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        extra_sessions=extra,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
