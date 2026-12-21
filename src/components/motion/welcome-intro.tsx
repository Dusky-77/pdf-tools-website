"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  MOTION_PREVIEW_EVENT,
  getMotionPreferences,
  prefersReducedMotion,
  useHydrated,
  useMotionSettings,
} from "@/lib/motion-prefs";
import { WelcomeIntroScene } from "./welcome-intro-scene";

/** Time the constellation floats before it folds away on its own. */
export const INTRO_HOLD_MS = 4100;
/** Exit duration for the automatic "magic away" reveal. */
export const INTRO_EXIT_MS = 520;
/** Exit duration when the visitor skips (click/tap or Escape). */
export const INTRO_SKIP_EXIT_MS = 140;

/**
 * Wait until the document and web fonts are ready, then call back on a paint
 * frame so the intro never races hydration or a flash of unstyled content.
 */
function waitForPageReady(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  let cancelled = false;
  let loadSeen = false;
  let fontsSeen = false;
  let finishTimer: number | undefined;
  let fallbackTimer: number | undefined;

  const cleanup = () => {
    window.removeEventListener("load", onLoad);
    if (finishTimer !== undefined) window.clearTimeout(finishTimer);
    if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
  };

  const finish = () => {
    if (cancelled || fontsSeen) return;
    fontsSeen = true;
    cleanup();
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!cancelled) callback();
      });
    });
  };

  const onLoad = () => {
    if (cancelled || loadSeen) return;
    loadSeen = true;
    if (fallbackTimer !== undefined) {
      window.clearTimeout(fallbackTimer);
      fallbackTimer = undefined;
    }

    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    if (fonts?.ready) {
      // Resolve after fonts settle, but never let a slow font hold the show.
      void fonts.ready.then(finish, finish);
      finishTimer = window.setTimeout(finish, 450);
    } else {
      finish();
    }
  };

  if (document.readyState === "complete") {
    onLoad();
  } else {
    window.addEventListener("load", onLoad, { once: true });
    // Safety valve for a stalled third-party resource.
    fallbackTimer = window.setTimeout(onLoad, 5000);
  }

  return () => {
    cancelled = true;
    cleanup();
  };
}

