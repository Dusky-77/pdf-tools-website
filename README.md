# PDF Tools & LaTeX

A calm, modern workspace for everyday PDF and LaTeX jobs — split, merge, compress, extract Cambridge markschemes, compile LaTeX, export pages to SVG and flatten PDFs. Everything runs through a local-first browser UI and files are processed briefly, then discarded. No account required.

## Core tools

- **Split** (`/split`) — page ranges (overlaps allowed), custom names, ZIP download.
- **Merge** (`/merge`) — reorder pages or whole files, then combine into one PDF.
- **LaTeX** (`/latex`) — compile with XeLaTeX, pdfLaTeX or LaTeX with live preview.
- **Markscheme** (`/markscheme`) — Cambridge-only question, mark and guidance extraction with TXT, Markdown, CSV, JSON and PDF exports.
- **PDF → SVG** (`/convert`) — per-page vector export via PyMuPDF.
- **Flatten** (`/flatten`) — vector text outlines or full-page raster at custom DPI.
- **Compress** (`/compress`) — PDF Shrink engine with automatic per-file analysis and an auto-recommended preset (lossless, balanced, aggressive/Ghostscript or screen), editable JPEG quality/DPI/grayscale and metadata/attachment/linearize controls. Every queued PDF keeps its own settings and size delta, with explicit "Apply current to all" sync, original-kept fallback and batch ZIP download.
- **Past Papers** (`/past-papers`) — fetch Cambridge IGCSE, O-Level and A-Level papers.

## Run locally

```bash
npm install
pip install -r requirements.txt
npm run dev
```

Open http://localhost:3000. Python 3 must be on `PATH`; Ghostscript must be bundled under `bin/gs` or available on `PATH`. See `Dockerfile.vercel` for the container setup.

Visitor analytics use Vercel Web Analytics (`@vercel/analytics`), mounted in the root layout. The insights script is served automatically on Vercel once Web Analytics is enabled for the project; it is not available in local development.

## Links

- GitHub: https://github.com/Dusky-77/pdf-tools-website
- Vercel: https://vercel.com/duskys-projects-94e11227

See [`CHANGELOD.md`](./CHANGELOD.md) for updates.
