from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # Papers 1, 2, 4 typically (Paper 3 is coursework alternative)
    run_subject(
        code="0460",
        name="IGCSE Geography",
        path="igcse-geography-0460",
        papers=(1, 2, 4),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
