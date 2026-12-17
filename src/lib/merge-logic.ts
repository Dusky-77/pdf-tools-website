/**
 * Pure helpers for the PDF Merger: page-order identity, text-order parsing
 * and text-order serialisation.
 *
 * A merged page is identified by `OrderItem`:
 *   - `uid`    unique instance id (the same source page may appear twice)
 *   - `pageId` `<sourceId>:<zeroBasedPageIndex>` (parsed by index, never split
 *              on the first colon because source ids are uuids)
 */

export type MergeSource = {
  id: string;
  name: string;
  alias: string;
  totalPages: number;
};

export type OrderItem = {
  uid: string;
  pageId: string;
};

export function makeUid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function pageIdOf(sourceId: string, pageNumber: number): string {
  return `${sourceId}:${pageNumber - 1}`;
}

export function parsePageId(pageId: string): { sourceId: string; pageIndex: number } {
  const i = pageId.lastIndexOf(":");
  const sourceId = i >= 0 ? pageId.slice(0, i) : pageId;
  const pageIndex = i >= 0 ? parseInt(pageId.slice(i + 1), 10) : 0;
  return { sourceId, pageIndex: Number.isNaN(pageIndex) ? 0 : pageIndex };
}

export function sourceIdOf(pageId: string): string {
  return parsePageId(pageId).sourceId;
}

export function pageIndexOf(pageId: string): number {
  return parsePageId(pageId).pageIndex;
}

/** File name without its `.pdf` extension, used as a human alias. */
export function baseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, "").trim();
}

/** Create a unique, human-friendly alias for a newly added file. */
export function uniqueAlias(fileName: string, existing: string[]): string {
  const base = baseName(fileName).replace(/\s+/g, " ") || "file";
  const taken = new Set(existing.map((a) => a.toLowerCase()));
  let candidate = base;
  let n = 2;
  // Numeric aliases are reserved for 1-based file numbers.
  while (taken.has(candidate.toLowerCase()) || /^\d+$/.test(candidate)) {
    candidate = `${base}-${n}`;
    n += 1;
  }
  return candidate;
}

export function allItemsForSource(sourceId: string, totalPages: number): OrderItem[] {
  const items: OrderItem[] = [];
  for (let p = 1; p <= totalPages; p += 1) {
    items.push({ uid: makeUid(), pageId: pageIdOf(sourceId, p) });
  }
  return items;
}

/**
 * Resolve a file prefix (`"2"`, `"Chapter 5"`, `"Chapter 5.pdf"`) to a source.
 * Returns null when the prefix does not match any loaded file.
 */
export function resolveSourcePrefix(
  prefix: string,
  sources: MergeSource[]
): { source: MergeSource | null; numericOutOfRange: boolean } {
  const p = prefix.trim();
  if (!p) return { source: null, numericOutOfRange: false };
  if (/^\d+$/.test(p)) {
    const n = parseInt(p, 10);
    if (n >= 1 && n <= sources.length) {
      return { source: sources[n - 1], numericOutOfRange: false };
    }
    return { source: null, numericOutOfRange: true };
  }
  const lower = p.toLowerCase();
  const bare = lower.replace(/\.pdf$/, "");
  const match = sources.find(
    (s) => s.alias.toLowerCase() === lower || baseName(s.name).toLowerCase() === bare
  );
  return { source: match ?? null, numericOutOfRange: false };
}

export type ParseOrderResult =
  | { ok: true; items: OrderItem[] }
  | { ok: false; error: string };

const RANGE_RE = /^(\d+)(?:[-–](\d+))?$/;

/**
 * Parse a text description of the merged page order.
 *
 * Syntax:
 *   - whitespace, commas, semicolons and newlines separate tokens
 *   - `N` or `N-M` is a page (or inclusive page range) within a file; a lone
 *     `*` means every page of the current file
 *   - when several files are loaded, prefix tokens with the 1-based file
 *     number or its alias: `2:1-4`, `Chapter 5:1-3`
 *   - a line may start with a file prefix that applies to every token on that
 *     line: `2: 1-3 7 9-10`
 *   - `#` starts a comment that runs to the end of the line
 *   - a line that is only a file prefix (`2:`) means all pages of that file
 *   - forgiving extras: unicode dashes, spaces around dashes (`1 - 4`), an
 *     optional `p`/`pg`/`page` prefix (`p3`, `p1-4`) and trailing full stops
 */
