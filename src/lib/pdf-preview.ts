"use client";

/**
 * Client-side PDF page thumbnails via pdf.js (single document load).
 */

let workerConfigured = false;

export async function getPdfjs() {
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
  void _concurrency;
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

export type ThumbnailQueue = {
  /** Subscribe to the thumbnail for a zero-based page index. Returns an unsubscribe fn. */
  request(pageIndex: number, cb: (url: string) => void): () => void;
  destroy(): void;
};

/**
 * On-demand thumbnail renderer for large documents. Unlike
 * `renderAllThumbnails`, nothing is rendered until a card asks for it, only
 * one page is rendered at a time and each page yields back to the browser
 * before the next one starts — so scrolling and dragging stay smooth even on
 * low-end devices. Results are cached (data URLs) for the lifetime of the
 * queue.
 */
export function createThumbnailQueue(
  data: ArrayBuffer,
  totalPages: number,
  maxWidth = 144
): ThumbnailQueue {
  const cache = new Map<number, string>();
  const waiting = new Map<number, Set<(url: string) => void>>();
  const pending: number[] = [];
  let docPromise: Promise<import("pdfjs-dist").PDFDocumentProxy> | null = null;
  let destroyed = false;
  let running = false;

  async function renderOne(pageIndex: number): Promise<void> {
    let url = "";
    try {
      if (!docPromise) {
        const pdfjs = await getPdfjs();
        const copy = data.slice(0);
        docPromise = pdfjs.getDocument({ data: new Uint8Array(copy) }).promise;
      }
      const doc = await docPromise;
      if (destroyed) return;
      if (pageIndex < 0 || pageIndex >= Math.min(totalPages, doc.numPages)) {
        throw new Error("page out of range");
      }
      const page = await doc.getPage(pageIndex + 1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(maxWidth / base.width, 2) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.ceil(viewport.width));
      canvas.height = Math.max(1, Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d", { alpha: false });
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        url = canvas.toDataURL("image/jpeg", 0.78);
      }
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    } catch (err) {
      console.warn(`Thumb page ${pageIndex + 1} failed`, err);
    }
    if (destroyed) return;
    cache.set(pageIndex, url);
    const subs = waiting.get(pageIndex);
    waiting.delete(pageIndex);
    subs?.forEach((cb) => {
      try {
        cb(url);
      } catch {
        /* subscriber went away */
      }
    });
  }

  async function pump(): Promise<void> {
    if (running || destroyed) return;
    running = true;
    try {
      while (!destroyed && pending.length > 0) {
        const idx = pending.shift() as number;
        if (!waiting.has(idx)) continue; // nobody is looking at this page anymore
        const cached = cache.get(idx);
        if (cached !== undefined) {
          const subs = waiting.get(idx);
          waiting.delete(idx);
          subs?.forEach((cb) => cb(cached));
          continue;
        }
        await renderOne(idx);
        // Yield to the browser between pages so a long grid of thumbnails
        // never blocks input, scroll or drag frames.
        await new Promise<void>((resolve) => {
          if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(() => resolve());
          } else {
            setTimeout(resolve, 0);
          }
        });
      }
    } finally {
      running = false;
      if (!destroyed && pending.length > 0) void pump();
    }
  }

  return {
    request(pageIndex, cb) {
      const cached = cache.get(pageIndex);
      if (cached !== undefined) {
        cb(cached);
        return () => {};
      }
      let set = waiting.get(pageIndex);
      if (!set) {
        set = new Set();
        waiting.set(pageIndex, set);
      }
      set.add(cb);
      if (!pending.includes(pageIndex)) {
        // Most recent requests are prioritised: they belong to cards the user
        // is looking at right now.
        pending.unshift(pageIndex);
      }
      void pump();
      return () => {
        const live = waiting.get(pageIndex);
        if (!live) return;
        live.delete(cb);
        if (live.size === 0) {
          waiting.delete(pageIndex);
          const at = pending.indexOf(pageIndex);
          if (at >= 0) pending.splice(at, 1);
        }
      };
    },
    destroy() {
      destroyed = true;
      waiting.clear();
      pending.length = 0;
      cache.clear();
      const p = docPromise;
      docPromise = null;
      p?.then((d) => d.destroy()).catch(() => {});
    },
  };
}

export async function renderPageThumbnail(
  data: ArrayBuffer,
  pageNumber: number,
  maxWidth = 160
): Promise<string> {
  const all = await renderAllThumbnails(data, pageNumber, maxWidth);
  return all[pageNumber - 1] || "";
}
