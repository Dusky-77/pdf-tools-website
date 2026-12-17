"use client";

/**
 * Client-side PDF page thumbnails via pdf.js (single document load).
 */

let workerConfigured = false;

async function getPdfjs() {
  const pdfjs = await import("pdfjs-dist");
  if (!workerConfigured) {
    // Match installed package version; CDN worker avoids Turbopack path issues
    const v = pdfjs.version || "4.10.38";
    pdfjs.GlobalWorkerOptions.workerSrc = `https://unpkg.com/pdfjs-dist@${v}/build/pdf.worker.min.mjs`;
    workerConfigured = true;
  }
  return pdfjs;
}

/** Render all page thumbnails from one document instance */
export async function renderAllThumbnails(
  data: ArrayBuffer,
  totalPages: number,
  maxWidth = 160,
  _concurrency = 2,
  onProgress?: (done: number, total: number) => void
): Promise<string[]> {
  const pdfjs = await getPdfjs();
  // Fresh copy — getDocument may transfer the buffer
  const copy = data.slice(0);
  const doc = await pdfjs.getDocument({ data: new Uint8Array(copy) }).promise;
  const urls: string[] = [];

  try {
    const count = Math.min(totalPages, doc.numPages);
    for (let pageNumber = 1; pageNumber <= count; pageNumber++) {
      try {
        const page = await doc.getPage(pageNumber);
        const base = page.getViewport({ scale: 1 });
        const scale = maxWidth / base.width;
        const viewport = page.getViewport({ scale: Math.min(scale, 2) });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) {
          urls.push("");
        } else {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page.render({
            canvasContext: ctx,
            viewport,
          }).promise;
          urls.push(canvas.toDataURL("image/jpeg", 0.85));
        }
      } catch (err) {
        console.warn(`Thumb page ${pageNumber} failed`, err);
        urls.push("");
      }
      onProgress?.(pageNumber, count);
    }
    // Pad if totalPages > doc.numPages
    while (urls.length < totalPages) urls.push("");
  } finally {
    await doc.destroy();
  }

  return urls;
}

export async function renderPageThumbnail(
  data: ArrayBuffer,
  pageNumber: number,
  maxWidth = 160
): Promise<string> {
  const all = await renderAllThumbnails(data, pageNumber, maxWidth);
  return all[pageNumber - 1] || "";
}