export function parseOrderText(text: string, sources: MergeSource[]): ParseOrderResult {
  const items: OrderItem[] = [];
  if (sources.length === 0) {
    return { ok: false, error: "Add at least one PDF before entering a page order." };
  }
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let li = 0; li < lines.length; li += 1) {
    const lineNo = li + 1;
    // Forgiving normalisation: unify dashes, glue spaces around a range
    // ("1 - 4" -> "1-4") and drop full stops that end a token.
    let raw = lines[li]
      .replace(/#.*$/, "")
      .replace(/[–—−]/g, "-")
      .replace(/(\d)\s*-\s*(\d)/g, "$1-$2")
      .replace(/\s+/g, " ")
      .trim();
    if (!raw) continue;
    // A line like "2 - 4" (no file prefix) can end up looking like a range
    // once trimmed, which is what we want; strip a trailing "." though.
    raw = raw.replace(/\.(?=\s|$)/g, "");

    let lineSource: MergeSource | null = null;
    let rest = raw;
    const firstColon = raw.indexOf(":");
    if (firstColon > 0) {
      const prefix = raw.slice(0, firstColon).trim();
      const { source, numericOutOfRange } = resolveSourcePrefix(prefix, sources);
      if (source) {
        lineSource = source;
        rest = raw.slice(firstColon + 1).trim();
      } else if (numericOutOfRange) {
        return {
          ok: false,
          error: `Line ${lineNo}: there is no file ${prefix} (loaded files: 1–${sources.length}).`,
        };
      } else if (/^[^:]+:$/.test(raw)) {
        return {
          ok: false,
          error: `Line ${lineNo}: file "${prefix}" was not found. Use a file number (1–${sources.length}) or its name before the colon.`,
        };
      }
    }

    const tokens = rest.split(/[\s,;]+/).filter(Boolean);
    if (tokens.length === 0) {
      if (lineSource) {
        items.push(...allItemsForSource(lineSource.id, lineSource.totalPages));
        continue;
      }
      return {
        ok: false,
        error: `Line ${lineNo}: file "${raw.replace(/:$/, "").trim()}" was not found. Use a file number (1–${sources.length}) or its name before the colon.`,
      };
    }

    for (const token of tokens) {
      let source: MergeSource | null = lineSource;
      let rangePart = token;
      const colon = token.lastIndexOf(":");
      if (colon > 0) {
        const prefix = token.slice(0, colon);
        const { source: resolved, numericOutOfRange } = resolveSourcePrefix(prefix, sources);
        if (!resolved) {
          return {
            ok: false,
            error: numericOutOfRange
              ? `Line ${lineNo}: there is no file ${prefix} (loaded files: 1–${sources.length}).`
              : `Line ${lineNo}: file "${prefix}" was not found.`,
          };
        }
        source = resolved;
        rangePart = token.slice(colon + 1);
      }

      if (!source) {
        if (sources.length === 1) {
          source = sources[0];
        } else {
          return {
            ok: false,
            error: `Line ${lineNo}: "${token}" needs a file prefix because ${sources.length} files are loaded — write e.g. 2:${token}.`,
          };
        }
      }

      if (rangePart === "" || rangePart === "*") {
        // "2:" or "2:*" (or just "*" with one file): every page of that file.
        items.push(...allItemsForSource(source.id, source.totalPages));
        continue;
      }

      // Optional "p", "pg", "page" prefix ("p3", "pg 1-4").
      const cleaned = rangePart.replace(/^(?:page|pg|p)\.?/i, "");
      const m = RANGE_RE.exec(cleaned);
      if (!m) {
        return {
          ok: false,
          error: `Line ${lineNo}: cannot read "${token}". Use a page number (3), a range (1-4) or * for every page.`,
        };
      }
      const start = parseInt(m[1], 10);
      const end = m[2] !== undefined ? parseInt(m[2], 10) : start;
      if (start < 1) {
        return { ok: false, error: `Line ${lineNo}: pages start at 1 ("${token}").` };
      }
      if (start > end) {
        return { ok: false, error: `Line ${lineNo}: range ${start}-${end} runs backwards.` };
      }
      if (end > source.totalPages) {
        return {
          ok: false,
          error: `Line ${lineNo}: ${source.alias} only has ${source.totalPages} page${
            source.totalPages === 1 ? "" : "s"
          } (asked for ${end}).`,
        };
      }
      for (let p = start; p <= end; p += 1) {
        items.push({ uid: makeUid(), pageId: pageIdOf(source.id, p) });
      }
    }
  }

  if (items.length === 0) {
    return { ok: false, error: "No pages listed yet — type a file number and page, e.g. 1:1-4." };
  }
  return { ok: true, items };
}

/**
 * Turn the current merged order into compact text that `parseOrderText`
 * understands. Consecutive pages from the same file collapse into ranges;
 * file numbers are used as prefixes when more than one file is loaded.
 */
export function serializeOrder(items: OrderItem[], sources: MergeSource[]): string {
  if (items.length === 0) return "";
  const byId = new Map(sources.map((s) => [s.id, s]));
  const multi = sources.length > 1;
  // With several files each run of consecutive pages from the same file gets
  // its own line — `1:1-10` / `2:1-8` is much easier to scan than one long
  // wrapped line. With a single file the ranges wrap at ~78 characters.
  const lines: string[] = [];
  let line = "";
  let lineFile = -1;

  const flush = () => {
    if (line) lines.push(line);
    line = "";
  };

  let i = 0;
  while (i < items.length) {
    const { sourceId, pageIndex } = parsePageId(items[i].pageId);
    const source = byId.get(sourceId);
    const fileNo = sources.findIndex((s) => s.id === sourceId) + 1;
    const startPage = pageIndex + 1;
    let endPage = startPage;
    let j = i + 1;
    if (source) {
      while (j < items.length) {
        const next = parsePageId(items[j].pageId);
        if (next.sourceId !== sourceId || next.pageIndex + 1 !== endPage + 1) break;
        endPage = next.pageIndex + 1;
        j += 1;
      }
    }
    const range = startPage === endPage ? `${startPage}` : `${startPage}-${endPage}`;
    const prefix = multi ? (fileNo > 0 ? `${fileNo}:` : "") : "";
    const token = `${prefix}${range}`;
    if (multi && fileNo !== lineFile) {
      flush();
      lineFile = fileNo;
    }
    if (line && line.length + 1 + token.length > 78) {
      flush();
    }
    line = line ? `${line} ${token}` : token;
    i = j;
  }
  flush();
  return lines.join("\n");
}

/** True when both orders describe the same sequence of source pages. */
export function sameOrder(a: OrderItem[], b: OrderItem[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].pageId !== b[i].pageId) return false;
  }
  return true;
}
