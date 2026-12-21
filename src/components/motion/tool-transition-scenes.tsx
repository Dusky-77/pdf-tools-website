"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import {
  Clock3,
  FileCode2,
  FileImage,
  GraduationCap,
  Home,
  Layers,
  Library,
  Lock,
  Merge,
  Scissors,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Stamp,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.65, 0, 0.35, 1];

export type ToolRoute =
  | "/"
  | "/split"
  | "/merge"
  | "/latex"
  | "/convert"
  | "/flatten"
  | "/markscheme"
  | "/past-papers"
  | "/history"
  | "/settings";

export const TOOL_SCENES: Record<
  ToolRoute,
  { label: string; icon: LucideIcon }
> = {
  "/": { label: "Workspace", icon: Home },
  "/split": { label: "Split PDF", icon: Scissors },
  "/merge": { label: "Merge PDFs", icon: Merge },
  "/latex": { label: "LaTeX Compiler", icon: FileCode2 },
  "/convert": { label: "PDF → SVG", icon: FileImage },
  "/flatten": { label: "Flatten PDF", icon: Stamp },
  "/markscheme": { label: "Markscheme", icon: GraduationCap },
  "/past-papers": { label: "Past Papers", icon: Library },
  "/history": { label: "History", icon: Clock3 },
  "/settings": { label: "Settings", icon: Settings2 },
};

export function resolveToolRoute(pathname: string): ToolRoute {
  const first = `/${pathname.split("/").filter(Boolean)[0] ?? ""}`;
  return (first in TOOL_SCENES ? first : "/") as ToolRoute;
}

const SHEET_CLASS =
  "absolute rounded-[9px] border border-primary/25 bg-card/95 shadow-[0_16px_40px_-20px_rgb(var(--primary)/0.7)]";

function Lines({
  count = 4,
  className,
  gap = "space-y-1.5",
}: {
  count?: number;
  className?: string;
  gap?: string;
}) {
  return (
    <div className={cn(gap, className)}>
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          className="block h-1 rounded-full bg-foreground/12"
          style={{ width: `${[100, 82, 92, 64, 88][index % 5]}%` }}
        />
      ))}
    </div>
  );
}

function SheetHeader() {
  return (
    <div className="flex items-center justify-between">
      <span className="h-1.5 w-7 rounded-full bg-primary/60" />
      <span className="h-2 w-2 rounded-sm bg-primary/25" />
    </div>
  );
}

/** Home — a small constellation of tool tiles pops into place. */
function HomeScene() {
  const tiles = [
    { icon: Scissors, x: -42, y: -26 },
    { icon: Merge, x: 38, y: -30 },
    { icon: FileImage, x: -36, y: 30 },
    { icon: Lock, x: 42, y: 26 },
  ];
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 7, repeat: Infinity, ease: "linear" }}
        className="absolute h-28 w-28 rounded-full border border-dashed border-primary/20"
      />
      {tiles.map(({ icon: Icon, x, y }, index) => (
        <motion.div
          key={index}
          initial={{ opacity: 0, scale: 0.3, x: 0, y: 0, rotate: -14 }}
          animate={{ opacity: 1, scale: 1, x, y, rotate: 0 }}
          transition={{
            delay: 0.04 + index * 0.05,
            duration: 0.38,
            ease: EASE_OUT,
          }}
          className="absolute flex h-10 w-10 items-center justify-center rounded-xl border border-primary/25 bg-card/90 text-primary shadow-[0_10px_24px_-14px_rgb(var(--primary)/0.8)]"
        >
          <Icon className="h-4 w-4" />
        </motion.div>
      ))}
      <motion.span
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.12, duration: 0.3, ease: EASE_OUT }}
        className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"
      >
        <Layers className="h-5 w-5" />
      </motion.span>
    </div>
  );
}

