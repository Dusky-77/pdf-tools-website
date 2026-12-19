from common.constants import BASE
from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    extra = [
        (
            "2024-Oct-Nov",
            f"{BASE}/papers/caie/o-level-computer-science-2210-computer-science-22102024-oct-nov",
        ),
        (
            "2020-May-June",
            f"{BASE}/papers/caie/o-level-computer-science-2210-may-june-2020",
        ),
    ]
    run_subject(
        code="2210",
        name="O-Level Computer Science",
        path="o-level-computer-science-2210",
        papers=range(1, 3),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        extra_sessions=extra,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )