from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # Cambridge International A Level Information Technology (9626)
    # (commonly referred to as A-Level ICT / IT)
    run_subject(
        code="9626",
        name="A-Level Information Technology (ICT)",
        path="as-and-a-level-information-technology-9626",
        papers=range(1, 5),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
