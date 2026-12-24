# Changelog

## Thursday, 24 December 2026

- **10:40 AM** — Updated Discord link unfurl metadata & OG banner, replaced favicon/tab title, simplified `README.md`.
- **01:37 PM** — Integrated the `pdfshrink` compression engine as a full Compress PDF tool:
  - Added the ported engine in `scripts/pdfshrink/` and `scripts/shrink_pdf.py` (pikepdf/qpdf object-stream + Flate optimization, Pillow selective JPEG/DPI/grayscale recompression, optional Ghostscript `ebook`/`screen`/`printer` presets, metadata/attachment stripping, linearization, page filtering, password/corrupt/empty error handling, and keep-original fallback when output is not smaller). Added `pikepdf>=9.0` to `requirements.txt` and container import check.
  - Added `/api/pdf-compress` (multipart or Blob upload, streamed PDF response with `X-Input-Bytes`/`X-Output-Bytes`/`X-Ratio`/`X-Reverted`/`X-GS-Used` headers) and `/compress` page with drag/drop batch queue, five profiles, JPEG quality/DPI/grayscale controls, metadata/attachment/linearize switches, before/after size delta, single download and batch ZIP download.
  - Wired the tool into the home page cards/CTA, primary and mobile nav, welcome orbit, tool-transition scenes (new Compress scene), custom `PdfShrinkIcon`, Discord Component Embed (text + button, payload 1,425 bytes) and regenerated the 1200×630 OG banner with Compress subtitle/chip. Audited focus rings, sticky sidebar overflow and reduced-motion handling.
  - Verified against real multi-page, image-heavy, already-compressed, corrupt, empty and non-PDF samples (valid outputs, expected size behavior/reverts, structured JSON errors); `npx tsc --noEmit`, `npm run lint`, `npm run build`, and local production server checks for `/compress`, `/api/pdf-compress`, icon/OG/manifest assets and metadata all passed.