export function WelcomeIntro() {
  const hydrated = useHydrated();
  const { welcomeIntro } = useMotionSettings();

  const [visible, setVisible] = useState(false);
  const [started, setStarted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [fastExit, setFastExit] = useState(false);
  const [runKey, setRunKey] = useState(0);

  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);
  const visibleRef = useRef(false);
  const leavingRef = useRef(false);
  const enabledRef = useRef(welcomeIntro);
  const mountedRef = useRef(true);
  const cancelWaitRef = useRef<(() => void) | null>(null);
  const autoPlayedRef = useRef(false);

  useEffect(() => {
    enabledRef.current = welcomeIntro;
  }, [welcomeIntro]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const addTimer = useCallback((callback: () => void, delay: number) => {
    const timer = window.setTimeout(callback, delay);
    timersRef.current.push(timer);
  }, []);

  /** Start (or restart) the welcome sequence. */
  const play = useCallback(() => {
    if (!enabledRef.current) return;
    autoPlayedRef.current = true;
    clearTimers();
    cancelWaitRef.current?.();
    cancelWaitRef.current = null;

    visibleRef.current = true;
    leavingRef.current = false;
    setLeaving(false);
    setFastExit(false);
    setStarted(false);
    setRunKey((key) => key + 1);
    setVisible(true);

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = window.requestAnimationFrame(() => {
        if (!mountedRef.current) return;
        rafRef.current = null;
        setStarted(true);

        addTimer(() => {
          if (!mountedRef.current || leavingRef.current) return;
          leavingRef.current = true;
          setFastExit(false);
          setLeaving(true);
          addTimer(() => {
            if (!mountedRef.current) return;
            visibleRef.current = false;
            leavingRef.current = false;
            setVisible(false);
            setStarted(false);
            setLeaving(false);
          }, INTRO_EXIT_MS);
        }, INTRO_HOLD_MS);
      });
    });
  }, [addTimer, clearTimers]);

  /** Fold the overlay away immediately (click/tap/Escape). */
  const skip = useCallback(() => {
    if (!visibleRef.current || leavingRef.current) return;
    clearTimers();
    leavingRef.current = true;
    setFastExit(true);
    setLeaving(true);
    addTimer(() => {
      if (!mountedRef.current) return;
      visibleRef.current = false;
      leavingRef.current = false;
      setVisible(false);
      setStarted(false);
      setLeaving(false);
    }, INTRO_SKIP_EXIT_MS + 20);
  }, [addTimer, clearTimers]);

  // Play once on initial load only after the page is fully ready. The stored
  // preference is read synchronously so a disabled intro can never flash
  // during hydration, and enabling it later does not replay the welcome.
  useEffect(() => {
    if (!hydrated || autoPlayedRef.current) return;

    if (!getMotionPreferences().welcomeIntro || prefersReducedMotion()) {
      autoPlayedRef.current = true;
      return;
    }

    let cancelled = false;
    cancelWaitRef.current = waitForPageReady(() => {
      if (cancelled) return;
      cancelWaitRef.current = null;
      play();
    });

    return () => {
      cancelled = true;
      cancelWaitRef.current?.();
      cancelWaitRef.current = null;
      clearTimers();
    };
  }, [hydrated, play, clearTimers]);

  // Turning the intro off (or enabling reduced motion) dismisses it at once.
  useEffect(() => {
    if (welcomeIntro || !visibleRef.current) return;
    skip();
  }, [welcomeIntro, skip]);

  // Explicit replays from Settings.
  useEffect(() => {
    const onPreview = () => {
      if (!enabledRef.current) return;
      if (leavingRef.current) {
        clearTimers();
        visibleRef.current = false;
        leavingRef.current = false;
        setVisible(false);
        setStarted(false);
        setLeaving(false);
      }
      play();
    };
    window.addEventListener(MOTION_PREVIEW_EVENT, onPreview);
    return () => window.removeEventListener(MOTION_PREVIEW_EVENT, onPreview);
  }, [clearTimers, play]);

  // Escape skips.
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      skip();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, skip]);

  // Hold the page still while the curtain is up, then restore the original style.
  useEffect(() => {
    if (!visible) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [visible]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelWaitRef.current?.();
      cancelWaitRef.current = null;
      clearTimers();
    };
  }, [clearTimers]);

  if (!hydrated || !visible) return null;

  const exitSeconds = (fastExit ? INTRO_SKIP_EXIT_MS : INTRO_EXIT_MS) / 1000;

  return (
    <motion.div
      key={runKey}
      data-testid="welcome-intro"
      data-started={started ? "true" : "false"}
      data-leaving={leaving ? "true" : "false"}
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to PDF Tools"
      onClick={skip}
      initial={false}
      animate={
        leaving
          ? {
              opacity: 0,
              clipPath: "circle(0% at 50% 43%)",
              filter: "blur(10px)",
            }
          : {
              opacity: 1,
              clipPath: "circle(150% at 50% 43%)",
              filter: "blur(0px)",
            }
      }
      transition={{
        duration: leaving ? exitSeconds : 0.24,
        ease: leaving ? [0.65, 0, 0.35, 1] : "easeOut",
      }}
      style={{
        pointerEvents: leaving ? "none" : "auto",
        willChange: "opacity, clip-path, filter",
      }}
      className="fixed inset-0 z-[100] flex select-none flex-col items-center justify-center overflow-hidden bg-background px-4 text-foreground"
    >
      {/* Layered theme-aware backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(60% 52% at 50% 38%, rgb(var(--primary) / 0.24), transparent 72%), radial-gradient(42% 38% at 82% 84%, rgb(var(--glow) / 0.16), transparent 72%), radial-gradient(40% 40% at 14% 18%, rgb(var(--primary) / 0.13), transparent 70%), rgb(var(--background))",
        }}
      />
      <div
        aria-hidden="true"
        className="intro-grid pointer-events-none absolute inset-0 opacity-80"
      />

      <WelcomeIntroScene started={started} leaving={leaving} />

      {/* Subtle, instant skip affordance */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex items-center justify-center px-5 pb-[max(1.1rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-8 sm:pb-7">
        <button
          type="button"
          data-testid="welcome-intro-skip"
          onClick={(event) => {
            event.stopPropagation();
            skip();
          }}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-border/60 bg-card/70 px-3.5 py-2 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur-md transition-colors hover:border-primary/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Skip intro
          <span className="hidden rounded-md border border-border/60 bg-background/70 px-1.5 py-0.5 font-mono text-[9px] leading-none sm:inline">
            Esc
          </span>
        </button>
      </div>
    </motion.div>
  );
}
