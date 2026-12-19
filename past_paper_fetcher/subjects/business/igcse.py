from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # 0450 is the classic code. From March/June 2027 the syllabus becomes 0264.
    # When the requested range reaches 2027+ we also pull the new code.
    run_subject(
        code="0450",
        name="IGCSE Business Studies",
        path="igcse-business-studies-0450",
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
            code="0264",
            name="IGCSE Business",
            path="igcse-business-0264",
            papers=range(1, 3),
            year_from=max(year_from, 2027),
            year_to=year_to,
            dry_run=dry_run,
            only_source=only_source,
            naming=naming,
            flat=flat,
        )
