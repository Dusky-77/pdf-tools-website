from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    run_subject(
        code="2058",
        name="O-Level Islamiyat",
        path="o-level-islamiyat-2058",
        papers=range(1, 3),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