/** Split — a sheet is cut in half and the halves drift apart. */
function SplitScene() {
  return (
    <div className="relative h-full w-full">
      {[-1, 1].map((direction) => (
        <motion.div
          key={direction}
          initial={{ x: direction * 2, rotate: 0 }}
          animate={{ x: direction * 16, rotate: direction * 3 }}
          transition={{ delay: 0.1, duration: 0.42, ease: EASE_OUT }}
          className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[92px] w-[64px] p-2")}
          style={{
            marginLeft: direction === 1 ? 0 : -64,
            marginTop: -46,
            clipPath:
              direction === 1
                ? "inset(0 0 0 calc(50% + 0.5px))"
                : "inset(0 calc(50% + 0.5px) 0 0)",
          }}
        >
          <SheetHeader />
          <div className="mt-2.5">
            <Lines count={4} />
          </div>
        </motion.div>
      ))}
      <motion.span
        aria-hidden="true"
        initial={{ scaleY: 0, opacity: 0.9 }}
        animate={{ scaleY: 1, opacity: 0 }}
        transition={{ duration: 0.4, ease: EASE_IN }}
        className="absolute left-1/2 top-1/2 h-full w-px origin-top -translate-x-1/2 -translate-y-1/2 bg-gradient-to-b from-transparent via-primary to-transparent"
      />
      <motion.span
        initial={{ opacity: 0, scale: 0.4, rotate: -35 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ delay: 0.14, type: "spring", stiffness: 380, damping: 20 }}
        className="absolute left-1/2 top-1/2 z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary/30 bg-card/95 text-primary shadow-lg"
      >
        <Scissors className="h-4 w-4" />
      </motion.span>
    </div>
  );
}

