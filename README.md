# PDF Tools

Modern web UI for local PDF workflows:

1. **Split** — page ranges (overlaps allowed), custom names, ZIP download (`pdf-lib`)
2. **Markscheme Extractor** — Cambridge-only (CAIE) mark scheme parser: every question, answer, mark allocation, examiner guidance and page reference, with search/filters and TXT / Markdown / CSV / JSON / PDF exports (`pdf-lib`, `PyMuPDF`)
3. **PDF → SVG** — per-page vector export via PyMuPDF
4. **Flatten** — vector text outlining with Ghostscript, preserving embedded images and transparency; optional full-page raster mode

## Stack

- Next.js (App Router) + TypeScript + Tailwind v4
- Framer Motion, next-themes (Light / Dark / Midnight / Haze)
- Zustand, Sonner, Lucide, Radix
- pdf-lib (split + per-question PDF extraction), pdfjs-dist (page previews)
- PyMuPDF / `scripts/ptos.py` (PDF → SVG) and `scripts/ms_extractor.py` (mark scheme extraction)
- Ghostscript / `scripts/flattener.py` (PDF flattening)

## Setup

```bash
npm install
pip install -r requirements.txt
npm run dev
```

Open http://localhost:3000

Python 3 must be on `PATH`. Ghostscript must be bundled under `bin/gs` or available on `PATH`.

## Deploying to Vercel (Python + Ghostscript)

The default Vercel Next.js runtime is Node-only. It does not contain `python3`, PyMuPDF, Pillow or Ghostscript, so `/api/markscheme`, `/api/pdf-to-svg` and `/api/pdf-flatten` fail there with `Python not found on PATH` even though they work locally.

The repository ships a `Dockerfile.vercel` at its root that fixes this in the **same repository, same Vercel project and same deployment URL**:

