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

### Container image storage cleanup (Vercel Container Registry)

Every push to `main` builds and pushes a new container image (~0.5–0.8 GB) to the project's Vercel Container Registry (VCR) repository `dockerfile`. Vercel does not delete older images when a new deployment goes live, so they accumulate against the Hobby plan's **10 GB Images Storage** limit. This repository keeps only the image used by the live production deployment:

- `.github/workflows/prune-vcr-images.yml` runs on every push to `main`, on a daily schedule as a safety net, and on manual dispatch.
- `scripts/prune-vcr-images.mjs` waits for the Vercel production deployment of that push to become `READY`, skips cleanup while a newer production deployment is still building, then deletes every image in `dockerfile` except the newest image tagged with the live deployment's commit SHA. It uses `permissions: id-token: write` and exchanges the GitHub Actions OIDC token for a short-lived Vercel CLI token — no long-lived Vercel token is stored in repository secrets.
- The OIDC policy is `github-actions-prune-vcr-images` (ID `pol_d2f90345-b8c9-49b9-b58e-bac226527ae3`): app `vercel-cli`, commands `vcr image ls`, `vcr image rm` and `ls`, permissions `read-write:vcr` and `read:deployment`, scoped to project `pdf-tools-website`, with claims `aud=https://github.com/Dusky-77`, `repository=Dusky-77/pdf-tools-website`, `ref=refs/heads/main`. If the repository owner/name or default branch changes, update the policy with `vercel oidc-policies update`.
- Trade-off: once older images are removed, instant rollback to those older deployments fails because their images no longer exist. Roll forward with a new commit instead.
- Manual/local run: set `VERCEL_TOKEN`, `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID`, then run `node scripts/prune-vcr-images.mjs` for a dry run (prints what would be deleted) and add `--apply` to delete. `node scripts/prune-vcr-images.mjs --help` lists the other optional variables.

### Sending PDFs larger than 4.5 MB (Vercel Blob direct uploads)

Vercel Functions (including containers) accept request bodies up to **4.5 MB** by default. To upload PDFs up to **200 MB** without leaving Vercel, the app uploads large files **directly from the browser to Vercel Blob** and passes only the blob URL to the API routes:

1. In the Vercel dashboard open your project → **Storage** → **Create** → **Blob** (free tier is enough; files are deleted right after processing). Choose **Private** access.
2. Connect the store to the project (Production and Preview).
3. **Enable the read-write token environment variable.** Under the Container preset Vercel sets `BLOB_STORE_ID` but does not inject a `VERCEL_OIDC_TOKEN` into the running container, so the default OIDC-only connection cannot authenticate at runtime. Open the Blob store → **Projects** tab → **⋯** next to the project → **Update Project Connection** → tick **Add a read-write token env var to this connection** → save. (Alternatively add `BLOB_READ_WRITE_TOKEN` manually in Project Settings → Environment Variables using the value from the store's `.env.local` tab.) This adds `BLOB_READ_WRITE_TOKEN` for Production/Preview.
4. **Redeploy** — Vercel only exposes the store's environment variables to deployments created after the connection is updated.

How it behaves once connected:

- Files up to 3.5 MiB are still POSTed directly to `/api/*` (works locally and without Blob).
- Larger files are uploaded straight to Blob from the browser through **presigned uploads** (`uploadPresigned` → `handleUploadPresigned` → `issueSignedToken`), authenticated with `BLOB_READ_WRITE_TOKEN` (or OIDC if the runtime provides it). The API route downloads the blob server-side through `@vercel/blob`'s authenticated `get()` (private stores) or a plain fetch (public stores), processes it, then deletes the blob.
- `/api/blob-upload` reports `{ enabled, auth, runtime, reason? }`. It actually probes `issueSignedToken` before answering, so `enabled` is only true when usable credentials exist. `auth: "oidc"` with `enabled: false` means the store is connected via OIDC only and the container has no OIDC token — add `BLOB_READ_WRITE_TOKEN` as described above and redeploy. Uploads are restricted to PDFs up to 200 MB. Blob URLs are validated to be `https://*.blob.vercel-storage.com` before the server reads them.
- Checking `https://<your-app>/api/blob-upload` in a browser is the quickest way to verify a deployment. Success looks like `{"enabled":true,"auth":"token","runtime":"vercel"}`.
- Locally, if no Blob credentials exist, files of any size are still POSTed directly to `/api/*` because localhost has no 4.5 MB request limit.
- Responses (markscheme JSON, SVG page sets, flattened PDFs) are **streamed**, so they are not cut off by Vercel's 4.5 MB non-streamed response limit.
- Without usable Blob credentials on Vercel, files over the direct limit show a clear message explaining exactly what to enable — they no longer fail with an opaque non-JSON error.

Other Vercel notes:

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

## Motion & animation

Two toggleable motion layers sit on top of the existing UI (both on by default):

- **Welcome intro** — a full-screen constellation of floating document sheets, orbiting tool icons, particles and theme-aware typography. It starts only after the window `load` event and web fonts settle, holds for ~4.1 s, then folds/blurs away in ~0.5 s (about 4.6 s total). Clicking/tapping anywhere, pressing `Esc`, or the "Skip intro" pill dismisses it in under 0.2 s. It plays once on initial load; navigating between tools never replays it.
- **Tool entry transitions** — a short, unique, non-blocking scene whenever a route changes, now playing for **about 2.8 s** with staged choreography and an ambient hover so nothing looks frozen: sheets glide in and snap for Merge, a page slices apart for Split, layers fan then tighten under a stamp for Flatten, code types and compiles into a page for LaTeX, a sheet flips into vector art for PDF → SVG, rows tick for Markscheme, year sheets fan out for Past Papers, a clock sweeps a full turn for History and sliders settle then readjust for Settings. The overlay is `pointer-events: none` throughout and unmounts when it finishes, so controls are usable immediately.

Preferences live in **Settings → Motion & Animation** (two switches plus "Preview intro" / "Preview merge" buttons) and persist in `localStorage` under `pdf-tools:motion-prefs`. When the OS requests reduced motion (`prefers-reduced-motion: reduce`), both layers are automatically suppressed, the stored switches are left untouched, previews are disabled and Settings shows a notice.

Code lives in `src/lib/motion-prefs.ts` (store, `useSyncExternalStore` hooks, reduced-motion detection), `src/components/motion/welcome-intro.tsx` + `welcome-intro-scene.tsx`, `src/components/motion/tool-transition-layer.tsx` + `tool-transition-scenes.tsx`; both layers are mounted once in `src/app/layout.tsx`. Animations use GPU-friendly `transform`, `opacity`, `clip-path` and a sparing `filter: blur()`; theme colours come from the existing CSS variables.

## Scripts

| CLI                                       | Web                                   |
| ----------------------------------------- | ------------------------------------- |
| PDF splitter `main.py`                  | `/split`                            |
| `ptos.py`                               | `/convert`                          |
| `flattener.py`                          | `/flatten`                          |
| `ms_extractor.py <file.pdf> [--pretty]` | `/markscheme` (`/api/markscheme`) |

Temporary upload directories are deleted after conversion. The extractor prints JSON to stdout (diagnostics only on stderr); `pymupdf.no_recommend_layout()` is called to keep PyMuPDF's stdout hint from polluting the JSON channel.