/** Merge — two sheets slide in from either side and snap into one. */
function MergeScene() {
  return (
    <div className="relative h-full w-full">
      <motion.div
        initial={{ opacity: 0, x: -56, rotate: -9 }}
        animate={{ opacity: 1, x: -13, rotate: -5 }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
        style={{ marginLeft: -58, marginTop: -48 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={3} />
        </div>
      </motion.div>
      <motion.div
        initial={{ opacity: 0, x: 56, rotate: 9 }}
        animate={{ opacity: 1, x: 13, rotate: 5 }}
        transition={{ duration: 0.4, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
        style={{ marginLeft: 2, marginTop: -38 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={3} />
        </div>
      </motion.div>
      <motion.span
        initial={{ opacity: 0, scale: 0.3 }}
        animate={{ opacity: [0, 1, 0], scale: [0.4, 1.5, 1.9] }}
        transition={{ delay: 0.22, duration: 0.36, ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/40 bg-primary/10"
      />
      <motion.span
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.18, duration: 0.28, ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg"
      >
        <Merge className="h-3.5 w-3.5" />
      </motion.span>
    </div>
  );
}

/** Compress / flatten — stacked sheets tighten together under a stamp. */
function FlattenScene() {
  return (
    <div className="relative h-full w-full">
      {[18, 9, 0].map((offset, index) => (
        <motion.div
          key={offset}
          initial={{ y: offset, opacity: 0.4 + index * 0.2, scale: 1 - index * 0.02 }}
          animate={{ y: index * 1.5, opacity: 1 - index * 0.18, scale: 1 }}
          transition={{ duration: 0.4, ease: EASE_OUT, delay: index * 0.03 }}
          className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[88px] w-[62px] p-2")}
          style={{ marginLeft: -31, marginTop: -44 }}
        >
          <SheetHeader />
          <div className="mt-2">
            <Lines count={3} />
          </div>
        </motion.div>
      ))}
      <motion.span
        initial={{ opacity: 0, scale: 1.7, y: -18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ delay: 0.16, duration: 0.3, ease: [0.34, 1.56, 0.64, 1] }}
        className="absolute bottom-1 right-3 z-10 flex items-center gap-1 rounded-md border border-primary/30 bg-primary/12 px-1.5 py-1 text-[8px] font-bold uppercase tracking-wider text-primary shadow-sm"
      >
        <Stamp className="h-2.5 w-2.5" />
        Locked
      </motion.span>
    </div>
  );
}

/** Convert — the page flips over and returns as vector artwork. */
function ConvertScene() {
  return (
    <div className="relative h-full w-full [perspective:520px]">
      <motion.div
        initial={{ rotateY: 0 }}
        animate={{ rotateY: 96, opacity: 0 }}
        transition={{ delay: 0.08, duration: 0.3, ease: EASE_IN }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[92px] w-[66px] p-2.5")}
        style={{ marginLeft: -33, marginTop: -46, transformStyle: "preserve-3d" }}
      >
        <SheetHeader />
        <div className="mt-2.5">
          <Lines count={4} />
        </div>
      </motion.div>
      <motion.div
        initial={{ rotateY: -96, opacity: 0 }}
        animate={{ rotateY: 0, opacity: 1 }}
        transition={{ delay: 0.16, duration: 0.34, ease: EASE_OUT }}
        className={cn(
          SHEET_CLASS,
          "left-1/2 top-1/2 flex h-[92px] w-[66px] items-center justify-center border-primary/40 bg-gradient-to-br from-card via-card to-primary/15 text-primary",
        )}
        style={{ marginLeft: -33, marginTop: -46, transformStyle: "preserve-3d" }}
      >
        <svg viewBox="0 0 40 40" className="h-9 w-9" fill="none" aria-hidden="true">
          <motion.path
            d="M6 29 16 12l7 11 4-6 7 12"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: 0.24, duration: 0.24, ease: "easeOut" }}
          />
          <circle cx="13" cy="12" r="2.4" fill="currentColor" fillOpacity="0.4" />
        </svg>
      </motion.div>
      <motion.span
        initial={{ opacity: 0, scale: 0.4 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.3, type: "spring", stiffness: 400, damping: 18 }}
        className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-primary"
      >
        <FileImage className="h-3.5 w-3.5" />
      </motion.span>
    </div>
  );
}

/** LaTeX — code lines type themselves in, then compile into a page. */
function LatexScene() {
  return (
    <div className="relative h-full w-full">
      <motion.div
        initial={{ opacity: 0, x: -8, rotate: -3 }}
        animate={{ opacity: 1, x: -18, rotate: -5 }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[80px] w-[58px] p-2")}
        style={{ marginLeft: -29, marginTop: -40 }}
      >
        <div className="space-y-1.5">
          {["w-6", "w-9", "w-7", "w-8"].map((width, index) => (
            <motion.span
              key={width + index}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: 0.06 + index * 0.05, duration: 0.22, ease: EASE_OUT }}
              className={cn("block h-1 origin-left rounded-full bg-primary/45", width)}
            />
          ))}
        </div>
        <FileCode2 className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 text-primary/60" />
      </motion.div>
      <motion.span
        initial={{ opacity: 0, scale: 0.3, x: -6 }}
        animate={{ opacity: 1, scale: 1, x: 0 }}
        transition={{ delay: 0.18, type: "spring", stiffness: 420, damping: 20 }}
        className="absolute left-1/2 top-1/2 z-10 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"
      >
        <Sparkles className="h-3 w-3" />
      </motion.span>
      <motion.div
        initial={{ opacity: 0, x: 18, rotate: 4 }}
        animate={{ opacity: 1, x: 16, rotate: 3 }}
        transition={{ delay: 0.12, duration: 0.38, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[88px] w-[62px] p-2")}
        style={{ marginLeft: 2, marginTop: -44 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={4} />
        </div>
      </motion.div>
    </div>
  );
}

/** Markscheme — answer rows land one by one with tick marks. */
function MarkschemeScene() {
  return (
    <div className="relative h-full w-full">
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[96px] w-[116px] p-2.5")}
        style={{ marginLeft: -58, marginTop: -48 }}
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[7px] font-bold uppercase tracking-[0.18em] text-primary/80">
            Mark scheme
          </span>
          <GraduationCap className="h-3 w-3 text-primary" />
        </div>
        <div className="space-y-1.5">
          {[0, 1, 2, 3].map((index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, x: -7 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: 0.1 + index * 0.055, duration: 0.26, ease: EASE_OUT }}
              className="flex items-center gap-1.5"
            >
              <span className="h-1 flex-1 rounded-full bg-foreground/12" />
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.16 + index * 0.055, type: "spring", stiffness: 520, damping: 22 }}
                className="h-1.5 w-1.5 rounded-full bg-primary"
              />
            </motion.div>
          ))}
        </div>
      </motion.div>
      <motion.span
        initial={{ opacity: 0, y: -12, rotate: -16 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ delay: 0.16, duration: 0.3, ease: EASE_OUT }}
        className="absolute right-2 top-1 flex h-7 w-7 items-center justify-center rounded-lg border border-primary/25 bg-card/90 text-primary shadow-md"
      >
        <GraduationCap className="h-4 w-4" />
      </motion.span>
    </div>
  );
}

/** Past papers — sheets fan out like a year pack, then settle. */
function PastPapersScene() {
  return (
    <div className="relative h-full w-full">
      {[-14, 0, 14].map((rotate, index) => (
        <motion.div
          key={rotate}
          initial={{ opacity: 0, rotate: 0, y: 6 }}
          animate={{ opacity: 1, rotate, y: index === 1 ? 0 : 3 }}
          transition={{ delay: 0.05 + index * 0.05, duration: 0.38, ease: EASE_OUT }}
          className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
          style={{ marginLeft: -30, marginTop: -43 }}
        >
          <SheetHeader />
          <div className="mt-2">
            <Lines count={3} />
          </div>
          <span className="absolute bottom-1.5 left-2 text-[6px] font-bold uppercase tracking-[0.15em] text-primary/60">
            {2025 - index}
          </span>
        </motion.div>
      ))}
      <motion.span
        initial={{ opacity: 0, y: 10, scale: 0.8 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.2, duration: 0.3, ease: EASE_OUT }}
        className="absolute bottom-0 right-1 flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary"
      >
        <Library className="h-3.5 w-3.5" />
      </motion.span>
    </div>
  );
}

/** History — a clock sweeps round and rows restore. */
function HistoryScene() {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.7 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.3, ease: EASE_OUT }}
        className="relative flex h-12 w-12 items-center justify-center rounded-full border border-primary/30 bg-card/90 text-primary shadow-md"
      >
        <Clock3 className="h-5 w-5" />
        <motion.span
          initial={{ rotate: -120 }}
          animate={{ rotate: 0 }}
          transition={{ duration: 0.44, ease: EASE_OUT }}
          className="absolute left-1/2 top-1/2 h-[17px] w-px origin-bottom -translate-x-1/2 -translate-y-full bg-primary"
        />
        <motion.span
          initial={{ rotate: -220 }}
          animate={{ rotate: 0 }}
          transition={{ duration: 0.48, ease: EASE_OUT }}
          className="absolute left-1/2 top-1/2 h-[11px] w-px origin-bottom -translate-x-1/2 -translate-y-full bg-primary/60"
        />
      </motion.div>
      <div className="ml-3 space-y-1.5">
        {[0, 1, 2].map((index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.12 + index * 0.05, duration: 0.24, ease: EASE_OUT }}
            className="h-1.5 w-14 rounded-full bg-foreground/12 sm:w-16"
          />
        ))}
      </div>
    </div>
  );
}

/** Settings — sliders glide to their marks. */
function SettingsScene() {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <motion.div
        initial={{ opacity: 0, y: 8, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "relative h-[92px] w-[112px] p-3")}
      >
        <div className="mb-2.5 flex items-center justify-between text-primary">
          <SlidersHorizontal className="h-3.5 w-3.5" />
          <Settings2 className="h-3 w-3 opacity-60" />
        </div>
        <div className="space-y-2.5">
          {[62, 34, 78].map((value, index) => (
            <div key={value} className="relative h-1 rounded-full bg-foreground/10">
              <motion.span
                initial={{ scaleX: 0 }}
                animate={{ scaleX: value / 100 }}
                transition={{ delay: 0.08 + index * 0.055, duration: 0.3, ease: EASE_OUT }}
                className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-primary/60"
              />
              <motion.span
                initial={{ left: "8%" }}
                animate={{ left: `${value}%` }}
                transition={{ delay: 0.08 + index * 0.055, duration: 0.34, ease: EASE_OUT }}
                className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/40 bg-card shadow-sm"
              />
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
}

/** Fallback — a generic sheet drifts in with a shimmer. */
function DefaultScene() {
  return (
    <div className="relative flex h-full w-full items-center justify-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.8, rotate: -5 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ duration: 0.36, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "relative h-[92px] w-[66px] p-2.5")}
      >
        <SheetHeader />
        <div className="mt-2.5">
          <Lines count={4} />
        </div>
        <motion.span
          animate={{ opacity: [0.2, 0.9, 0.2] }}
          transition={{ duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
          className="absolute inset-0 rounded-[9px] ring-1 ring-inset ring-primary/20"
        />
      </motion.div>
    </div>
  );
}

const SCENES: Record<ToolRoute, () => ReactNode> = {
  "/": HomeScene,
  "/split": SplitScene,
  "/merge": MergeScene,
  "/latex": LatexScene,
  "/convert": ConvertScene,
  "/flatten": FlattenScene,
  "/markscheme": MarkschemeScene,
  "/past-papers": PastPapersScene,
  "/history": HistoryScene,
  "/settings": SettingsScene,
};

export function ToolTransitionScene({ route }: { route: ToolRoute }) {
  const Scene = SCENES[route] ?? DefaultScene;
  const { label, icon: Icon } = TOOL_SCENES[route] ?? TOOL_SCENES["/"];
  return (
    <div className="flex flex-col items-center gap-3">
      <div className="relative h-[132px] w-[188px] sm:h-[146px] sm:w-[210px]">
        <div className="pointer-events-none absolute inset-0 rounded-full bg-primary/12 blur-2xl" />
        <Scene />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.04, duration: 0.26, ease: EASE_OUT }}
        className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-card/85 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.2em] text-primary shadow-sm backdrop-blur-sm sm:text-[10px]"
      >
        <Icon className="h-2.5 w-2.5" />
        {label}
      </motion.div>
    </div>
  );
}


