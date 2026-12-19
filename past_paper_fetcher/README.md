# Past Paper Fetcher

Download Cambridge IGCSE / O-Level / A-Level past papers (QP, MS, ER, Inserts) from multiple free sources with automatic fallbacks.

## Supported subjects

### IGCSE / O-Level

| Code | Subject |
|------|---------|
| 0610 | IGCSE Biology |
| 5090 | O-Level Biology |
| 0620 | IGCSE Chemistry |
| 5070 | O-Level Chemistry |
| 0625 | IGCSE Physics |
| 5054 | O-Level Physics |
| 0580 | IGCSE Mathematics |
| 4024 | O-Level Mathematics |
| 0606 | IGCSE Additional Mathematics |
| 4037 | O-Level Additional Mathematics |
| 0478 | IGCSE Computer Science |
| 2210 | O-Level Computer Science |
| 0452 | IGCSE Accounting |
| 7707 | O-Level Accounting |
| 0455 | IGCSE Economics |
| 2281 | O-Level Economics |
| 0417 | IGCSE ICT |
| 0450 | IGCSE Business Studies (also pulls **0264** when year ≥ 2027) |
| 7115 | O-Level Business Studies (also pulls **7081** when year ≥ 2027) |
| 0264 | IGCSE Business (2027+) |
| 7081 | O-Level Business (2027+) |
| 0493 | IGCSE Islamiyat |
| 2058 | O-Level Islamiyat |
| 0448 | IGCSE Pakistan Studies |
| 2059 | O-Level Pakistan Studies |
| 0680 | IGCSE Environmental Management |
| 5014 | O-Level Environmental Management |
| 0460 | IGCSE Geography |
| 2217 | O-Level Geography |
| 0495 | IGCSE Sociology |
| 2251 | O-Level Sociology |

### A-Level

| Code | Subject |
|------|---------|
| 9700 | A-Level Biology |
| 9701 | A-Level Chemistry |
| 9702 | A-Level Physics |
| 9709 | A-Level Mathematics |
| 9231 | A-Level Further Mathematics |
| 9618 | A-Level Computer Science |
| 9706 | A-Level Accounting |
| 9708 | A-Level Economics |
| 9609 | A-Level Business |
| 9626 | A-Level Information Technology (ICT) |
| 9696 | A-Level Geography |
| 9699 | A-Level Sociology |
| 9990 | A-Level Psychology |

## Features

- Downloads QP + MS + ER + Inserts (controlled by `WANT` in `common/config/settings.py`)
- **Multi-subject mode**: select up to 5 subjects at once and run them in parallel
- Skips already-downloaded papers
- Multithreaded with delays
- Automatic fallbacks: bestexamhelp → xtremepapers → pastpapers.co → DynamicPapers → Cambridge Assistant → **PapaCambridge (last)**
- Mode 2: single year from one chosen source only (no fallback chain)
- Year-aware paper sets
- Two naming styles:
  - 1: technical style (`0620_w24_qp_11.pdf`)
  - 2: friendly style (`Oct 2024 P11 Q.pdf`)
- **Layout choice**:
  - 1: folder-wise (one folder per session)
  - 2: single folder named after the subject (e.g. `0417 IGCSE ICT/`)
- Yearly merges: QP / MS per paper, plus ER Yearlies and IN Yearlies
- Business code migration: selecting 0450 or 7115 with `year_to ≥ 2027` automatically also fetches the new codes 0264/7081

## Setup

```bash
pip install -r requirements.txt
```

## Run

```bash
python main.py
```

### Single subject

1. Choose **n** when asked “Fetch multiple subjects?”
2. Enter one subject code
3. Follow the prompts for naming, layout, mode and years

### Multiple subjects (parallel)

1. Choose **y** when asked “Fetch multiple subjects?”
2. Enter subject codes one by one (max 5)
3. Type `finish` (or press Enter) when done
4. Set naming/layout/mode/years **once** and they apply to every selected subject
5. All selected subjects run in parallel

## Controlling what is downloaded

Edit `common/config/settings.py`:

```python
WANT = {"qp", "ms", "er", "in"}   # example
```

Supported kinds: `qp`, `ms`, `er`, `in` (also `in1` / `in2` / `i2` for Geography).