- Base image `node:22-trixie-slim` (Node 22 for Next.js).
- `python3` + a virtualenv with `requirements.txt` (PyMuPDF, Pillow), placed first on `PATH` so the existing `spawn("python3", ...)` calls in the API routes resolve to it.
- `ghostscript` 10.05.1 (the verified release for the flattener's soft-mask image check) and `poppler-utils` (`pdftoppm`) from Debian.
- The app is built inside the image and served with `next start` on port 80.

Vercel selects the Container preset automatically when it sees `Dockerfile.vercel`, taking precedence over the detected Next.js preset. Just commit/push (or redeploy). If the project still builds as Next.js, open **Project Settings → Build & Development Settings → Framework Preset** and choose **Container**, then redeploy. No environment variables, extra projects or code changes are required.

Notes:

- **Request size limit:** Vercel Functions (including containers) accept request bodies up to **4.5 MB** by default. Larger PDFs return `413 FUNCTION_PAYLOAD_TOO_LARGE` before the Python code runs; the UI now explains this instead of showing a generic error. Use smaller/individual PDFs, or on Pro enable the 20 MiB beta limit (Fluid compute + 4 GB performance memory + `VERCEL_SUPPORT_LARGE_REQUEST_BODY=1`).
- **Response size limit:** non-streamed responses are also capped at 4.5 MB (e.g. very large PDF-to-SVG page sets).
- **Cold starts:** the first request after the container has scaled down takes a few seconds longer while the image starts. Local `npm run dev` is unchanged and still uses your local Python + Ghostscript.

## Flattening behavior

The `/api/pdf-flatten` route runs `scripts/flattener.py`.

**Vector Outlines** uses Ghostscript's PDF 1.7 writer to convert text to vector paths. Form fields and annotations are baked first with PyMuPDF. Embedded images remain image objects and image downsampling is disabled. The flattener now verifies that every source image placement using a PDF soft mask is still present in the output; if Ghostscript drops one, the damaged output is deleted and the job fails with a clear message instead of returning a broken PDF.

For the supplied Chapter 4 test PDF, Ghostscript 10.08.0 silently omitted soft-masked diagram images on pages 146–151. Ghostscript 10.05.1 passed the same test and retained the diagrams at their original pixel dimensions. The flattener therefore prefers a system Ghostscript found on `PATH` over the bundled copy, so a verified version can be selected. Install Ghostscript 10.05.1 and ensure it is on `PATH` if the bundled 10.08.0 build fails image verification.

**Full Raster** is separate: it converts selected pages into images at the chosen DPI. It is not resolution-independent and should only be used when fully rasterized pages are required.

## Markscheme Extractor (`/markscheme`)

`/api/markscheme` runs `scripts/ms_extractor.py` (PyMuPDF) and returns structured JSON. It accepts multiple PDFs (one request per file) and **only Cambridge (CAIE) mark schemes**:

- Non-Cambridge files (AQA, Edexcel, OCR, IB… or generic PDFs) return `NOT_CAMBRIDGE` with a clear reason shown in the queue.
- Cambridge PDFs with no parseable mark scheme content (e.g. question papers, scanned image-only files) return `NO_QUESTIONS`.
- Cambridge identity comes from UCLES/Cambridge markers, an official CAIE filename, or the unmistakable `Question | Answer | Marks | Guidance` layout with `ALLOW / REJECT / IGNORE` vocabulary when cover pages were stripped (flagged as inferred).

Supported layouts:

| Layout                                                                                                                              | How it is parsed                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modern bordered tables (`Question / Answer / Marks [/ Notes or Guidance]`)                                                        | `page.find_tables(strategy="lines")`, headers mapped by column x-range, spacer columns collapsed, continuation rows merged                                  |
| Legacy table booklets (e.g. topic-compiled sciences)                                                                                | Same bordered-table parser                                                                                                                                    |
| Older flowing-text mark schemes (left-hand question numbers, `(a)(i)` sub-parts, `[n]` marks, `[Total: n]`, section headings) | Word/row positional parser; marks read from `[n]`, `n @ m marks`, `(n)` or prose when no mark column exists (flagged `marksEstimated` with a warning) |
| MCQ answer keys                                                                                                                     | Single-column `Question / Answer / Marks` tables and legacy two-column `Question Number / Key` grids                                                      |
| Multi-paper bundles (yearlies with repeated cover pages)                                                                            | Cover pages split the file into separate documents, each parsed and selectable in the UI                                                                      |

Extraction output per document: metadata (syllabus code, title, component, session/year, level, max mark, paper title), per-question records (`label`, `answer`, `marks`, `guidance`, `extra`, `guidanceTags`, `pages`, `section`), question groups, MCQ key, stats, warnings (e.g. extracted marks sum differs from the cover's maximum) and `capabilities` flags. The UI always lists every option but disables ones the current file cannot support (no guidance column, not an MCQ, single group, no page refs…).

Features: drag & drop multi-PDF queue with per-file status and rejection reasons, bundle document tabs, search with highlighting, marks / guidance-tag filters, sort by marks, show/hide marks, guidance and page references, grouping dividers, MCQ key grid, copy question / copy all, TXT / Markdown / CSV / JSON / PDF downloads (respecting options and filters), per-question PDF page extraction and a ZIP of all per-question PDFs (`pdf-lib`), plus an "everything" ZIP with per-document `pdf` (clean, print-ready), `_source.pdf` (original pages), `txt/md/csv/json` and a manifest. The queue card is clickable anywhere and each completed file has its own PDF download that honours the Options panel, while the "everything" ZIP exports every file in full. Scrolling uses a capped momentum ease (no CSS smooth-scroll conflicts) and every scrollbar has theme-coloured arrow buttons at both ends. Filter menus, tooltips, confirmation dialogs and collapsible panels are themed with spring animations, hovering tooltips follow the active theme instead of the OS dark box, and warning/MCQ colours are tuned for the light and Haze themes.

## Scripts

| CLI                                       | Web                                   |
| ----------------------------------------- | ------------------------------------- |
| PDF splitter `main.py`                  | `/split`                            |
| `ptos.py`                               | `/convert`                          |
| `flattener.py`                          | `/flatten`                          |
| `ms_extractor.py <file.pdf> [--pretty]` | `/markscheme` (`/api/markscheme`) |

Temporary upload directories are deleted after conversion. The extractor prints JSON to stdout (diagnostics only on stderr); `pymupdf.no_recommend_layout()` is called to keep PyMuPDF's stdout hint from polluting the JSON channel.
