"use client";

import type { ComponentType, ReactNode } from "react";
import { motion, type Variants } from "framer-motion";
import {
  FileCode2,
  FileImage,
  FileText,
  GraduationCap,
  Layers,
  Library,
  Lock,
  Merge,
  Scissors,
  Sparkles,
  Stamp,
} from "lucide-react";
import { PdfShrinkIcon } from "@/components/icons/pdf-shrink-icon";
import { cn } from "@/lib/utils";

const EASE_OUT: [number, number, number, number] = [0.22, 1, 0.36, 1];
const EASE_IN: [number, number, number, number] = [0.65, 0, 0.35, 1];

const ORBIT_ICONS: { icon: ComponentType<{ className?: string }>; angle: number }[] = [
  { icon: Scissors, angle: -90 },
  { icon: Merge, angle: -50 },
  { icon: FileCode2, angle: -10 },
  { icon: FileImage, angle: 30 },
  { icon: PdfShrinkIcon, angle: 70 },
  { icon: Library, angle: 110 },
  { icon: Stamp, angle: 150 },
  { icon: GraduationCap, angle: 190 },
  { icon: Layers, angle: 230 },
];

const ORBIT_RADIUS_X = 41;
const ORBIT_RADIUS_Y = 38;

const ICON_SLOTS = ORBIT_ICONS.map(({ icon, angle }) => {
  const radians = (angle * Math.PI) / 180;
  return {
    icon,
    left: 50 + Math.cos(radians) * ORBIT_RADIUS_X,
    top: 50 + Math.sin(radians) * ORBIT_RADIUS_Y,
    angle,
  };
});

// Deterministic pseudo-random constellation so server and client markup agree.
const PARTICLES = Array.from({ length: 20 }, (_, index) => {
  const angle = ((index * 137.508 + 19) % 360) * (Math.PI / 180);
  const radius = 24 + ((index * 31) % 30);
  return {
    left: 50 + Math.cos(angle) * radius,
    top: 48 + Math.sin(angle) * radius * 0.72,
    size: index % 7 === 0 ? 7 : index % 4 === 0 ? 4 : 2.5,
    delay: (index % 8) * 0.14,
    duration: 2.4 + (index % 5) * 0.28,
    drift: ((index % 5) - 2) * 5,
  };
});

const stackVariants: Variants = {
  hidden: {
    opacity: 0,
    scale: 0.68,
    y: 20,
    rotate: -7,
    filter: "blur(10px)",
  },
  show: {
    opacity: 1,
    scale: 1,
    y: 0,
    rotate: 0,
    filter: "blur(0px)",
    transition: { duration: 0.7, ease: EASE_OUT, delay: 0.04 },
  },
  exit: {
    opacity: 0,
    scale: 0.16,
    y: -8,
    rotate: 24,
    filter: "blur(16px)",
    transition: { duration: 0.4, ease: EASE_IN },
  },
};

const iconGroupVariants: Variants = {
  hidden: { opacity: 0, scale: 0.52, rotate: -16 },
  show: {
    opacity: 1,
    scale: 1,
    rotate: 0,
    transition: { type: "spring", stiffness: 150, damping: 18, delay: 0.2 },
  },
  exit: {
    opacity: 0,
    scale: 0.28,
    rotate: 20,
    transition: { duration: 0.36, ease: EASE_IN },
  },
};

const iconTileVariants: Variants = {
  hidden: { opacity: 0, scale: 0.2, rotate: -28 },
  show: (index: number) => ({
    opacity: 1,
    scale: 1,
    rotate: 0,
    transition: {
      type: "spring",
      stiffness: 360,
      damping: 21,
      delay: 0.27 + index * 0.045,
    },
  }),
  exit: {
    opacity: 0,
    scale: 0.24,
    rotate: 30,
    transition: { duration: 0.28, ease: EASE_IN },
  },
};

const orbitVariants: Variants = {
  hidden: { opacity: 0, scale: 0.86 },
  show: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.8, ease: EASE_OUT, delay: 0.1 },
  },
  exit: { opacity: 0, scale: 1.18, transition: { duration: 0.34 } },
};

const copyVariants: Variants = {
  hidden: { opacity: 0, y: 24, filter: "blur(10px)" },
  show: {
    opacity: 1,
    y: 0,
    filter: "blur(0px)",
    transition: { duration: 0.68, ease: EASE_OUT, delay: 0.22 },
  },
  exit: {
    opacity: 0,
    y: -26,
    scale: 1.08,
    filter: "blur(14px)",
    transition: { duration: 0.36, ease: EASE_IN },
  },
};

