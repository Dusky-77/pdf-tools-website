"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import {
  ChevronLeft,
  ChevronRight,
  FileWarning,
  Loader2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPdfjs } from "@/lib/pdf-preview";
import { cn } from "@/lib/utils";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;

/**
 * In-page PDF viewer backed by pdf.js. Unlike an <iframe> pointing at the
 * blob, this renders identically in every browser — including iOS Safari and
 * Android Chrome, where inline PDFs are unreliable — and only keeps one page
 * rasterised in memory at a time.
 *
 * The component is remounted (via `key`) for every new compile, so `bytes`
 * is treated as immutable for the lifetime of the instance.
 */
export function PdfCanvasPreview({
  bytes,
  className,
}: {
  bytes: Uint8Array;
  className?: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [rendering, setRendering] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hostWidth, setHostWidth] = useState(0);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);

  const applyZoom = useCallback((next: number) => {
    const clamped = Math.min(
      MAX_ZOOM,
      Math.max(MIN_ZOOM, Math.round(next * 100) / 100)
    );
    if (clamped === zoomRef.current) return;
    zoomRef.current = clamped;
    setZoom(clamped);
    setRendering(true);
  }, []);

  // Ctrl/Cmd + wheel (and trackpad pinch, which Chrome reports as ctrl+wheel)
  // zooms the preview instead of the browser page. Plain wheel scrolls inside
  // the preview; once the preview cannot scroll further (or the pointer is on
  // the toolbar), the event is cancelled instead of scrolling the page behind
  // it — `overscroll-behavior` does not cover non-scrollable or edge cases.
  // The listener must be non-passive so preventDefault actually works.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        const step = event.deltaY < 0 ? 0.1 : -0.1;
        applyZoom(zoomRef.current + step);
        return;
      }
      if (event.deltaY === 0) return;
      const scroller = host.querySelector<HTMLElement>("[data-pdf-scroll]");
      const target = event.target as Node | null;
      if (!scroller || !target || !scroller.contains(target)) {
        event.preventDefault();
        return;
      }
      const canScroll = scroller.scrollHeight > scroller.clientHeight + 1;
      const goingDown = event.deltaY > 0;
      const atTop = scroller.scrollTop <= 0;
      const atBottom =
        scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1;
      if (!canScroll || (goingDown && atBottom) || (!goingDown && atTop)) {
        event.preventDefault();
      }
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, [applyZoom]);

  // Load the document once.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await getPdfjs();
        const loaded = await pdfjs.getDocument({ data: new Uint8Array(bytes) })
          .promise;
        if (cancelled) {
          void loaded.destroy().catch(() => undefined);
          return;
        }
        docRef.current = loaded;
        setDoc(loaded);
        setNumPages(loaded.numPages);
      } catch (err) {
        if (cancelled) return;
        console.warn("LaTeX PDF preview failed to load", err);
        setError(
          "The preview could not be rendered here. The PDF itself was produced — use the PDF button to download it."
        );
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // already finished
      }
      renderTaskRef.current = null;
      if (docRef.current) {
        void docRef.current.destroy().catch(() => undefined);
        docRef.current = null;
      }
    };
  }, [bytes]);

  // Track the available width so the page is re-rendered crisply on resize.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const next = Math.floor(host.clientWidth);
        if (next > 0) setHostWidth(next);
      });
    };
    measure();
    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(measure)
        : null;
    observer?.observe(host);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Render the current page to a JPEG data URL.
  useEffect(() => {
    if (!doc || hostWidth === 0) return;
    let cancelled = false;
    const pageNumber = Math.max(1, Math.min(page, numPages || 1));
    const baseWidth = Math.min(Math.max(hostWidth - 24, 240), 860);
    const displayWidth = Math.round(baseWidth * zoom);
    const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
    const targetWidth = Math.min(3000, Math.round(displayWidth * dpr));

    (async () => {
      try {
        renderTaskRef.current?.cancel();
        const pdfPage = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = pdfPage.getViewport({ scale: 1 });
        const viewport = pdfPage.getViewport({
          scale: targetWidth / base.width,
        });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) throw new Error("Canvas 2D is not available");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const task = pdfPage.render({ canvasContext: ctx, viewport });
        renderTaskRef.current = task;
        await task.promise;
        renderTaskRef.current = null;
        if (cancelled) return;
        const url = canvas.toDataURL("image/jpeg", 0.9);
        canvas.width = 0;
        canvas.height = 0;
        pdfPage.cleanup();
        setImageUrl(url);
        setRendering(false);
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === "RenderingCancelledException") return;
        console.warn("LaTeX PDF preview failed to render", err);
        setError(
          "This page could not be rendered. Use the PDF button to download the document instead."
        );
        setRendering(false);
      }
    })();

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel();
      } catch {
        // already finished
      }
      renderTaskRef.current = null;
    };
  }, [doc, page, numPages, hostWidth, zoom]);

  const baseWidth = Math.min(Math.max(hostWidth - 24, 240), 860);
  const displayWidth = Math.round(baseWidth * zoom);
  const goTo = (next: number) => {
    const clamped = Math.max(1, Math.min(next, numPages || 1));
    if (clamped === page) return;
    setRendering(true);
    setPage(clamped);
  };

  return (
    <div
      ref={hostRef}
      data-pdf-preview
      className={cn(
        "relative flex h-[58vh] min-h-[420px] w-full flex-col bg-muted/40 lg:h-[calc(100dvh-27rem)]",
        className
      )}
    >
      <div
        data-pdf-scroll
        className="relative flex-1 overflow-auto overscroll-contain p-3"
      >
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <FileWarning className="h-6 w-6 text-amber-500" />
            <p className="max-w-xs">{error}</p>
          </div>
        ) : imageUrl ? (
          <div className="flex min-h-full items-start justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl}
              alt={`PDF page ${page}`}
              draggable={false}
              className="h-auto max-w-none rounded-md bg-white shadow-lg ring-1 ring-black/5"
              style={{ width: displayWidth }}
            />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Rendering preview…
          </div>
        )}

        {rendering && imageUrl && !error && (
          <div className="pointer-events-none absolute inset-0 flex items-start justify-center bg-background/20 pt-6">
            <span className="flex items-center gap-1.5 rounded-full border border-border/60 bg-background/95 px-3 py-1 text-xs font-medium shadow-sm">
              <Loader2 className="h-3 w-3 animate-spin" />
              Rendering page {page}…
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/50 bg-background/85 px-2 py-1.5">
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => applyZoom(zoom - 0.1)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            data-tooltip="Zoom out (Ctrl + scroll down)"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <button
            type="button"
            onClick={() => applyZoom(1)}
            data-tooltip="Reset zoom to fit"
            aria-label="Reset zoom"
            className="min-w-11 rounded-md px-1 text-xs font-medium tabular-nums text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {Math.round(zoom * 100)}%
          </button>
          <Button
            size="sm"
            variant="outline"
            className="h-7 px-2"
            onClick={() => applyZoom(zoom + 0.1)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            data-tooltip="Zoom in (Ctrl + scroll up)"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
        </div>

        {numPages > 1 && !error ? (
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2"
              onClick={() => goTo(page - 1)}
              disabled={page <= 1 || rendering}
              aria-label="Previous page"
              data-tooltip="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              Page {page} of {numPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2"
              onClick={() => goTo(page + 1)}
              disabled={page >= numPages || rendering}
              aria-label="Next page"
              data-tooltip="Next page"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <span className="pr-1 text-[11px] text-muted-foreground">
            Ctrl + scroll to zoom
          </span>
        )}
      </div>
    </div>
  );
}
