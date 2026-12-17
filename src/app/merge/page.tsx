"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent as ReactChangeEvent,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Upload,
  Files,
  X,
  Plus,
  Trash2,
  Download,
  Loader2,
  CheckCircle2,
  Sparkles,
  GripVertical,
  ListOrdered,
  RotateCcw,
  Merge,
} from "lucide-react";
import { toast } from "sonner";
import { PDFDocument } from "pdf-lib";
import { saveAs } from "file-saver";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { cn, formatBytes, safeFilename } from "@/lib/utils";
import {
  createThumbnailQueue,
  type ThumbnailQueue,
} from "@/lib/pdf-preview";
import {
  type MergeSource,
  type OrderItem,
  allItemsForSource,
  baseName,
  pageIndexOf,
  parseOrderText,
  parsePageId,
  sameOrder,
  serializeOrder,
  sourceIdOf,
  uniqueAlias,
} from "@/lib/merge-logic";

const MAX_FILE_BYTES = 200 * 1024 * 1024;
/** Thumbnail width in CSS pixels × DPR budget; small enough to stay cheap. */
const THUMB_WIDTH = 144;

const SOURCE_COLORS = [
  { dot: "bg-sky-500", badge: "bg-sky-600", bottom: "bg-sky-600/90 text-white" },
  { dot: "bg-violet-500", badge: "bg-violet-600", bottom: "bg-violet-600/90 text-white" },
  { dot: "bg-emerald-500", badge: "bg-emerald-600", bottom: "bg-emerald-600/90 text-white" },
  { dot: "bg-amber-500", badge: "bg-amber-600", bottom: "bg-amber-600/90 text-white" },
  { dot: "bg-rose-500", badge: "bg-rose-600", bottom: "bg-rose-600/90 text-white" },
  { dot: "bg-cyan-600", badge: "bg-cyan-700", bottom: "bg-cyan-700/90 text-white" },
  { dot: "bg-orange-500", badge: "bg-orange-600", bottom: "bg-orange-600/90 text-white" },
  { dot: "bg-fuchsia-500", badge: "bg-fuchsia-600", bottom: "bg-fuchsia-600/90 text-white" },
];

type Source = MergeSource & {
  size: number;
  arrayBuffer: ArrayBuffer;
  colorIndex: number;
};

/** Grid geometry snapshot taken once when a drag starts (document coords). */
type GridMetrics = {
  left: number;
  top: number;
  cols: number;
  cardW: number;
  cardH: number;
  gapX: number;
  gapY: number;
};

type DragInternal = {
  uid: string;
  pointerId: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  pos: number;
  restCount: number;
  metrics: GridMetrics | null;
};

type DragState = {
  uid: string;
  pos: number;
};

type MergeResult = {
  name: string;
  blob: Blob;
  size: number;
  pages: number;
};

/**
 * Subscribe to a page thumbnail. When `targetRef` points at a DOM node the
 * thumbnail is only requested while the card is near the viewport, so large
 * documents render lazily as you scroll instead of all at once.
 */
function usePageThumb(
  queue: ThumbnailQueue | undefined,
  pageIndex: number,
  targetRef: RefObject<Element | null> | null
): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!queue) return;
    let unsub: (() => void) | null = null;
    const el = targetRef?.current ?? null;
    if (!el || typeof IntersectionObserver === "undefined") {
      unsub = queue.request(pageIndex, setUrl);
      return () => unsub?.();
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (!unsub) unsub = queue.request(pageIndex, setUrl);
          } else if (unsub) {
            unsub();
            unsub = null;
          }
        }
      },
      { rootMargin: "600px 0px" }
    );
    io.observe(el);
    return () => {
      io.disconnect();
      unsub?.();
    };
  }, [queue, pageIndex, targetRef]);

  return url;
}

type PageCardProps = {
  uid: string;
  pageIndex: number;
  sourceName: string;
  sourceNumber: number;
  colorIndex: number;
  queue: ThumbnailQueue | undefined;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>, uid: string) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>, uid: string) => void;
  onRemove: (uid: string) => void;
};

/**
 * A single page card, memoized: moving the drag ghost or typing in the order
 * box no longer re-renders every card in the grid.
 */
