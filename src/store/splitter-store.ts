"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { PageRange } from "@/lib/pdf-logic";
import { getSkippedPages, formatSkipped, defaultPartName } from "@/lib/pdf-logic";

export type UploadedFile = {
  id: string;
  name: string;
  size: number;
  arrayBuffer: ArrayBuffer | null;
  totalPages: number;
  previewUrls: string[]; // object URLs for thumbnails
};

export type SplitResult = {
  id: string;
  name: string;
  blob: Blob;
  pageCount: number;
  size: number;
};

type HistoryItem = {
  id: string;
  originalName: string;
  createdAt: number;
  parts: { name: string; pages: string; size: number }[];
  skipped: string;
};

type SplitterState = {
  file: UploadedFile | null;
  ranges: PageRange[];
  isProcessing: boolean;
  progress: number;
  results: SplitResult[];
  history: HistoryItem[];
  error: string | null;

  setFile: (file: UploadedFile | null) => void;
  addRange: (start: number, end: number) => void;
  removeRange: (id: string) => void;
  updateRangeName: (id: string, name: string) => void;
  clearRanges: () => void;
  setProcessing: (v: boolean) => void;
  setProgress: (v: number) => void;
  setResults: (r: SplitResult[]) => void;
  setError: (e: string | null) => void;
  addToHistory: (item: HistoryItem) => void;
  clearHistory: () => void;
  reset: () => void;

  // derived helpers
  getSkippedSummary: () => string;
  getFreePages: () => number;
};

export const useSplitterStore = create<SplitterState>()(
  persist(
    (set, get) => ({
      file: null,
      ranges: [],
      isProcessing: false,
      progress: 0,
      results: [],
      history: [],
      error: null,

      setFile: (file) => set({ file, ranges: [], results: [], error: null }),
      addRange: (start, end) => {
        const id = crypto.randomUUID();
        set((s) => ({
          ranges: [...s.ranges, { start, end, id }],
        }));
      },
      removeRange: (id) =>
        set((s) => ({ ranges: s.ranges.filter((r) => r.id !== id) })),
      updateRangeName: (id, name) =>
        set((s) => ({
          ranges: s.ranges.map((r) => (r.id === id ? { ...r, customName: name } : r)),
        })),
      clearRanges: () => set({ ranges: [] }),
      setProcessing: (v) => set({ isProcessing: v }),
      setProgress: (v) => set({ progress: v }),
      setResults: (r) => set({ results: r }),
      setError: (e) => set({ error: e }),
      addToHistory: (item) =>
        set((s) => ({ history: [item, ...s.history].slice(0, 50) })),
      clearHistory: () => set({ history: [] }),
      reset: () =>
        set({
          file: null,
          ranges: [],
          results: [],
          isProcessing: false,
          progress: 0,
          error: null,
        }),

      getSkippedSummary: () => {
        const { file, ranges } = get();
        if (!file) return "";
        const skipped = getSkippedPages(file.totalPages, ranges);
        return formatSkipped(skipped);
      },
      getFreePages: () => {
        const { file, ranges } = get();
        if (!file) return 0;
        const used = new Set<number>();
        for (const r of ranges) {
          for (let p = r.start; p <= r.end; p++) used.add(p);
        }
        return file.totalPages - used.size;
      },
    }),
    {
      name: "pdf-splitter-storage",
      partialize: (s) => ({ history: s.history }),
    }
  )
);

export function buildDefaultNames(
  base: string,
  ranges: PageRange[]
): Record<string, string> {
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const map: Record<string, string> = {};
  sorted.forEach((r, i) => {
    map[r.id] = r.customName?.trim() || defaultPartName(base, i + 1, r.start, r.end);
  });
  return map;
}
