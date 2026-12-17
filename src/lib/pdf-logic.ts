/**
 * Core PDF range helpers (from original CLI).
 * Web UI allows overlapping ranges when the user wants multiple parts that share pages.
 * Skipped pages = pages not covered by ANY range.
 */

export type PageRange = {
  start: number;
  end: number;
  id: string;
  customName?: string;
};

export function parseRange(s: string, total: number): { start: number; end: number } {
  const cleaned = s.trim().replace(/\s/g, "");
  if (!cleaned.includes("-")) {
    throw new Error("Use format start-end, e.g. 2-9");
  }
  const parts = cleaned.split("-");
  if (parts.length !== 2) {
    throw new Error("Use format start-end, e.g. 2-9");
  }
  const start = parseInt(parts[0], 10);
  const end = parseInt(parts[1], 10);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    throw new Error("Start and end must be integers");
  }
  if (start < 1) throw new Error("Pages start at 1");
  if (end > total) throw new Error(`End page ${end} exceeds total pages ${total}`);
  if (start > end) throw new Error("Start must be <= end");
  return { start, end };
}

export function pagesOverlap(
  a: { start: number; end: number },
  b: { start: number; end: number }
): boolean {
  return !(a.end < b.start || b.end < a.start);
}

export function usedPages(ranges: { start: number; end: number }[]): Set<number> {
  const used = new Set<number>();
  for (const { start, end } of ranges) {
    for (let p = start; p <= end; p++) used.add(p);
  }
  return used;
}

export function formatSkipped(skipped: number[]): string {
  if (skipped.length === 0) return "";
  const chunks: string[] = [];
  let a = skipped[0];
  let prev = skipped[0];
  for (let i = 1; i < skipped.length; i++) {
    const p = skipped[i];
    if (p === prev + 1) {
      prev = p;
    } else {
      chunks.push(a !== prev ? `${a}-${prev}` : String(a));
      a = prev = p;
    }
  }
  chunks.push(a !== prev ? `${a}-${prev}` : String(a));
  return chunks.join(", ");
}

export function getSkippedPages(
  total: number,
  ranges: { start: number; end: number }[]
): number[] {
  const used = usedPages(ranges);
  const skipped: number[] = [];
  for (let p = 1; p <= total; p++) {
    if (!used.has(p)) skipped.push(p);
  }
  return skipped;
}

export function defaultPartName(
  base: string,
  index: number,
  start: number,
  end: number
): string {
  return `${base}_part${String(index).padStart(2, "0")}_p${start}-${end}`;
}

/** Validate bounds only — overlaps are allowed in the web UI. */
export function validateNewRange(
  newRange: { start: number; end: number },
  total: number
): string | null {
  if (newRange.start < 1 || newRange.end > total || newRange.start > newRange.end) {
    return "Invalid page range";
  }
  return null;
}
