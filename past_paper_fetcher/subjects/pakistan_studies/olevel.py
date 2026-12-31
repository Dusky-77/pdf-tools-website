from common.constants import BASE
from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    extra = [
        ("2020-May-June", f"{BASE}/papers/caie/o-level-pakistan-studies-2059-may-june-2020"),
        ("2024-Oct-Nov", f"{BASE}/papers/caie/o-level-pakistan-studies-2059-pakistan-studies-20592024-oct-nov"),
    ]
    run_subject(
        code="2059",
        name="O-Level Pakistan Studies",
        path="o-level-pakistan-studies-2059",
        papers=range(1, 3),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        extra_sessions=extra,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