const PageCard = memo(function PageCard({
  uid,
  pageIndex,
  sourceName,
  sourceNumber,
  colorIndex,
  queue,
  onPointerDown,
  onKeyDown,
  onRemove,
}: PageCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const thumb = usePageThumb(queue, pageIndex, cardRef);
  const color = SOURCE_COLORS[colorIndex % SOURCE_COLORS.length];
  const pageNumber = pageIndex + 1;

  return (
    <div
      ref={cardRef}
      data-uid={uid}
      role="button"
      tabIndex={0}
      aria-label={`Page ${pageNumber} of file ${sourceNumber}, ${sourceName}. Drag to reorder, arrow keys move it, Delete removes it.`}
      onPointerDown={(e) => onPointerDown(e, uid)}
      onKeyDown={(e) => onKeyDown(e, uid)}
      className={cn(
        "group relative flex aspect-[3/4] min-h-[4.5rem] cursor-grab touch-manipulation select-none flex-col overflow-hidden rounded-xl border border-border/60 bg-muted/20 text-left shadow-sm transition-[border-color] duration-150 hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:cursor-grabbing sm:min-h-0"
      )}
    >
      <div className="relative w-full flex-1 overflow-hidden bg-white dark:bg-zinc-900">
        {thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={thumb}
            alt=""
            decoding="async"
            className="pointer-events-none h-full w-full select-none object-contain object-top"
            draggable={false}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground/50">
            …
          </div>
        )}
      </div>

      <span
        className={cn(
          "pointer-events-none absolute left-1.5 top-1.5 flex h-5 min-w-5 items-center justify-center rounded-md px-1 text-[10px] font-bold text-white shadow-sm",
          color.badge
        )}
      >
        {sourceNumber}
      </span>

      <button
        type="button"
        aria-label={`Remove page ${pageNumber} of ${sourceName} from the merged PDF`}
        title="Remove from merged PDF"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onRemove(uid);
        }}
        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-md bg-background/95 text-muted-foreground opacity-100 shadow-sm transition-colors hover:bg-destructive hover:text-destructive-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>

      <span
        data-drag-handle
        title="Drag to reorder"
        aria-hidden="true"
        className="absolute right-8 top-1 flex h-6 w-6 touch-none cursor-grab items-center justify-center rounded-md border border-border/60 bg-background/95 text-muted-foreground shadow-sm opacity-100 [@media(pointer:fine)]:opacity-0 [@media(pointer:fine)]:group-hover:opacity-100 [@media(pointer:fine)]:group-focus-within:opacity-100"
      >
        <GripVertical className="h-3.5 w-3.5" />
      </span>

      <div
        className={cn(
          "pointer-events-none flex items-center justify-center py-0.5 text-[10px] font-semibold",
          color.bottom
        )}
      >
        {sourceNumber} · p{pageNumber}
      </div>
    </div>
  );
});

/** Floating card that follows the pointer while dragging. Positioned via a
 *  direct DOM transform so pointer moves never re-render React. */
function DragGhost({
  ghostRef,
  queue,
  pageIndex,
  sourceNumber,
}: {
  ghostRef: RefObject<HTMLDivElement | null>;
  queue: ThumbnailQueue | undefined;
  pageIndex: number;
  sourceNumber: number;
}) {
  const thumb = usePageThumb(queue, pageIndex, null);
  return (
    <div ref={ghostRef} className="pointer-events-none fixed left-0 top-0 z-[100]">
      <div className="w-28 -translate-x-1/2 -translate-y-1/2 rotate-3 overflow-hidden rounded-xl border border-primary/60 bg-card shadow-xl shadow-primary/25 sm:w-32">
        <div className="relative aspect-[3/4] w-full overflow-hidden bg-white dark:bg-zinc-900">
          {thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumb}
              alt=""
              decoding="async"
              className="h-full w-full object-contain object-top"
              draggable={false}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground/50">
              …
            </div>
          )}
        </div>
        <div className="flex items-center justify-center bg-primary py-1 text-[10px] font-semibold text-primary-foreground">
          {sourceNumber} · p{pageIndex + 1}
        </div>
      </div>
    </div>
  );
}

/**
 * Work out the insertion slot from cached grid geometry — no DOM reads or
 * `getBoundingClientRect` calls per pointer move. `curPos` is the placeholder
 * position among the `restCount` cards (the dragged card excluded), so rest
 * card `i` currently sits at slot `i < curPos ? i : i + 1`.
 */
function computeInsertPos(
  px: number,
  py: number,
  curPos: number,
  restCount: number,
  m: GridMetrics
): number {
  for (let i = 0; i < restCount; i += 1) {
    const slot = i < curPos ? i : i + 1;
    const top = m.top + Math.floor(slot / m.cols) * (m.cardH + m.gapY);
    const left = m.left + (slot % m.cols) * (m.cardW + m.gapX);
    if (py < top) return i;
    if (py <= top + m.cardH && px < left + m.cardW / 2) return i;
  }
  return restCount;
}

