import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed

from common.constants import DEFAULT_NAMING, NAMING_MODES
from common.logs import run_log
from subjects.accounting import igcse as acc_igcse
from subjects.accounting import olevel as acc_olevel
from subjects.accounting import alevel as acc_alevel
from subjects.additional_mathematics import igcse as addmath_igcse
from subjects.additional_mathematics import olevel as addmath_olevel
from subjects.biology import igcse as bio_igcse
from subjects.biology import olevel as bio_olevel
from subjects.biology import alevel as bio_alevel
from subjects.business import igcse as bus_igcse
from subjects.business import olevel as bus_olevel
from subjects.business import alevel as bus_alevel
from subjects.chemistry import igcse as chem_igcse
from subjects.chemistry import olevel as chem_olevel
from subjects.chemistry import alevel as chem_alevel
from subjects.computer_science import igcse as cs_igcse
from subjects.computer_science import olevel as cs_olevel
from subjects.computer_science import alevel as cs_alevel
from subjects.economics import igcse as eco_igcse
from subjects.economics import olevel as eco_olevel
from subjects.economics import alevel as eco_alevel
from subjects.ict import igcse as ict_igcse
from subjects.ict import alevel as ict_alevel
from subjects.mathematics import igcse as math_igcse
from subjects.mathematics import olevel as math_olevel
from subjects.mathematics import alevel as math_alevel
from subjects.physics import igcse as phy_igcse
from subjects.physics import olevel as phy_olevel
from subjects.physics import alevel as phy_alevel
from subjects.islamiyat import igcse as isl_igcse
from subjects.islamiyat import olevel as isl_olevel
from subjects.pakistan_studies import igcse as pst_igcse
from subjects.pakistan_studies import olevel as pst_olevel
from subjects.environmental_management import igcse as em_igcse
from subjects.environmental_management import olevel as em_olevel
from subjects.geography import igcse as geo_igcse
from subjects.geography import olevel as geo_olevel
from subjects.geography import alevel as geo_alevel
from subjects.sociology import igcse as soc_igcse
from subjects.sociology import olevel as soc_olevel
from subjects.sociology import alevel as soc_alevel
from subjects.psychology import alevel as psy_alevel
from subjects.information_technology import alevel as it_alevel
from subjects.further_mathematics import alevel as further_math_alevel

SUBJECTS = {
    "0610": ("IGCSE Biology", bio_igcse),
    "5090": ("O-Level Biology", bio_olevel),
    "9700": ("A-Level Biology", bio_alevel),
    "0620": ("IGCSE Chemistry", chem_igcse),
    "5070": ("O-Level Chemistry", chem_olevel),
    "9701": ("A-Level Chemistry", chem_alevel),
    "0625": ("IGCSE Physics", phy_igcse),
    "5054": ("O-Level Physics", phy_olevel),
    "9702": ("A-Level Physics", phy_alevel),
    "0580": ("IGCSE Mathematics", math_igcse),
    "4024": ("O-Level Mathematics", math_olevel),
    "9709": ("A-Level Mathematics", math_alevel),
    "0606": ("IGCSE Additional Mathematics", addmath_igcse),
    "4037": ("O-Level Additional Mathematics", addmath_olevel),
    "9231": ("A-Level Further Mathematics", further_math_alevel),
    "0478": ("IGCSE Computer Science", cs_igcse),
    "2210": ("O-Level Computer Science", cs_olevel),
    "9618": ("A-Level Computer Science", cs_alevel),
    "0452": ("IGCSE Accounting", acc_igcse),
    "7707": ("O-Level Accounting", acc_olevel),
    "9706": ("A-Level Accounting", acc_alevel),
    "0455": ("IGCSE Economics", eco_igcse),
    "2281": ("O-Level Economics", eco_olevel),
    "9708": ("A-Level Economics", eco_alevel),
    "0417": ("IGCSE ICT", ict_igcse),
    "9626": ("A-Level Information Technology / ICT", ict_alevel),
    "0450": ("IGCSE Business Studies", bus_igcse),
    "7115": ("O-Level Business Studies", bus_olevel),
    "9609": ("A-Level Business", bus_alevel),
    "0493": ("IGCSE Islamiyat", isl_igcse),
    "2058": ("O-Level Islamiyat", isl_olevel),
    "0448": ("IGCSE Pakistan Studies", pst_igcse),
    "2059": ("O-Level Pakistan Studies", pst_olevel),
    "0680": ("IGCSE Environmental Management", em_igcse),
    "5014": ("O-Level Environmental Management", em_olevel),
    "0460": ("IGCSE Geography", geo_igcse),
    "2217": ("O-Level Geography", geo_olevel),
    "9696": ("A-Level Geography", geo_alevel),
    "0495": ("IGCSE Sociology", soc_igcse),
    "2251": ("O-Level Sociology", soc_olevel),
    "9699": ("A-Level Sociology", soc_alevel),
    "9990": ("A-Level Psychology", psy_alevel),
}

SOURCES = {
    "1": "bestexamhelp",
    "2": "pastpapers.co",
    "3": "xtremepapers",
    "4": "dynamic",
    "5": "primary",
}

MAX_SUBJECTS = 5


def _print_available():
    print("Available codes:")
    for code, (name, _) in sorted(SUBJECTS.items()):
        print(f"  {code}  {name}")


