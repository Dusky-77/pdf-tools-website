# Default variant digits per season when fabricating filenames
# Most subjects use 1/2/3 for s/w and mainly 2 for m
SESSION_VARIANTS = {
    "2210": {"s": (1, 2), "w": (2, 3)},
    # Accounting/economics/business 11-13 + 21-23
    # ICT paper 1 same, practicals often 02/03 or 2/3 -----> fabricated names
    # still try common patterns using the primary listing first
}
