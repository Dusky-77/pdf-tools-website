from common.runner import run_subject


def run(year_from, year_to, dry_run, only_source=None, naming="technical", flat=False):
    # Paper 1 = Theory (variants 11/12/13), Papers 2 & 3 = practicals
    # (often coded as 02/03 or 21/22/31/32 depending on year/source)
    run_subject(
        code="0417",
        name="IGCSE ICT",
        path="igcse-information-and-communication-technology-0417",
        papers=range(1, 4),
        year_from=year_from,
        year_to=year_to,
        dry_run=dry_run,
        only_source=only_source,
        naming=naming,
        flat=flat,
    )