def _select_subjects():
    """Return a list of (code, name, module) tuples (1 MAX_SUBJECTS)"""
    _print_available()
    multi = input("\nFetch multiple subjects? (y/n) [n]: ").strip().lower()
    if multi not in ("y", "yes"):
        code = input("\nEnter subject code: ").strip()
        if code not in SUBJECTS:
            print("Unknown code")
            return []
        name, module = SUBJECTS[code]
        print(f"Selected: {name}")
        return [(code, name, module)]

    selected = []
    selected_codes = set()
    print(f"\nEnter up to {MAX_SUBJECTS} subject codes.")
    print('Type a code to add, or "finish" (or empty) when done.\n')
    while len(selected) < MAX_SUBJECTS:
        remaining = MAX_SUBJECTS - len(selected)
        prompt = f"Subject code ({len(selected)}/{MAX_SUBJECTS}, {remaining} left) [finish]: "
        raw = input(prompt).strip()
        if not raw or raw.lower() in ("finish", "done", "f", "d"):
            break
        code = raw
        if code not in SUBJECTS:
            print(f"  Unknown code: {code}")
            continue
        if code in selected_codes:
            print(f"  Already selected: {code}")
            continue
        name, module = SUBJECTS[code]
        selected.append((code, name, module))
        selected_codes.add(code)
        print(f"  + {code}  {name}")
        if len(selected) >= MAX_SUBJECTS:
            print(f"  Max of {MAX_SUBJECTS} reached.")
            break

    if not selected:
        print("No subjects selected.")
        return []

    print("\nSelected subjects:")
    for code, name, _ in selected:
        print(f"  {code}  {name}")
    return selected


def _collect_common_options():
    """Collect naming, layout, mode, years, dry-run once for all subjects"""
    print("\nNaming:")
    print("  1  Technical  (0620_w24_qp_11.pdf)")
    print("  2  Friendly  (Oct 2024 P11 Q.pdf)")
    naming = NAMING_MODES.get(
        input("Naming (1/2) [1]: ").strip() or "1", DEFAULT_NAMING
    )

    print("\nLayout:")
    print("  1  Folder-wise (one folder per session, as before)")
    print("  2  Single folder (all PDFs in one subject folder, e.g. '0417 IGCSE ICT')")
    flat = input("Layout (1/2) [1]: ").strip() == "2"

    print("\nModes:")
    print(
        "  1  Full range (fallbacks: bestexamhelp -> xtremepapers -> dynamic -> pastpapers.co -> Cambridge Assistant -> papacambridge)"
    )
    print("  2  Single year from one specific source only")
    mode = input("Mode (1/2): ").strip()

    if mode == "2":
        year = int(input("Year (e.g. 2024): ").strip())
        print("\nSources:")
        print("  1  bestexamhelp (primary)")
        print("  2  pastpapers.co")
        print("  3  xtremepapers")
        print("  4  dynamic (DynamicPapers)")
        print("  5  primary (PapaCambridge)")
        src = input("Source (1-5): ").strip()
        if src not in SOURCES:
            print("Unknown source")
            return None
        only = SOURCES[src]
        dry = input("Dry run? (y/n): ").strip().lower() in ("y", "yes")
        return {
            "mode": 2,
            "year_from": year,
            "year_to": year,
            "only_source": only,
            "naming": naming,
            "flat": flat,
            "dry": dry,
        }

    year_from = int(input("Year from (e.g. 2014): ").strip())
    year_to = int(input("Year to   (e.g. 2026): ").strip())
    dry = input("Dry run? (y/n): ").strip().lower() in ("y", "yes")
    return {
        "mode": 1,
        "year_from": year_from,
        "year_to": year_to,
        "only_source": None,
        "naming": naming,
        "flat": flat,
        "dry": dry,
    }


def _run_one(code, name, module, opts):
    """Run a single subject with the shared options. Returns (code, ok, error)"""
    try:
        print(f"\n========== STARTING {code} ({name}) ==========")
        if opts["mode"] == 2:
            module.run(
                opts["year_from"],
                opts["year_to"],
                opts["dry"],
                only_source=opts["only_source"],
                naming=opts["naming"],
                flat=opts["flat"],
            )
        else:
            module.run(
                opts["year_from"],
                opts["year_to"],
                opts["dry"],
                naming=opts["naming"],
                flat=opts["flat"],
            )
        print(f"========== FINISHED {code} ==========")
        return code, True, None
    except Exception as e:
        print(f"========== FAILED {code}: {e} ==========")
        traceback.print_exc()
        return code, False, str(e)


def main():
    selected = _select_subjects()
    if not selected:
        return

    opts = _collect_common_options()
    if opts is None:
        return

    if len(selected) == 1:
        code, name, module = selected[0]
        _run_one(code, name, module, opts)
        return

    # Multiple subjects so run in parallel
    print(f"\nStarting {len(selected)} subjects in parallel (max workers={len(selected)})...")
    results = []
    with ThreadPoolExecutor(max_workers=len(selected)) as ex:
        futures = {
            ex.submit(_run_one, code, name, module, opts): code
            for code, name, module in selected
        }
        for fut in as_completed(futures):
            results.append(fut.result())

    print("\n========== ALL SUBJECTS COMPLETE ==========")
    for code, ok, err in sorted(results):
        status = "OK" if ok else f"FAILED ({err})"
        print(f"  {code}: {status}")


if __name__ == "__main__":
    with run_log():
        main()
