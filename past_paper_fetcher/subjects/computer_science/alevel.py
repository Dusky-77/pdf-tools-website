from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # Current syllabus 9618; older was 9608 – path tries 9618 primarily
    run_subject(
        code="9618",
        name="A-Level Computer Science",
        path="as-and-a-level-computer-science-for-first-examination-in-2021-9618",
        papers=range(1, 5),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
