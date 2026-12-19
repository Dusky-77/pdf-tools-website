from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    run_subject(
        code="9696",
        name="A-Level Geography",
        path="as-and-a-level-geography-9696",
        papers=range(1, 5),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
