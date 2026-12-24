"use client";

import type { ComponentType, ReactNode } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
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
} from "lucide-react";
import { PdfShrinkIcon } from "@/components/icons/pdf-shrink-icon";
import { cn } from "@/lib/utils";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.65, 0, 0.35, 1];
const EASE_SOFT: [number, number, number, number] = [0.37, 0, 0.63, 1];

export type ToolRoute =
  | "/"
  | "/split"
  | "/merge"
  | "/latex"
  | "/convert"
  | "/flatten"
  | "/compress"
  | "/markscheme"
  | "/past-papers"
  | "/history"
  | "/settings";

export const TOOL_SCENES: Record<
  ToolRoute,
  { label: string; icon: ComponentType<{ className?: string }> }
> = {
  "/": { label: "Workspace", icon: Home },
  "/split": { label: "Split PDF", icon: Scissors },
  "/merge": { label: "Merge PDFs", icon: Merge },
  "/latex": { label: "LaTeX Compiler", icon: FileCode2 },
  "/convert": { label: "PDF → SVG", icon: FileImage },
  "/flatten": { label: "Flatten PDF", icon: Stamp },
  "/compress": { label: "Compress PDF", icon: PdfShrinkIcon },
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

/** Gentle levitation that keeps the composed scene alive until it exits. */
function SceneShell({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.div
      animate={{ y: [0, -5, 0], rotate: [0, -0.6, 0] }}
      transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
      className={cn("relative h-full w-full", className)}
    >
      {children}
    </motion.div>
  );
}

function Lines({
  count = 4,
  className,
  gap = "space-y-1.5",
  revealDelay,
  revealStagger = 0.08,
}: {
  count?: number;
  className?: string;
  gap?: string;
  revealDelay?: number;
  revealStagger?: number;
}) {
  return (
    <div className={cn(gap, className)}>
      {Array.from({ length: count }, (_, index) => {
        const width = `${[100, 82, 92, 64, 88][index % 5]}%`;
        if (revealDelay !== undefined) {
          return (
            <motion.span
              key={index}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{
                delay: revealDelay + index * revealStagger,
                duration: 0.34,
                ease: EASE_OUT,
              }}
              style={{ width }}
              className="block h-1 origin-left rounded-full bg-foreground/12"
            />
          );
        }
        return (
          <span
            key={index}
            style={{ width }}
            className="block h-1 rounded-full bg-foreground/12"
          />
        );
      })}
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

/** Home — a constellation of tool tiles drifts out of the centre and hovers. */
function HomeScene() {
  const tiles = [
    { icon: Scissors, x: -42, y: -26 },
    { icon: Merge, x: 38, y: -30 },
    { icon: FileImage, x: -36, y: 30 },
    { icon: Lock, x: 42, y: 26 },
    { icon: PdfShrinkIcon, x: 0, y: -44 },
  ];
  return (
    <SceneShell>
      <div className="relative flex h-full w-full items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 11, repeat: Infinity, ease: "linear" }}
          className="absolute h-28 w-28 rounded-full border border-dashed border-primary/20"
        />
        <motion.span
          initial={{ opacity: 0, scale: 0.45 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, ease: EASE_OUT }}
          className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary/15 text-primary"
        >
          <Layers className="h-5 w-5" />
        </motion.span>
        {tiles.map(({ icon: Icon, x, y }, index) => (
          <motion.div
            key={index}
            initial={{ opacity: 0, scale: 0.3, x: 0, y: 0, rotate: -14 }}
            animate={{ opacity: 1, scale: 1, x, y, rotate: 0 }}
            transition={{
              delay: 0.2 + index * 0.22,
              duration: 0.85,
              ease: EASE_OUT,
            }}
            className="absolute"
          >
            <motion.div
              animate={{ y: [0, -4, 0], rotate: [0, index % 2 ? 3 : -3, 0] }}
              transition={{
                duration: 2.3,
                delay: 1.15 + index * 0.12,
                repeat: Infinity,
                ease: "easeInOut",
              }}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-primary/25 bg-card/90 text-primary shadow-[0_10px_24px_-14px_rgb(var(--primary)/0.8)]"
            >
              <Icon className="h-4 w-4" />
            </motion.div>
          </motion.div>
        ))}
      </div>
    </SceneShell>
  );
}

/** Split — a sheet is sliced down the middle and the halves drift apart. */
function SplitScene() {
  return (
    <SceneShell>
      {[-1, 1].map((direction) => (
        <motion.div
          key={direction}
          initial={{ opacity: 0, x: direction * 2, rotate: 0 }}
          animate={{
            opacity: [0, 1, 1],
            x: [direction * 2, direction * 2, direction * 17],
            rotate: [0, 0, direction * 3],
          }}
          transition={{
            opacity: { duration: 0.35, delay: 0.08 },
            x: { delay: 0.95, duration: 0.9, times: [0, 0.35, 1], ease: EASE_OUT },
            rotate: { delay: 0.95, duration: 0.9, times: [0, 0.35, 1], ease: EASE_OUT },
          }}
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

      {/* The blade sweeps down the centre, then the cut glows open. */}
      <motion.span
        aria-hidden="true"
        initial={{ scaleY: 0, opacity: 0 }}
        animate={{ scaleY: [0, 1, 1, 0], opacity: [0, 1, 0.9, 0] }}
        transition={{
          delay: 0.2,
          duration: 1.25,
          times: [0, 0.4, 0.62, 1],
          ease: EASE_SOFT,
        }}
        className="absolute left-1/2 top-1/2 z-10 h-full w-px -translate-x-1/2 -translate-y-1/2 bg-gradient-to-b from-transparent via-primary to-transparent"
      />
      <motion.span
        aria-hidden="true"
        initial={{ scaleY: 0.3, opacity: 0 }}
        animate={{ opacity: [0, 0, 0.75, 0.25], scaleY: [0.3, 0.3, 1, 1] }}
        transition={{
          delay: 0.75,
          duration: 1.6,
          times: [0, 0.2, 0.5, 1],
          ease: EASE_OUT,
        }}
        className="absolute left-1/2 top-1/2 z-10 h-full w-2 -translate-x-1/2 -translate-y-1/2 bg-gradient-to-b from-transparent via-primary/30 to-transparent blur-[2px]"
      />
      <motion.span
        initial={{ opacity: 0, scale: 0.4, rotate: -70 }}
        animate={{ opacity: 1, scale: [0.4, 1.16, 1], rotate: [-70, 10, 0] }}
        transition={{ delay: 0.55, duration: 0.8, ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 z-20 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary/30 bg-card/95 text-primary shadow-lg"
      >
        <motion.span
          animate={{ rotate: [0, -12, 0] }}
          transition={{ delay: 1.5, duration: 1.5, repeat: Infinity, ease: "easeInOut" }}
          className="flex"
        >
          <Scissors className="h-4 w-4" />
        </motion.span>
      </motion.span>
    </SceneShell>
  );
}

/** Merge — two sheets glide in, hover, then snap together with a pulse. */
function MergeScene() {
  const sheetMotion = (direction: -1 | 1) => ({
    animate: {
      opacity: [0, 1, 1, 1],
      x: [direction * 98, direction * 21, direction * 21, direction * 13],
      rotate: [direction * 13, direction * 4, direction * 4, direction * 5],
    },
    transition: {
      opacity: { duration: 0.35, delay: 0.08 },
      x: {
        delay: 0.08,
        duration: 1.7,
        times: [0, 0.42, 0.58, 1],
        ease: EASE_OUT,
      },
      rotate: {
        delay: 0.08,
        duration: 1.7,
        times: [0, 0.42, 0.58, 1],
        ease: EASE_OUT,
      },
    },
  });
  return (
    <SceneShell>
      <motion.div
        {...sheetMotion(-1)}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
        style={{ marginLeft: -58, marginTop: -48 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={3} />
        </div>
      </motion.div>
      <motion.div
        {...sheetMotion(1)}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
        style={{ marginLeft: 2, marginTop: -38 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={3} />
        </div>
      </motion.div>

      {/* Snap pulse */}
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.3 }}
        animate={{ opacity: [0, 0.9, 0], scale: [0.35, 1.35, 2.1] }}
        transition={{ delay: 1.55, duration: 0.75, times: [0, 0.35, 1], ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/40 bg-primary/10"
      />
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.4 }}
        animate={{ opacity: [0, 0.5, 0], scale: [0.4, 1.1, 1.6] }}
        transition={{ delay: 1.72, duration: 0.8, times: [0, 0.3, 1], ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 h-14 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/30"
      />
      <motion.span
        initial={{ opacity: 0, y: 8, scale: 0.4 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 1.6, type: "spring", stiffness: 380, damping: 18 }}
        className="absolute left-1/2 top-1/2 z-10 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg"
      >
        <motion.span
          animate={{ scale: [1, 1.12, 1] }}
          transition={{ delay: 2.05, duration: 1.2, repeat: Infinity, ease: "easeInOut" }}
          className="flex"
        >
          <Merge className="h-3.5 w-3.5" />
        </motion.span>
      </motion.span>
    </SceneShell>
  );
}

/** Flatten — a fanned stack tightens together, then the stamp presses down. */
function FlattenScene() {
  const sheets = [
    { offset: 24, opacity: 0.35 },
    { offset: 12, opacity: 0.65 },
    { offset: 0, opacity: 1 },
  ];
  return (
    <SceneShell>
      {sheets.map(({ offset, opacity }, index) => (
        <motion.div
          key={offset}
          initial={{ y: offset + 12, opacity: 0, scale: 0.92 }}
          animate={{
            y: [offset + 12, offset, index * 1.5, index * 1.5],
            opacity: [0, opacity, opacity, opacity],
            scale: [0.92, 1, 0.97, 0.97],
          }}
          transition={{
            delay: 0.06 + index * 0.08,
            duration: 2.15,
            times: [0, 0.27, 0.64, 1],
            ease: EASE_OUT,
          }}
          className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[88px] w-[62px] p-2")}
          style={{ marginLeft: -31, marginTop: -44 }}
        >
          <SheetHeader />
          <div className="mt-2">
            <Lines count={3} />
          </div>
        </motion.div>
      ))}

      {/* Ripple from the stamp while it settles */}
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: [0, 0.55, 0], scale: [0.9, 1.7, 1.9] }}
        transition={{
          delay: 2.0,
          duration: 0.8,
          repeat: Infinity,
          repeatDelay: 0.25,
          ease: EASE_OUT,
        }}
        className="absolute bottom-0.5 right-2 z-10 h-9 w-20 rounded-full border border-primary/35"
      />
      <motion.span
        initial={{ opacity: 0, scale: 1.85, y: -26 }}
        animate={{ opacity: 1, scale: [1.85, 0.93, 1], y: [-26, 2, 0] }}
        transition={{
          delay: 1.65,
          duration: 0.65,
          times: [0, 0.62, 1],
          ease: EASE_OUT,
        }}
        className="absolute bottom-1 right-3 z-20 flex items-center gap-1 rounded-md border border-primary/30 bg-card px-1.5 py-1 text-[8px] font-bold uppercase tracking-wider text-primary shadow-md"
      >
        <Stamp className="h-2.5 w-2.5" />
        Locked
      </motion.span>
    </SceneShell>
  );
}

/** Convert — the page flips over and comes back as vector artwork. */
function ConvertScene() {
  return (
    <SceneShell className="[perspective:520px]">
      <motion.div
        initial={{ rotateY: 0, opacity: 0 }}
        animate={{ rotateY: [0, 0, 96, 96], opacity: [0, 1, 1, 0] }}
        transition={{
          delay: 0.2,
          duration: 1.05,
          times: [0, 0.32, 0.72, 1],
          ease: EASE_IN,
        }}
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
        animate={{
          rotateY: [-96, -96, 0, 0, -6, 0],
          opacity: [0, 0, 1, 1, 1, 1],
        }}
        transition={{
          delay: 0.4,
          duration: 2.35,
          times: [0, 0.2, 0.44, 0.68, 0.86, 1],
          ease: EASE_OUT,
        }}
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
            transition={{ delay: 1.45, duration: 0.7, ease: EASE_OUT }}
          />
          <motion.circle
            cx="13"
            cy="12"
            r="2.4"
            fill="currentColor"
            initial={{ opacity: 0, scale: 0.4 }}
            animate={{ opacity: 0.55, scale: 1 }}
            transition={{ delay: 1.95, duration: 0.35, ease: EASE_OUT }}
            style={{ transformOrigin: "13px 12px" }}
          />
        </svg>
      </motion.div>
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: [0, 0.8, 0], scale: [0.5, 1.25, 1.6] }}
        transition={{ delay: 1.25, duration: 0.85, times: [0, 0.35, 1], ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 h-[104px] w-[78px] -translate-x-1/2 -translate-y-1/2 rounded-[14px] border border-primary/35"
      />
      <motion.span
        initial={{ opacity: 0, scale: 0.3, rotate: -20 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ delay: 1.9, type: "spring", stiffness: 420, damping: 18 }}
        className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-md bg-primary/15 text-primary"
      >
        <FileImage className="h-3.5 w-3.5" />
      </motion.span>
    </SceneShell>
  );
}

/** LaTeX — source lines type themselves in, compile, and the page slides out. */
function LatexScene() {
  return (
    <SceneShell>
      <motion.div
        initial={{ opacity: 0, x: -12, rotate: -8 }}
        animate={{ opacity: 1, x: -18, rotate: -5 }}
        transition={{ delay: 0.05, duration: 0.8, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[82px] w-[58px] p-2")}
        style={{ marginLeft: -29, marginTop: -41 }}
      >
        <div className="space-y-1.5">
          {["w-6", "w-9", "w-7", "w-8", "w-5"].map((width, index) => (
            <motion.span
              key={width + index}
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{
                delay: 0.28 + index * 0.22,
                duration: 0.55,
                ease: EASE_OUT,
              }}
              className={cn("block h-1 origin-left rounded-full bg-primary/45", width)}
            />
          ))}
        </div>
        <FileCode2 className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 text-primary/60" />
      </motion.div>

      {/* Compile flash */}
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.4 }}
        animate={{ opacity: [0, 0.8, 0], scale: [0.4, 1.5, 2] }}
        transition={{ delay: 1.05, duration: 0.75, times: [0, 0.35, 1], ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/40"
      />
      <motion.span
        initial={{ opacity: 0, scale: 0.3, rotate: -30 }}
        animate={{ opacity: 1, scale: [0.3, 1.2, 1], rotate: [-30, 12, 0] }}
        transition={{ delay: 1.05, duration: 0.7, ease: EASE_OUT }}
        className="absolute left-1/2 top-1/2 z-20 flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md"
      >
        <Sparkles className="h-3.5 w-3.5" />
      </motion.span>

      <motion.div
        initial={{ opacity: 0, x: 58, rotate: 9 }}
        animate={{ opacity: 1, x: 17, rotate: 3 }}
        transition={{ delay: 1.15, duration: 1.15, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[88px] w-[62px] p-2")}
        style={{ marginLeft: 2, marginTop: -44 }}
      >
        <SheetHeader />
        <div className="mt-2">
          <Lines count={4} revealDelay={1.6} revealStagger={0.1} />
        </div>
      </motion.div>
    </SceneShell>
  );
}

/** Compress — a sheet squeezes down between inward arrows and a savings chip pops. */
function CompressScene() {
  return (
    <SceneShell>
      <div className="relative flex h-full w-full items-center justify-center">
        <motion.div
          aria-hidden="true"
          animate={{ opacity: [0.2, 0.5, 0.2], scale: [1, 1.03, 1] }}
          transition={{ duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
          className="absolute h-[104px] w-[78px] rounded-[11px] border border-dashed border-primary/30"
        />

        <motion.div
          initial={{ opacity: 0.4, scale: 1.08 }}
          animate={{
            opacity: [0.4, 1, 1, 1],
            scale: [1.08, 1.08, 0.72, 0.72],
          }}
          transition={{
            delay: 0.35,
            duration: 2.35,
            times: [0, 0.28, 0.7, 1],
            ease: EASE_OUT,
          }}
          className={cn(SHEET_CLASS, "relative flex h-[104px] w-[78px] flex-col p-2.5")}
        >
          <SheetHeader />
          <div className="mt-2.5">
            <Lines count={4} />
          </div>
          <div className="mt-auto flex items-center justify-between text-[7px] font-bold uppercase tracking-[0.14em] text-primary/80">
            <span>PDF</span>
            <PdfShrinkIcon className="h-3 w-3" />
          </div>
        </motion.div>

        <motion.span
          aria-hidden="true"
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: [0, 1, 1, 0.35], x: [-12, 0, 7, 7] }}
          transition={{ delay: 0.55, duration: 1.55, ease: EASE_OUT }}
          className="absolute left-1 top-1/2 -translate-y-1/2 text-primary/80"
        >
          <ArrowRight className="h-4 w-4" />
        </motion.span>
        <motion.span
          aria-hidden="true"
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: [0, 1, 1, 0.35], x: [12, 0, -7, -7] }}
          transition={{ delay: 0.55, duration: 1.55, ease: EASE_OUT }}
          className="absolute right-1 top-1/2 -translate-y-1/2 text-primary/80"
        >
          <ArrowLeft className="h-4 w-4" />
        </motion.span>

        <motion.span
          initial={{ opacity: 0, scale: 0.55, y: 6 }}
          animate={{ opacity: [0, 1, 1], scale: [0.55, 1.1, 1], y: 6 }}
          transition={{ delay: 1.45, duration: 0.6, ease: EASE_OUT }}
          className="absolute bottom-1 right-0 z-20 flex items-center gap-1 rounded-md border border-primary/30 bg-card px-1.5 py-1 text-[8px] font-bold uppercase tracking-wider text-primary shadow-md"
        >
          <PdfShrinkIcon className="h-2.5 w-2.5" />
          −64%
        </motion.span>
      </div>
    </SceneShell>
  );
}

/** Markscheme — answer rows land with ticks while the cap rocks into place. */
function MarkschemeScene() {
  return (
    <SceneShell>
      <motion.div
        initial={{ opacity: 0, y: 12, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 0.05, duration: 0.7, ease: EASE_OUT }}
        className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[96px] w-[116px] p-2.5")}
        style={{ marginLeft: -58, marginTop: -48 }}
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[7px] font-bold uppercase tracking-[0.18em] text-primary/80">
            Mark scheme
          </span>
          <span className="h-1.5 w-6 rounded-full bg-primary/15" />
        </div>
        <div className="space-y-1.5">
          {[0, 1, 2, 3].map((index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                delay: 0.45 + index * 0.28,
                duration: 0.5,
                ease: EASE_OUT,
              }}
              className="flex items-center gap-1.5"
            >
              <span className="h-1 flex-1 rounded-full bg-foreground/12" />
              <motion.span
                initial={{ scale: 0 }}
                animate={{ scale: [0, 1.4, 1] }}
                transition={{
                  delay: 0.66 + index * 0.28,
                  duration: 0.42,
                  ease: EASE_OUT,
                }}
                className="h-1.5 w-1.5 rounded-full bg-primary"
              />
            </motion.div>
          ))}
        </div>
      </motion.div>

      <motion.span
        initial={{ opacity: 0, y: -18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.8, duration: 0.55, ease: EASE_OUT }}
        className="absolute right-2 top-0 z-10 flex h-7 w-7 items-center justify-center rounded-lg border border-primary/25 bg-card/95 text-primary shadow-md"
      >
        <motion.span
          animate={{ rotate: [-18, 9, -5, 4, -3] }}
          transition={{
            delay: 1.3,
            duration: 2.2,
            times: [0, 0.3, 0.55, 0.78, 1],
            repeat: Infinity,
            ease: "easeInOut",
          }}
          className="flex"
        >
          <GraduationCap className="h-4 w-4" />
        </motion.span>
      </motion.span>
      <motion.span
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.4, 0.35] }}
        transition={{ delay: 1.75, duration: 1.2, ease: EASE_OUT }}
        className="absolute right-1 top-1 z-0 h-11 w-11 rounded-full border border-dashed border-primary/30"
      />
    </SceneShell>
  );
}

/** Past papers — year packs fan out like a hand of cards, then hover. */
function PastPapersScene() {
  const packs = [
    { rotate: -20, x: -13, year: "2025" },
    { rotate: 0, x: 0, year: "2024" },
    { rotate: 20, x: 13, year: "2023" },
  ];
  return (
    <SceneShell>
      {packs.map(({ rotate, x, year }, index) => (
        <motion.div
          key={year}
          initial={{ opacity: 0, rotate: 0, x: 0, y: 10, scale: 0.92 }}
          animate={{
            opacity: [0, 1, 1, 1],
            rotate: [0, rotate * 1.35, rotate * 0.94, rotate],
            x: [0, x * 1.5, x * 1.15, x],
            y: [10, -3, 1, 0],
            scale: [0.92, 1.03, 0.98, 1],
          }}
          transition={{
            delay: 0.15 + index * 0.17,
            duration: 1.85,
            times: [0, 0.38, 0.72, 1],
            ease: EASE_OUT,
          }}
          className={cn(SHEET_CLASS, "left-1/2 top-1/2 h-[86px] w-[60px] p-2")}
          style={{ marginLeft: -30, marginTop: -43 }}
        >
          <motion.div
            animate={{ y: [0, -4, 0] }}
            transition={{
              delay: 1.5 + index * 0.16,
              duration: 2.4,
              repeat: Infinity,
              ease: "easeInOut",
            }}
          >
            <SheetHeader />
            <div className="mt-2">
              <Lines count={3} />
            </div>
            <span className="absolute bottom-1.5 left-2 text-[6px] font-bold uppercase tracking-[0.15em] text-primary/60">
              {year}
            </span>
          </motion.div>
        </motion.div>
      ))}
      <motion.span
        aria-hidden="true"
        initial={{ opacity: 0, scale: 0.5 }}
        animate={{ opacity: [0, 0.45, 0], scale: [0.5, 1.25, 1.5] }}
        transition={{ delay: 1.5, duration: 0.9, times: [0, 0.4, 1], ease: EASE_OUT }}
        className="absolute bottom-0 right-0 h-10 w-10 rounded-full border border-primary/35"
      />
      <motion.span
        initial={{ opacity: 0, y: 10, scale: 0.4 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ delay: 1.75, type: "spring", stiffness: 380, damping: 18 }}
        className="absolute bottom-0 right-1 z-10 flex h-7 w-7 items-center justify-center rounded-lg bg-primary/15 text-primary shadow-sm"
      >
        <Library className="h-3.5 w-3.5" />
      </motion.span>
    </SceneShell>
  );
}

/** History — clock hands sweep a full turn while activity rows restore. */
function HistoryScene() {
  return (
    <SceneShell>
      <div className="relative flex h-full w-full items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.6 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.05, duration: 0.6, ease: EASE_OUT }}
          className="relative mr-3 flex h-12 w-12 items-center justify-center rounded-full border border-primary/30 bg-card/90 text-primary/40 shadow-md"
        >
          <motion.span
            aria-hidden="true"
            animate={{ scale: [1, 1.14, 1], opacity: [0.3, 0.65, 0.3] }}
            transition={{ delay: 0.9, duration: 2.0, repeat: Infinity, ease: "easeInOut" }}
            className="absolute inset-0 rounded-full border border-primary/30"
          />
          <Clock3 className="h-4 w-4 text-primary/50" />
          <motion.span
            initial={{ rotate: -140 }}
            animate={{ rotate: [-140, 0, 360] }}
            transition={{
              delay: 0.2,
              duration: 2.5,
              times: [0, 0.36, 1],
              ease: EASE_OUT,
            }}
            className="absolute left-1/2 top-1/2 h-[16px] w-px origin-bottom -translate-x-1/2 -translate-y-full bg-primary"
          />
          <motion.span
            initial={{ rotate: -220 }}
            animate={{ rotate: [-220, 0, 30] }}
            transition={{
              delay: 0.2,
              duration: 2.5,
              times: [0, 0.5, 1],
              ease: EASE_OUT,
            }}
            className="absolute left-1/2 top-1/2 h-[11px] w-px origin-bottom -translate-x-1/2 -translate-y-full bg-primary/70"
          />
          <span className="absolute left-1/2 top-1/2 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary" />
        </motion.div>
        <div className="space-y-2">
          {[0, 1, 2, 3].map((index) => (
            <motion.div
              key={index}
              initial={{ opacity: 0, x: -12 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{
                delay: 0.6 + index * 0.25,
                duration: 0.5,
                ease: EASE_OUT,
              }}
              className="flex items-center gap-1.5"
            >
              <motion.span
                animate={{ opacity: [0.35, 1, 0.35] }}
                transition={{
                  delay: 1.2 + index * 0.2,
                  duration: 1.8,
                  repeat: Infinity,
                  ease: "easeInOut",
                }}
                className="h-1.5 w-1.5 rounded-full bg-primary/70"
              />
              <span
                className="h-1.5 rounded-full bg-foreground/12"
                style={{ width: `${[52, 38, 46, 30][index]}px` }}
              />
            </motion.div>
          ))}
        </div>
      </div>
    </SceneShell>
  );
}

/** Settings — sliders glide to one value, then readjust to another. */
function SettingsScene() {
  const sliders = [
    { first: 62, second: 44 },
    { first: 34, second: 72 },
    { first: 78, second: 56 },
  ];
  return (
    <SceneShell>
      <div className="relative flex h-full w-full items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 10, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ delay: 0.05, duration: 0.7, ease: EASE_OUT }}
          className={cn(SHEET_CLASS, "relative h-[92px] w-[112px] p-3")}
        >
          <div className="mb-2.5 flex items-center justify-between text-primary">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <motion.span
              animate={{ rotate: [0, 90, 90, 0] }}
              transition={{
                delay: 0.9,
                duration: 2.2,
                times: [0, 0.4, 0.6, 1],
                repeat: Infinity,
                repeatDelay: 0.2,
                ease: "easeInOut",
              }}
              className="flex"
            >
              <Settings2 className="h-3 w-3 opacity-60" />
            </motion.span>
          </div>
          <div className="space-y-2.5">
            {sliders.map(({ first, second }, index) => {
              const delay = 0.4 + index * 0.14;
              const timing = {
                delay,
                duration: 2.0,
                times: [0, 0.52, 1],
                ease: EASE_OUT,
              };
              return (
                <div key={index} className="relative h-1 rounded-full bg-foreground/10">
                  <motion.span
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: [0, first / 100, second / 100] }}
                    transition={timing}
                    className="absolute inset-y-0 left-0 w-full origin-left rounded-full bg-primary/60"
                  />
                  <motion.span
                    initial={{ left: "4%" }}
                    animate={{ left: ["4%", `${first}%`, `${second}%`] }}
                    transition={timing}
                    className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/40 bg-card shadow-sm"
                  />
                </div>
              );
            })}
          </div>
        </motion.div>
      </div>
    </SceneShell>
  );
}

/** Fallback — a generic sheet drifts in and breathes. */
function DefaultScene() {
  return (
    <SceneShell>
      <div className="relative flex h-full w-full items-center justify-center">
        <motion.div
          initial={{ opacity: 0, scale: 0.82, rotate: -6 }}
          animate={{ opacity: 1, scale: 1, rotate: 0 }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
          className={cn(SHEET_CLASS, "relative h-[92px] w-[66px] p-2.5")}
        >
          <SheetHeader />
          <div className="mt-2.5">
            <Lines count={4} />
          </div>
          <motion.span
            animate={{ opacity: [0.15, 0.7, 0.15] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
            className="absolute inset-0 rounded-[9px] ring-1 ring-inset ring-primary/25"
          />
        </motion.div>
      </div>
    </SceneShell>
  );
}

const SCENES: Record<ToolRoute, () => ReactNode> = {
  "/": HomeScene,
  "/split": SplitScene,
  "/merge": MergeScene,
  "/latex": LatexScene,
  "/convert": ConvertScene,
  "/flatten": FlattenScene,
  "/compress": CompressScene,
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
        <motion.div
          aria-hidden="true"
          animate={{ opacity: [0.45, 0.85, 0.45], scale: [0.92, 1.08, 0.92] }}
          transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
          className="pointer-events-none absolute inset-0 rounded-full bg-primary/12 blur-2xl"
        />
        <Scene />
      </div>
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08, duration: 0.4, ease: EASE_OUT }}
        className="flex items-center gap-1.5 rounded-full border border-primary/25 bg-card/85 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.2em] text-primary shadow-sm backdrop-blur-sm sm:text-[10px]"
      >
        <Icon className="h-2.5 w-2.5" />
        {label}
      </motion.div>
    </div>
  );
}