export function WelcomeIntroScene({
  started,
  leaving,
}: {
  started: boolean;
  leaving: boolean;
}) {
  const state = started ? (leaving ? "exit" : "show") : "hidden";

  return (
    <div className="relative z-10 flex min-h-0 w-full max-w-5xl flex-1 flex-col items-center justify-center">
      <div className="relative h-[clamp(230px,40vh,390px)] w-full max-w-[860px]">
        {/* Orbiting dashed paths and travelling sparks */}
        <motion.svg
          viewBox="0 0 800 400"
          aria-hidden="true"
          initial="hidden"
          animate={state}
          exit="exit"
          variants={orbitVariants}
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible text-primary"
        >
          <ellipse
            cx="400"
            cy="200"
            rx="332"
            ry="146"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.18"
            strokeWidth="1"
            strokeDasharray="2 8"
          />
          <ellipse
            cx="400"
            cy="200"
            rx="278"
            ry="118"
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.09"
            strokeWidth="1"
          />
        </motion.svg>

        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          initial={false}
          animate={started && !leaving ? { rotate: 360 } : { rotate: 0 }}
          transition={{ duration: 34, repeat: Infinity, ease: "linear" }}
        >
          <span className="absolute left-1/2 top-[7%] h-1.5 w-1.5 -translate-x-1/2 rounded-full bg-primary shadow-[0_0_14px_rgb(var(--primary))]" />
          <span className="absolute left-[8%] top-1/2 h-1 w-1 rounded-full bg-primary/60" />
        </motion.div>

        {/* Ambient particles */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {PARTICLES.map((particle, index) => (
            <motion.span
              key={index}
              className="absolute rounded-full bg-primary"
              style={{
                left: `${particle.left}%`,
                top: `${particle.top}%`,
                width: particle.size,
                height: particle.size,
                opacity: 0,
              }}
              animate={
                started && !leaving
                  ? {
                      opacity: [0, 0.75, 0.12, 0.65, 0],
                      y: [0, -13, -24, -40],
                      x: [0, particle.drift, particle.drift * 1.4, particle.drift * 2],
                      scale: [0.3, 1, 0.7, 0.2],
                    }
                  : { opacity: 0 }
              }
              transition={{
                duration: particle.duration,
                delay: particle.delay,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          ))}
        </div>

        {/* Floating document stack */}
        <div
          className="pointer-events-none absolute left-1/2 top-1/2 z-10"
          style={{ transform: "translate(-50%, -50%)" }}
        >
          <motion.div
            initial="hidden"
            animate={state}
            exit="exit"
            variants={stackVariants}
            className="relative h-[132px] w-[98px] sm:h-[168px] sm:w-[124px]"
          >
            <div className="absolute -inset-10 rounded-full bg-primary/20 blur-3xl" />
            <div className="absolute inset-0 -rotate-6 rounded-[20px] border border-primary/15 bg-card/45 shadow-xl" />
            <div className="absolute inset-0 rotate-[7deg] rounded-[20px] border border-primary/20 bg-card/55 shadow-xl" />

            <motion.div
              animate={{ y: [0, -7, 0], rotate: [0, -0.7, 0] }}
              transition={{ duration: 4.4, repeat: Infinity, ease: "easeInOut" }}
              className="absolute inset-0 overflow-hidden rounded-[20px] border border-primary/30 bg-card/95 shadow-[0_30px_70px_-24px_rgb(var(--primary)/0.65)] backdrop-blur-xl"
            >
              <div className="flex items-center justify-between px-3.5 pt-3.5 sm:px-4 sm:pt-4">
                <span className="h-2 w-8 rounded-full bg-primary/70 sm:w-10" />
                <span className="flex h-5 w-5 items-center justify-center rounded-md bg-primary/12 text-primary">
                  <FileText className="h-3 w-3" />
                </span>
              </div>
              <div className="space-y-2 px-3.5 pt-4 sm:px-4 sm:pt-5">
                <span className="block h-1.5 w-full rounded-full bg-foreground/12" />
                <span className="block h-1.5 w-4/5 rounded-full bg-foreground/12" />
                <span className="block h-1.5 w-11/12 rounded-full bg-foreground/12" />
                <span className="block h-1.5 w-2/3 rounded-full bg-foreground/10" />
              </div>
              <div className="absolute inset-x-3.5 bottom-3.5 flex items-end justify-between sm:inset-x-4 sm:bottom-4">
                <span className="flex h-7 w-10 items-center justify-between rounded-lg border border-primary/20 bg-primary/10 px-1.5">
                  <span className="h-1 w-1 rounded-full bg-primary/50" />
                  <span className="h-1 w-1 rounded-full bg-primary/50" />
                  <span className="h-1 w-1 rounded-full bg-primary/50" />
                </span>
                <span className="flex items-center gap-1 text-[7px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/70 sm:text-[8px]">
                  <Lock className="h-2.5 w-2.5 text-primary/70" />
                  Local
                </span>
              </div>
            </motion.div>

            <motion.span
              aria-hidden="true"
              className="absolute -right-5 -top-4 text-primary"
              animate={{ opacity: [0.4, 1, 0.45], scale: [0.85, 1.12, 0.9], rotate: [0, 16, 0] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: "easeInOut" }}
            >
              <Sparkles className="h-5 w-5 drop-shadow-[0_0_10px_rgb(var(--primary)/0.7)]" />
            </motion.span>
          </motion.div>
        </div>

        {/* Shimmering tool tiles around the document */}
        <motion.div
          aria-hidden="true"
          className="absolute inset-0"
          initial="hidden"
          animate={state}
          exit="exit"
          variants={iconGroupVariants}
        >
          {ICON_SLOTS.map(({ icon: Icon, left, top }, index) => (
            <div
              key={index}
              className="absolute"
              style={{
                left: `${left}%`,
                top: `${top}%`,
                transform: "translate(-50%, -50%)",
              }}
            >
              <motion.div
                custom={index}
                initial="hidden"
                animate={state}
                exit="exit"
                variants={iconTileVariants}
              >
                <motion.div
                  animate={{ y: [0, -5, 0], rotate: [0, index % 2 ? 2 : -2, 0] }}
                  transition={{
                    duration: 3 + (index % 4) * 0.42,
                    delay: 0.4 + index * 0.11,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                >
                  <div
                    className={cn(
                      "motion-shine flex h-10 w-10 items-center justify-center rounded-xl border border-primary/25 bg-card/75 text-primary shadow-[0_10px_30px_-14px_rgb(var(--primary)/0.7)] backdrop-blur-md",
                      "sm:h-12 sm:w-12 sm:rounded-[14px]",
                      index % 3 === 0 && "bg-primary/10",
                    )}
                  >
                    <Icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" />
                  </div>
                </motion.div>
              </motion.div>
            </div>
          ))}
        </motion.div>
      </div>

      <motion.div
        className="relative z-10 mt-1 flex flex-col items-center px-3 text-center sm:mt-3"
        initial="hidden"
        animate={state}
        exit="exit"
        variants={copyVariants}
      >
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-primary/25 bg-card/65 px-3.5 py-1.5 text-[10px] font-semibold uppercase tracking-[0.28em] text-primary shadow-sm backdrop-blur-md sm:text-[11px]">
          <Sparkles className="h-3 w-3" />
          Welcome to
        </div>

        <h2 className="intro-title text-[clamp(2.9rem,9.5vw,5.2rem)] font-bold leading-none tracking-[-0.045em]">
          PDF Tools
        </h2>

        <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground sm:text-base">
          Every page, beautifully in hand.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[9px] font-semibold uppercase tracking-[0.24em] text-muted-foreground/75 sm:text-[10px]">
          <SceneWord>Split</SceneWord>
          <Dot />
          <SceneWord>Merge</SceneWord>
          <Dot />
          <SceneWord>Compile</SceneWord>
          <Dot />
          <SceneWord>Discover</SceneWord>
        </div>

        <div className="mt-6 h-[2px] w-36 overflow-hidden rounded-full bg-primary/10">
          <motion.div
            className="h-full w-full origin-left rounded-full bg-gradient-to-r from-primary/30 via-primary to-primary/30"
            initial={{ scaleX: 0 }}
            animate={started && !leaving ? { scaleX: 1 } : { scaleX: 0 }}
            transition={{ duration: started ? 3.85 : 0.2, ease: EASE_OUT }}
          />
        </div>
      </motion.div>
    </div>
  );
}

function SceneWord({ children }: { children: ReactNode }) {
  return <span>{children}</span>;
}

function Dot() {
  return <span aria-hidden="true" className="h-1 w-1 rounded-full bg-primary/50" />;
}
