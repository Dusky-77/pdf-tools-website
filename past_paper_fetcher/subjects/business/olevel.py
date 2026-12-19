from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # 7115 is the classic O-Level code. From June 2027 it becomes 7081.
    run_subject(
        code="7115",
        name="O-Level Business Studies",
        path="o-level-business-studies-7115",
        papers=range(1, 3),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
    if year_to >= 2027:
        run_subject(
            code="7081",
            name="O-Level Business",
            path="o-level-business-7081",
            papers=range(1, 3),
            year_from=max(year_from, 2027),
            year_to=year_to,
            dry_run=dry_run,
            only_source=only_source,
            naming=naming,
            flat=flat,
        )
