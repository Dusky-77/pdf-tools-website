"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist";
import { ChevronLeft, ChevronRight, FileWarning, Loader2, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getPdfjs } from "@/lib/pdf-preview";
import { cn } from "@/lib/utils";

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 3;
const PAGE_GAP = 14;
const MAX_CANVAS_WIDTH = 2200;

type PageSize = { width: number; height: number };

/**
 * Single page of the continuous PDF view. Pages only rasterise while they are
 * near the viewport (900 px of overscan) so a 100-page document still opens
 * instantly and memory stays bounded.
 */
function PdfPageView({
  doc,
  pageNumber,
  width,
  height,
}: {
  doc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  height: number;
}) {
  const holderRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const taskRef = useRef<RenderTask | null>(null);
  const [near, setNear] = useState(
    () => typeof IntersectionObserver === "undefined"
  );
  const [rendered, setRendered] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder || typeof IntersectionObserver === "undefined") return;
    const scroller = holder.closest("[data-pdf-scroll]");
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        if (entry.isIntersecting) {
          setNear(true);
        } else {
          // Far outside the viewport: drop the bitmap to keep memory small.
          const canvas = canvasRef.current;
          if (canvas) {
            canvas.width = 0;
            canvas.height = 0;
          }
          setRendered(false);
          setNear(false);
        }
      },
      { root: scroller instanceof Element ? scroller : null, rootMargin: "1200px 0px" }
    );
    observer.observe(holder);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near || width <= 0) return;
    let cancelled = false;

    (async () => {
      try {
        const pdfPage = await doc.getPage(pageNumber);
        if (cancelled) return;
        const canvas = canvasRef.current;
        if (!canvas) return;

        const base = pdfPage.getViewport({ scale: 1 });
        const dpr = Math.min(Math.max(window.devicePixelRatio || 1, 1), 2);
        const targetWidth = Math.min(MAX_CANVAS_WIDTH, Math.round(width * dpr));
        const viewport = pdfPage.getViewport({ scale: targetWidth / base.width });

        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const ctx = canvas.getContext("2d", { alpha: false });
        if (!ctx) throw new Error("Canvas 2D is not available");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const task = pdfPage.render({ canvasContext: ctx, viewport });
        taskRef.current = task;
        await task.promise;
        if (cancelled) return;
        taskRef.current = null;
        pdfPage.cleanup();
        setRendered(true);
        setFailed(false);
      } catch (err) {
        if (cancelled) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === "RenderingCancelledException") return;
        console.warn("LaTeX PDF preview failed to render page", pageNumber, err);
        setFailed(true);
      }
    })();

    return () => {
      cancelled = true;
      try {
        taskRef.current?.cancel();
      } catch {
        // already finished
      }
      taskRef.current = null;
    };
  }, [near, doc, pageNumber, width]);

  return (
    <div
      ref={holderRef}
      data-pdf-page={pageNumber}
      className="relative shrink-0 overflow-hidden rounded-md bg-white shadow-lg ring-1 ring-black/5"
      style={{ width, height }}
    >
      {!rendered && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-muted text-muted-foreground/70">
          {failed ? (
            <>
              <FileWarning className="h-5 w-5" />
              <span className="px-4 text-center text-[11px]">
                Page {pageNumber} could not be rendered here.
              </span>
            </>
          ) : (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              <span className="text-[11px]">Page {pageNumber}</span>
            </>
          )}
        </div>
      )}
      <canvas
        ref={canvasRef}
        aria-label={`PDF page ${pageNumber}`}
        role="img"
        className={cn(
          "absolute inset-0 block h-full w-full transition-opacity duration-300",
          rendered ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  );
}

/**
 * In-page PDF viewer backed by pdf.js. Unlike an <iframe> pointing at the blob,
 * this renders identically in every browser — including iOS Safari and Android
 * Chrome, where inline PDFs are unreliable — and shows the document as one
 * continuously scrolling stack of pages instead of a page-at-a-time viewer.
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
  const scrollerRef = useRef<HTMLDivElement>(null);
  const docRef = useRef<PDFDocumentProxy | null>(null);

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [pageSizes, setPageSizes] = useState<PageSize[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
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

  // Load the document once, then fetch every page's aspect ratio so the
  // placeholders have the right height before their pixels are ready.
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
        setCurrentPage(1);

        const sizes: PageSize[] = [];
        for (let index = 1; index <= loaded.numPages; index += 1) {
          const page = await loaded.getPage(index);
          const viewport = page.getViewport({ scale: 1 });
          sizes.push({ width: viewport.width, height: viewport.height });
          page.cleanup();
          if (cancelled) return;
        }
        setPageSizes(sizes);
      } catch (err) {
        if (cancelled) return;
        console.warn("LaTeX PDF preview failed to load", err);
        setError(
          "The preview could not be rendered here. The PDF itself was produced — use the PDF button to download it."
        );
      }
    })();

    return () => {
      cancelled = true;
      if (docRef.current) {
        void docRef.current.destroy().catch(() => undefined);
        docRef.current = null;
      }
    };
  }, [bytes]);

  // Track the available width so pages are re-rendered crisply on resize.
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
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(host);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Keep the "Page X of N" label in sync with the continuous scroller.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const pages = scroller.querySelectorAll<HTMLElement>("[data-pdf-page]");
      if (!pages.length) return;
      const probe = scroller.scrollTop + 40;
      let next = 1;
      pages.forEach((element, index) => {
        if (element.offsetTop <= probe) next = index + 1;
      });
      setCurrentPage((previous) => (previous === next ? previous : next));
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [pageSizes.length]);

  const baseWidth = Math.min(Math.max(hostWidth - 24, 240), 860);
  const displayWidth = Math.round(baseWidth * zoom);

  const scrollToPage = (next: number) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const clamped = Math.max(1, Math.min(next, numPages || 1));
    const target = scroller.querySelector<HTMLElement>(
      `[data-pdf-page="${clamped}"]`
    );
    if (!target) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroller.scrollTo({
      top: target.offsetTop - 12,
      behavior: reduce ? "auto" : "smooth",
    });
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
        ref={scrollerRef}
        data-pdf-scroll
        className="relative flex-1 overflow-auto overscroll-contain p-3"
      >
        {error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-sm text-muted-foreground">
            <FileWarning className="h-6 w-6 text-warning" />
            <p className="max-w-xs">{error}</p>
          </div>
        ) : doc && numPages > 0 ? (
          <div className="flex flex-col items-center">
            {Array.from({ length: numPages }, (_, index) => {
              const size = pageSizes[index];
              const ratio = size ? size.height / size.width : 1.4142;
              return (
                <div
                  key={index}
                  style={{
                    marginBottom: index === numPages - 1 ? 0 : PAGE_GAP,
                  }}
                >
                  <PdfPageView
                    doc={doc}
                    pageNumber={index + 1}
                    width={displayWidth}
                    height={Math.round(displayWidth * ratio)}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
            Rendering preview…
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

        {numPages > 0 && !error ? (
          <div className="flex items-center gap-3">
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2"
              onClick={() => scrollToPage(currentPage - 1)}
              disabled={currentPage <= 1}
              aria-label="Previous page"
              data-tooltip="Previous page"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="text-xs tabular-nums text-muted-foreground">
              Page {currentPage} of {numPages}
            </span>
            <Button
              size="sm"
              variant="outline"
              className="h-7 px-2"
              onClick={() => scrollToPage(currentPage + 1)}
              disabled={currentPage >= numPages}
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