export default function MergePage() {
  const [sources, setSources] = useState<Source[]>([]);
  const [order, setOrder] = useState<OrderItem[]>([]);
  // The text panel shows the serialised order until the user types; then
  // `draftText` holds their edits until they apply or revert them.
  const [draftText, setDraftText] = useState("");
  const [textDirty, setTextDirty] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<MergeResult | null>(null);
  const [outputName, setOutputName] = useState("");
  const [drag, setDrag] = useState<DragState | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragInternal | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const ghostRef = useRef<HTMLDivElement>(null);
  // Thumbnail queues live in state so cards can read them during render; the
  // ref is only used by event handlers and the unmount cleanup.
  const [queues, setQueues] = useState<Map<string, ThumbnailQueue>>(
    () => new Map()
  );
  const queuesCleanupRef = useRef(queues);
  const orderRef = useRef(order);

  useEffect(() => {
    queuesCleanupRef.current = queues;
  }, [queues]);

  useEffect(() => {
    orderRef.current = order;
  }, [order]);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      queuesCleanupRef.current.forEach((q) => q.destroy());
      queuesCleanupRef.current.clear();
    };
  }, []);

  const sourceById = useMemo(
    () => new Map(sources.map((s) => [s.id, s])),
    [sources]
  );
  const sourceNumberById = useMemo(
    () => new Map(sources.map((s, i) => [s.id, i + 1])),
    [sources]
  );
  const orderCountBySource = useMemo(() => {
    const m = new Map<string, number>();
    for (const it of order) {
      const sid = sourceIdOf(it.pageId);
      m.set(sid, (m.get(sid) ?? 0) + 1);
    }
    return m;
  }, [order]);

  const totalSourcePages = useMemo(
    () => sources.reduce((sum, s) => sum + s.totalPages, 0),
    [sources]
  );
  const usedSourceCount = useMemo(() => {
    const ids = new Set(order.map((it) => sourceIdOf(it.pageId)));
    return ids.size;
  }, [order]);

  const defaultOutputName = sources[0]
    ? `${baseName(sources[0].name) || "merged"}_merged`
    : "merged";

  const derivedText = useMemo(
    () => serializeOrder(order, sources),
    [order, sources]
  );
  const orderText = textDirty ? draftText : derivedText;

  const parsed = useMemo(() => {
    if (sources.length === 0) return null;
    return parseOrderText(orderText, sources);
  }, [orderText, sources]);

  const parsedMatchesOrder = useMemo(() => {
    if (!parsed || !parsed.ok) return false;
    return sameOrder(parsed.items, order);
  }, [parsed, order]);

  const canApply =
    !!parsed && parsed.ok && textDirty && !isProcessing && !loadingFiles;

  // ---------------------------------------------------------------------
  // Adding / removing files
  // ---------------------------------------------------------------------

  const addFiles = useCallback(async (fileList: File[]) => {
    const pdfFiles = fileList.filter(
      (f) => f.type.includes("pdf") || f.name.toLowerCase().endsWith(".pdf")
    );
    if (pdfFiles.length === 0) {
      toast.error("Please choose PDF files");
      return;
    }
    setLoadingFiles(true);
    let added = 0;
    try {
      for (const f of pdfFiles) {
        if (f.size > MAX_FILE_BYTES) {
          toast.error(`${f.name} is too large (max 200 MB per file)`);
          continue;
        }
        try {
          const buf = await f.arrayBuffer();
          const pdf = await PDFDocument.load(buf.slice(0), {
            ignoreEncryption: true,
          });
          const totalPages = pdf.getPageCount();
          if (totalPages === 0) {
            toast.error(`${f.name} has 0 pages`);
            continue;
          }
          const id = crypto.randomUUID();
          // Thumbnails are NOT rendered up-front: each card asks the queue for
          // its page only when it scrolls into view (see usePageThumb).
          const queue = createThumbnailQueue(buf.slice(0), totalPages, THUMB_WIDTH);
          setQueues((prev) => {
            const next = new Map(prev);
            next.set(id, queue);
            return next;
          });
          setSources((prev) => {
            const usedColors = new Set(prev.map((s) => s.colorIndex));
            let colorIndex = 0;
            while (
              colorIndex < SOURCE_COLORS.length &&
              usedColors.has(colorIndex)
            ) {
              colorIndex += 1;
            }
            if (colorIndex >= SOURCE_COLORS.length) {
              colorIndex = prev.length % SOURCE_COLORS.length;
            }
            const src: Source = {
              id,
              name: f.name,
              alias: uniqueAlias(
                f.name,
                prev.map((s) => s.alias)
              ),
              size: f.size,
              totalPages,
              arrayBuffer: buf,
              colorIndex,
            };
            return [...prev, src];
          });
          setOrder((prev) => [...prev, ...allItemsForSource(id, totalPages)]);
          setResult(null);
          setTextDirty(false);
          added += 1;
        } catch (e) {
          console.error(e);
          toast.error(`Failed to read ${f.name}`);
        }
      }
    } finally {
      setLoadingFiles(false);
    }
    if (added > 0) {
      toast.success(`Added ${added} PDF${added > 1 ? "s" : ""}`);
    }
  }, []);

  const onInputChange = (e: ReactChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) void addFiles(files);
  };

  const handleRootDragOver = (e: ReactDragEvent<HTMLDivElement>) => {
    if (Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      if (!dragOver) setDragOver(true);
    }
  };

  const handleRootDragLeave = (e: ReactDragEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || !e.currentTarget.contains(next)) setDragOver(false);
  };

  const handleRootDrop = (e: ReactDragEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    if (!Array.from(e.dataTransfer.types).includes("Files")) return;
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length > 0) void addFiles(files);
  };

  const removeSource = (sourceId: string) => {
    if (isProcessing) return;
    queuesCleanupRef.current.get(sourceId)?.destroy();
    setQueues((prev) => {
      if (!prev.has(sourceId)) return prev;
      const next = new Map(prev);
      next.delete(sourceId);
      return next;
    });
    setSources((prev) => prev.filter((s) => s.id !== sourceId));
    setOrder((prev) => prev.filter((it) => sourceIdOf(it.pageId) !== sourceId));
    setResult(null);
    setTextDirty(false);
  };

  const clearAll = () => {
    if (isProcessing) return;
    queuesCleanupRef.current.forEach((q) => q.destroy());
    setQueues(new Map());
    setSources([]);
    setOrder([]);
    setResult(null);
    setTextDirty(false);
    setDraftText("");
    setOutputName("");
    toast.message("Cleared");
  };

  const appendAllPages = (sourceId: string) => {
    const src = sourceById.get(sourceId);
    if (!src || isProcessing) return;
    setOrder((prev) => [...prev, ...allItemsForSource(src.id, src.totalPages)]);
    setResult(null);
    setTextDirty(false);
    toast.success(`Appended all ${src.totalPages} pages of ${src.name}`);
  };

  const resetOrder = () => {
    if (isProcessing || sources.length === 0) return;
    const next = sources.flatMap((s) => allItemsForSource(s.id, s.totalPages));
    setOrder(next);
    setResult(null);
    setTextDirty(false);
    toast.message("Order reset to the original file sequence");
  };

  // ---------------------------------------------------------------------
  // Per-page edits (remove / keyboard move / apply text order)
  // ---------------------------------------------------------------------

  const removeItem = useCallback(
    (uid: string) => {
      if (isProcessing) return;
      setOrder((prev) => prev.filter((it) => it.uid !== uid));
      setResult(null);
      setTextDirty(false);
    },
    [isProcessing]
  );

  const moveBy = useCallback(
    (uid: string, delta: number) => {
      if (isProcessing) return;
      setOrder((prev) => {
        const idx = prev.findIndex((it) => it.uid === uid);
        const nextIdx = idx + delta;
        if (idx < 0 || nextIdx < 0 || nextIdx >= prev.length) return prev;
        const copy = [...prev];
        const [item] = copy.splice(idx, 1);
        copy.splice(nextIdx, 0, item);
        return copy;
      });
      setResult(null);
      setTextDirty(false);
    },
    [isProcessing]
  );

  const applyTextOrder = () => {
    if (!parsed || !parsed.ok) return;
    setOrder(parsed.items);
    setTextDirty(false);
    setResult(null);
    toast.success(`Order updated · ${parsed.items.length} pages`);
  };

  // ---------------------------------------------------------------------
  // Pointer drag-and-drop reordering
  // ---------------------------------------------------------------------

  const handleCardPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, uid: string) => {
      if (isProcessing || loadingFiles || dragRef.current) return;
      const target = e.target as HTMLElement;
      if (target.closest("button")) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // On touch screens only the grip handle starts a drag so the page can
      // still be scrolled by swiping over the cards.
      if (e.pointerType === "touch" && !target.closest("[data-drag-handle]")) {
        return;
      }
      e.preventDefault();

      const current: DragInternal = {
        uid,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        active: false,
        pos: 0,
        restCount: Math.max(0, orderRef.current.length - 1),
        metrics: null,
      };
      dragRef.current = current;
      let rafId = 0;

      /** Snapshot the grid geometry once per drag (document coordinates). */
      const measureGrid = (): GridMetrics | null => {
        const grid = gridRef.current;
        if (!grid) return null;
        const cs = getComputedStyle(grid);
        const cols = cs.gridTemplateColumns.split(" ").filter(Boolean).length || 1;
        const gapX = parseFloat(cs.columnGap) || 0;
        const gapY = parseFloat(cs.rowGap) || 0;
        const first = grid.querySelector<HTMLElement>("[data-uid]");
        if (!first) return null;
        const r = first.getBoundingClientRect();
        const gr = grid.getBoundingClientRect();
        return {
          left: gr.left + (parseFloat(cs.paddingLeft) || 0) + window.scrollX,
          top: gr.top + (parseFloat(cs.paddingTop) || 0) + window.scrollY,
          cols,
          gapX,
          gapY,
          cardW: r.width,
          cardH: r.height,
        };
      };

      const applyFrame = () => {
        rafId = 0;
        const cur = dragRef.current;
        if (!cur || !cur.active) return;
        // Move the ghost via its own transform — no React render involved.
        const g = ghostRef.current;
        if (g) {
          g.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
        }
        if (cur.metrics) {
          const next = computeInsertPos(
            cur.x + window.scrollX,
            cur.y + window.scrollY,
            cur.pos,
            cur.restCount,
            cur.metrics
          );
          if (next !== cur.pos) {
            cur.pos = next;
            setDrag({ uid: cur.uid, pos: next });
          }
        }
      };

      const onMove = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        cur.x = ev.clientX;
        cur.y = ev.clientY;
        if (!cur.active) {
          if (Math.hypot(ev.clientX - cur.startX, ev.clientY - cur.startY) < 6) {
            return;
          }
          cur.active = true;
          cur.metrics = measureGrid();
          const idx = orderRef.current.findIndex((it) => it.uid === cur.uid);
          cur.pos = idx < 0 ? 0 : Math.min(idx, cur.restCount);
          setDrag({ uid: cur.uid, pos: cur.pos });
        }
        ev.preventDefault();
        // Coalesce pointer moves into one update per animation frame.
        if (!rafId) rafId = requestAnimationFrame(applyFrame);
      };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
        dragCleanupRef.current = null;
      };

      const finish = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        cleanup();
        dragRef.current = null;
        if (cur.active) {
          const { uid: movedUid, pos } = cur;
          setOrder((prev) => {
            const moved = prev.find((it) => it.uid === movedUid);
            if (!moved) return prev;
            const rest = prev.filter((it) => it.uid !== movedUid);
            const at = Math.max(0, Math.min(pos, rest.length));
            return [...rest.slice(0, at), moved, ...rest.slice(at)];
          });
          setResult(null);
          setTextDirty(false);
        }
        setDrag(null);
      };

      dragCleanupRef.current = cleanup;
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);
    },
    [isProcessing, loadingFiles]
  );

  const handleCardKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>, uid: string) => {
      if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        moveBy(uid, -1);
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        moveBy(uid, 1);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeItem(uid);
      }
    },
    [moveBy, removeItem]
  );

  // Keep the floating ghost at the pointer when React (re)mounts it or when
  // the placeholder position changes mid-drag.
  useEffect(() => {
    if (!drag) return;
    const g = ghostRef.current;
    const cur = dragRef.current;
    if (g && cur) {
      g.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
    }
  }, [drag]);

  // ---------------------------------------------------------------------
  // Merge + download
  // ---------------------------------------------------------------------

  const runMerge = async () => {
    if (order.length === 0 || sources.length === 0) return;
    setIsProcessing(true);
    setProgress(2);
    setResult(null);
    try {
      const out = await PDFDocument.create();
      const loaded = new Map<string, PDFDocument>();
      const usedIds = new Set(order.map((it) => sourceIdOf(it.pageId)));
      for (const s of sources) {
        if (!usedIds.has(s.id)) continue;
        loaded.set(
          s.id,
          await PDFDocument.load(s.arrayBuffer.slice(0), {
            ignoreEncryption: true,
          })
        );
      }

      // Copy consecutive runs from the same source in one call.
      let i = 0;
      while (i < order.length) {
        const srcId = sourceIdOf(order[i].pageId);
        const indices: number[] = [];
        while (i < order.length && sourceIdOf(order[i].pageId) === srcId) {
          indices.push(pageIndexOf(order[i].pageId));
          i += 1;
        }
        const srcDoc = loaded.get(srcId);
        if (!srcDoc) continue;
        // copyPages must be called on the destination document so the copied
        // pages belong to `out`.
        const pages = await out.copyPages(srcDoc, indices);
        pages.forEach((p) => out.addPage(p));
        setProgress(Math.min(99, Math.round((i / order.length) * 96) + 2));
      }

      const bytes = await out.save();
      const blob = new Blob([bytes as unknown as BlobPart], {
        type: "application/pdf",
      });
      const name = `${safeFilename(outputName) || defaultOutputName}.pdf`;
      setResult({ name, blob, size: blob.size, pages: order.length });
      setProgress(100);
      toast.success(
        `Merged ${order.length} page${order.length === 1 ? "" : "s"} into ${name}`
      );
    } catch (e) {
      console.error(e);
      toast.error("Merge failed — one of the PDFs may be damaged or encrypted");
    } finally {
      setIsProcessing(false);
    }
  };

  // ---------------------------------------------------------------------
  // Rendering helpers
  // ---------------------------------------------------------------------

  const renderCards = (items: OrderItem[]) =>
    items.map((item) => {
      const { sourceId, pageIndex } = parsePageId(item.pageId);
      const source = sourceById.get(sourceId);
      if (!source) return null;
      return (
        <PageCard
          key={item.uid}
          uid={item.uid}
          pageIndex={pageIndex}
          sourceName={source.name}
          sourceNumber={sourceNumberById.get(sourceId) ?? 0}
          colorIndex={source.colorIndex}
          queue={queues.get(sourceId)}
          onPointerDown={handleCardPointerDown}
          onKeyDown={handleCardKeyDown}
          onRemove={removeItem}
        />
      );
    });

  const draggedItem = drag ? order.find((it) => it.uid === drag.uid) : undefined;
  const draggedParts = draggedItem ? parsePageId(draggedItem.pageId) : null;
  const draggedSource = draggedParts
    ? sourceById.get(draggedParts.sourceId)
    : undefined;
  const draggedSourceNumber = draggedParts
    ? sourceNumberById.get(draggedParts.sourceId) ?? 0
    : 0;
  const draggedQueue = draggedParts
    ? queues.get(draggedParts.sourceId)
    : undefined;

  // Grid children: while dragging, the dragged card leaves the flow and a
  // dashed placeholder shows where it will land. Cards are memoized, so a
  // placeholder move only shuffles DOM nodes instead of re-rendering cards.
  let gridChildren: ReactNode = null;
  if (drag) {
    const rest = order.filter((it) => it.uid !== drag.uid);
    const at = Math.max(0, Math.min(drag.pos, rest.length));
    gridChildren = (
      <>
        {renderCards(rest.slice(0, at))}
        <div
          key="__drop-placeholder"
          aria-hidden="true"
          className="flex aspect-[3/4] min-h-[4.5rem] items-center justify-center rounded-xl border-2 border-dashed border-primary bg-primary/10 text-[10px] font-semibold uppercase tracking-wide text-primary sm:min-h-0"
        >
          Drop here
        </div>
        {renderCards(rest.slice(at))}
      </>
    );
  } else {
    gridChildren = renderCards(order);
  }

  const multi = sources.length > 1;
  const pages1 = sources[0]?.totalPages ?? 1;
  const pages2 = sources[1]?.totalPages ?? 1;
  const ex1End = Math.min(4, pages1);
  const ex1Multi = ex1End <= 1 ? "1:1" : `1:1-${ex1End}`;
  const ex1Single = pages1 <= 4 ? (pages1 <= 1 ? "1" : `1-${pages1}`) : "1-4";
  const ex2Page = Math.min(7, Math.max(1, pages2));
  const exFirstFile = multi ? `${ex1Multi} 2:${Math.min(3, pages2)} 1:${pages1}` : `${ex1Single} 2`;
  const alias2 = sources[1]?.alias ?? "file name";

  const appendToken = (token: string) => {
    if (isProcessing) return;
    setDraftText((prev) => {
      const base = textDirty ? prev : derivedText;
      const trimmed = base.replace(/\s+$/, "");
      return trimmed ? `${trimmed}\n${token}` : token;
    });
    setTextDirty(true);
  };

  return (
    <div
      className="mx-auto max-w-7xl px-4 py-8 sm:px-6"
      onDragOver={handleRootDragOver}
      onDragLeave={handleRootDragLeave}
      onDrop={handleRootDrop}
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="mb-6 flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Merge workspace</h1>
          <p className="mt-2 text-muted-foreground">
            Upload PDFs, drag pages into the order you want — or type the order
            — then download one combined PDF.
          </p>
        </div>
        {sources.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={clearAll}
            disabled={isProcessing}
          >
            <X className="h-4 w-4" />
            Clear all
          </Button>
        )}
      </motion.div>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="hidden"
        onChange={onInputChange}
      />

      {sources.length === 0 ? (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          onClick={() => !loadingFiles && inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === " ") && !loadingFiles) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={cn(
            "relative flex cursor-pointer flex-col items-center justify-center rounded-3xl border-2 border-dashed p-12 text-center transition-all duration-300 sm:p-16",
            dragOver
              ? "scale-[1.01] border-primary bg-primary/8 shadow-xl shadow-primary/15"
              : "border-border/70 bg-card/40 hover:border-primary/40 hover:bg-card/60"
          )}
        >
          <div
            className={cn(
              "mb-6 flex h-20 w-20 items-center justify-center rounded-2xl transition-all",
              dragOver
                ? "scale-110 bg-primary/20 text-primary"
                : "bg-muted/60 text-muted-foreground"
            )}
          >
            {loadingFiles ? (
              <Loader2 className="h-9 w-9 animate-spin" />
            ) : (
              <Upload className="h-9 w-9" />
            )}
          </div>
          <p className="text-lg font-medium">
            {dragOver
              ? "Drop to add these PDFs"
              : loadingFiles
                ? "Reading PDFs…"
                : "Drag & drop PDF files here"}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Select two or more files to combine — you can add more at any time
          </p>
          <Button
            className="mt-4"
            variant="outline"
            onClick={(e) => {
              e.stopPropagation();
              inputRef.current?.click();
            }}
            disabled={loadingFiles}
          >
            <Files className="h-4 w-4" />
            Browse PDFs
          </Button>
          <p className="mt-4 text-xs text-muted-foreground">
            Everything stays in your browser · up to 200 MB per file
          </p>
        </motion.div>
      ) : (
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
          {/* Main column */}
          <div className="min-w-0 flex-1 space-y-6">
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-4">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
                    {loadingFiles ? (
                      <Loader2 className="h-6 w-6 animate-spin" />
                    ) : (
                      <Files className="h-6 w-6" />
                    )}
                  </div>
                  <div>
                    <p className="font-semibold">
                      {sources.length} PDF{sources.length !== 1 ? "s" : ""} ·{" "}
                      {order.length} merged page
                      {order.length !== 1 ? "s" : ""}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {loadingFiles
                        ? "Reading PDFs…"
                        : dragOver
                          ? "Drop to add more PDFs"
                          : "Drop PDFs anywhere on this page to add more."}
                    </p>
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => inputRef.current?.click()}
                  disabled={loadingFiles || isProcessing}
                >
                  <Plus className="h-4 w-4" />
                  Add PDFs
                </Button>
              </CardContent>
            </Card>

            <AnimatePresence>
              {result && (
                <motion.div
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                >
                  <Card className="border-primary/30 bg-primary/5">
                    <CardContent className="flex flex-wrap items-center justify-between gap-4 p-5">
                      <div className="flex items-center gap-3">
                        <CheckCircle2 className="h-6 w-6 shrink-0 text-primary" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{result.name}</p>
                          <p className="text-sm text-muted-foreground">
                            {result.pages} page{result.pages !== 1 ? "s" : ""} ·{" "}
                            {formatBytes(result.size)}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        onClick={() => saveAs(result.blob, result.name)}
                      >
                        <Download className="h-4 w-4" />
                        Download merged PDF
                      </Button>
                    </CardContent>
                  </Card>
                </motion.div>
              )}
            </AnimatePresence>

            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">Merged page order</CardTitle>
                    <CardDescription>
                      Drag a page onto another to slip it in between. On touch
                      screens, drag from the grip handle. With a page focused,
                      arrow keys move it and Delete removes it.
                    </CardDescription>
                  </div>
                  {sources.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={resetOrder}
                      disabled={isProcessing}
                      title="Restore the original file order with every page included"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset order
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {order.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/70 px-6 py-12 text-center">
                    <p className="font-medium">No pages in the merged PDF</p>
                    <p className="mt-1 max-w-md text-sm text-muted-foreground">
                      Every page was removed. Use “Add all pages” on a file, hit
                      “Reset order”, or type a page order in the Text order
                      panel.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-4"
                      onClick={resetOrder}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset order
                    </Button>
                  </div>
                ) : (
                  <div
                    ref={gridRef}
                    className="grid grid-cols-2 gap-2.5 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-4 xl:grid-cols-5"
                  >
                    {gridChildren}
                  </div>
                )}

                {sources.length > 1 && order.length > 0 && (
                  <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border/40 pt-4 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">Files</span>
                    {sources.map((s, i) => {
                      const color =
                        SOURCE_COLORS[s.colorIndex % SOURCE_COLORS.length];
                      return (
                        <span key={s.id} className="inline-flex items-center gap-1.5">
                          <span
                            className={cn("h-2.5 w-2.5 rounded-full", color.dot)}
                          />
                          <span className="max-w-[14rem] truncate" title={s.name}>
                            {i + 1} · {s.name}
                          </span>
                        </span>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Side panel */}
          <aside className="w-full shrink-0 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:w-80 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 xl:w-96">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ListOrdered className="h-4 w-4 text-primary" />
                  Type the page order
                </CardTitle>
                <CardDescription>
                  Write the pages in the order you want them, like{" "}
                  <code className="font-mono text-foreground">
                    {multi ? "1:1-4 2:3" : "1-4 3"}
                  </code>
                  : pages 1–4 of file 1, then page 3 of file 2. The preview
                  below shows exactly what your text means.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <textarea
                  aria-label="Page order as text"
                  value={orderText}
                  onChange={(e) => {
                    setDraftText(e.target.value);
                    setTextDirty(true);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                      e.preventDefault();
                      if (canApply) applyTextOrder();
                    }
                  }}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  rows={6}
                  placeholder={multi ? "1:1-4 2:3\n1:5" : "1-4 3 2"}
                  className="flex min-h-[8rem] w-full resize-y rounded-xl border border-input bg-background/60 px-3 py-2.5 font-mono text-xs leading-relaxed shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                />

                {orderText.trim() && parsed && !parsed.ok && (
                  <p className="text-xs text-destructive" role="alert">
                    {parsed.error}
                  </p>
                )}

                {parsed && parsed.ok && (
                  <div className="rounded-xl border border-border/50 bg-muted/20 p-2">
                    <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Preview ·{" "}
                        <span className="font-medium text-foreground">
                          {parsed.items.length}
                        </span>{" "}
                        page{parsed.items.length !== 1 ? "s" : ""}
                      </span>
                      {textDirty ? (
                        <span className={parsedMatchesOrder ? undefined : "text-primary"}>
                          {parsedMatchesOrder
                            ? "same as current order"
                            : "not applied yet"}
                        </span>
                      ) : (
                        <span>matches the current order</span>
                      )}
                    </div>
                    <div className="flex max-h-28 flex-wrap gap-1 overflow-y-auto pr-0.5">
                      {parsed.items.slice(0, 80).map((it, idx) => {
                        const { sourceId, pageIndex } = parsePageId(it.pageId);
                        const s = sourceById.get(sourceId);
                        const n = sourceNumberById.get(sourceId) ?? 0;
                        const color =
                          SOURCE_COLORS[(s?.colorIndex ?? 0) % SOURCE_COLORS.length];
                        return (
                          <span
                            key={idx}
                            title={`${s?.name ?? "file"} — page ${pageIndex + 1}`}
                            className={cn(
                              "inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white",
                              color.badge
                            )}
                          >
                            {n}·p{pageIndex + 1}
                          </span>
                        );
                      })}
                      {parsed.items.length > 80 && (
                        <span className="px-1 py-0.5 text-[10px] text-muted-foreground">
                          +{parsed.items.length - 80} more
                        </span>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant={canApply ? "default" : "outline"}
                    className="flex-1"
                    onClick={applyTextOrder}
                    disabled={!canApply}
                    title="Apply the text as the new merged page order (Ctrl+Enter)"
                  >
                    Apply order
                    {canApply && (
                      <span className="ml-1 hidden text-[10px] font-normal opacity-70 sm:inline">
                        Ctrl+Enter
                      </span>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setTextDirty(false)}
                    disabled={!textDirty || isProcessing}
                    title="Discard text edits and show the current order"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Revert
                  </Button>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Quick add — click to put all pages of a file into the text:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {sources.map((s, i) => {
                      const color =
                        SOURCE_COLORS[s.colorIndex % SOURCE_COLORS.length];
                      const token =
                        s.totalPages <= 1 ? `${i + 1}:1` : `${i + 1}:1-${s.totalPages}`;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => appendToken(token)}
                          disabled={isProcessing}
                          title={`Add every page of ${s.name} to the end of the text`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/60 px-2 py-1 font-mono text-[11px] text-foreground transition-colors hover:border-primary/60 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                        >
                          <span className={cn("h-2 w-2 rounded-full", color.dot)} />
                          {token}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1.5 rounded-xl bg-muted/30 p-3 text-[11px] leading-relaxed text-muted-foreground">
                  <p className="font-medium text-foreground">
                    How to read &amp; write it
                  </p>
                  <ul className="space-y-1">
                    <li>
                      <code className="font-mono text-foreground">
                        {multi ? ex1Multi : ex1Single}
                      </code>{" "}
                      — {multi ? `pages 1 to ${ex1End} of file 1` : `pages 1 to ${pages1 <= 4 ? pages1 : 4}`}
                    </li>
                    <li>
                      <code className="font-mono text-foreground">
                        {multi ? `2:${ex2Page}` : "3"}
                      </code>{" "}
                      — {multi ? `only page ${ex2Page} of file 2` : "only page 3"}
                    </li>
                    {multi && (
                      <li>
                        <code className="font-mono text-foreground">2:</code> or{" "}
                        <code className="font-mono text-foreground">2:*</code> —
                        every page of file 2 (its name works too:{" "}
                        <code className="font-mono text-foreground">
                          {alias2}:
                        </code>
                        )
                      </li>
                    )}
                    <li>
                      <code className="font-mono text-foreground">{exFirstFile}</code>{" "}
                      — items are placed one after another, in reading order
                    </li>
                    <li>
                      <code className="font-mono text-foreground">
                        {multi ? "2: 1 3-5" : "1 3-5"}
                      </code>{" "}
                      — a file number at the start of a line applies to the whole
                      line
                    </li>
                  </ul>
                  <p>
                    Words like <code className="font-mono text-foreground">p3</code>,{" "}
                    <code className="font-mono text-foreground">page 1-4</code>,{" "}
                    <code className="font-mono text-foreground">1 - 4</code>, commas,
                    new lines and <code className="font-mono text-foreground"># notes</code>{" "}
                    are all fine too. Typing the same page twice includes it twice.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Files</CardTitle>
                <CardDescription>
                  {sources.length} PDF{sources.length !== 1 ? "s" : ""} ·{" "}
                  {totalSourcePages} page{totalSourcePages !== 1 ? "s" : ""} in
                  total
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {sources.map((s, i) => {
                  const color =
                    SOURCE_COLORS[s.colorIndex % SOURCE_COLORS.length];
                  const inOrder = orderCountBySource.get(s.id) ?? 0;
                  return (
                    <div
                      key={s.id}
                      className="space-y-2 rounded-2xl border border-border/50 bg-muted/20 p-3"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={cn(
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white",
                            color.badge
                          )}
                        >
                          {i + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p
                            className="truncate text-sm font-medium"
                            title={s.name}
                          >
                            {s.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {s.totalPages} page{s.totalPages !== 1 ? "s" : ""} ·{" "}
                            {formatBytes(s.size)} · {inOrder} in order
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-8 flex-1 text-xs"
                          onClick={() => appendAllPages(s.id)}
                          disabled={isProcessing}
                          title="Append every page of this file to the end of the merged order"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add all pages
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-muted-foreground hover:text-destructive"
                          onClick={() => removeSource(s.id)}
                          disabled={isProcessing}
                          title="Remove this file and its pages"
                          aria-label={`Remove ${s.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        In text:{" "}
                        <code className="font-mono text-foreground">
                          {i + 1}:
                        </code>{" "}
                        or{" "}
                        <code className="font-mono text-foreground">
                          {s.alias}:
                        </code>
                      </p>
                    </div>
                  );
                })}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Output</CardTitle>
                <CardDescription>
                  {order.length} page{order.length !== 1 ? "s" : ""} from{" "}
                  {usedSourceCount} file{usedSourceCount !== 1 ? "s" : ""} will
                  be combined in the order shown.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div>
                  <label
                    htmlFor="merge-output-name"
                    className="mb-1.5 block text-xs text-muted-foreground"
                  >
                    File name
                  </label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="merge-output-name"
                      value={outputName}
                      onChange={(e) => setOutputName(e.target.value)}
                      placeholder={defaultOutputName}
                      className="h-10 text-sm"
                      disabled={isProcessing}
                    />
                    <span className="text-sm text-muted-foreground">.pdf</span>
                  </div>
                </div>
                <Button
                  size="lg"
                  variant="glow"
                  className="w-full gap-2"
                  onClick={runMerge}
                  disabled={
                    isProcessing || order.length === 0 || loadingFiles
                  }
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      {progress}%
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Merge PDF
                    </>
                  )}
                </Button>
                {isProcessing && (
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <motion.div
                      className="h-full rounded-full bg-primary"
                      animate={{ width: `${progress}%` }}
                      transition={{ type: "spring", stiffness: 80, damping: 20 }}
                    />
                  </div>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      )}

      {dragOver && sources.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[90] flex items-start justify-center bg-primary/5 pt-24 backdrop-blur-[1px]">
          <div className="flex items-center gap-2.5 rounded-2xl border border-primary/40 bg-background/95 px-5 py-3 text-sm font-medium shadow-xl shadow-primary/15">
            <Merge className="h-4 w-4 text-primary" />
            Drop PDFs to add them to the merge
          </div>
        </div>
      )}

      {typeof document !== "undefined" &&
        drag &&
        draggedParts &&
        draggedSource &&
        createPortal(
          <DragGhost
            ghostRef={ghostRef}
            queue={draggedQueue}
            pageIndex={draggedParts.pageIndex}
            sourceNumber={draggedSourceNumber}
          />,
          document.body
        )}
    </div>
  );
}
