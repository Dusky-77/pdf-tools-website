"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  TOOL_PREVIEW_EVENT,
  useMotionSettings,
} from "@/lib/motion-prefs";
import {
  ToolTransitionScene,
  resolveToolRoute,
  type ToolRoute,
} from "./tool-transition-scenes";

/** How long the scene stays fully visible before folding away. */
const SCENE_HOLD_MS = 2600;
/** Exit tween after the hold completes. */
const SCENE_EXIT_MS = 180;
/** Entrance tween. */
const SCENE_ENTER_MS = 140;

/**
 * A short, non-blocking scene that plays over the page while a tool route
 * mounts. It never captures pointer events, so inputs stay usable immediately.
 */
export function ToolTransitionLayer() {
  const pathname = usePathname();
  const { toolTransitions } = useMotionSettings();

  const [visible, setVisible] = useState(false);
  const [route, setRoute] = useState<ToolRoute>("/");
  const [runKey, setRunKey] = useState(0);

  const timersRef = useRef<number[]>([]);
  const lastPathRef = useRef(pathname);
  const visibleRef = useRef(false);
  const enabledRef = useRef(toolTransitions);

  useEffect(() => {
    enabledRef.current = toolTransitions;
  }, [toolTransitions]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current = [];
  }, []);

  const hide = useCallback(() => {
    clearTimers();
    visibleRef.current = false;
    setVisible(false);
  }, [clearTimers]);

  const play = useCallback(
    (next: ToolRoute) => {
      if (!enabledRef.current) return;
      clearTimers();
      setRoute(next);
      setRunKey((key) => key + 1);
      visibleRef.current = true;
      setVisible(true);

      timersRef.current.push(
        window.setTimeout(() => {
          if (!visibleRef.current) return;
          visibleRef.current = false;
          setVisible(false);
        }, SCENE_HOLD_MS),
      );
    },
    [clearTimers],
  );

  // Play on navigation only — never on the first paint (the intro covers that).
  useEffect(() => {
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;
    if (!enabledRef.current) return;
    play(resolveToolRoute(pathname));
  }, [pathname, play]);

  // Turning transitions off (or reduced motion on) drops the current scene.
  useEffect(() => {
    if (!toolTransitions && visibleRef.current) hide();
  }, [toolTransitions, hide]);

  // Replays triggered from Settings.
  useEffect(() => {
    const onPreview = (event: Event) => {
      if (!enabledRef.current) return;
      const detail = (event as CustomEvent<{ route?: string }>).detail;
      play(resolveToolRoute(detail?.route ?? pathname));
    };
    window.addEventListener(TOOL_PREVIEW_EVENT, onPreview);
    return () => window.removeEventListener(TOOL_PREVIEW_EVENT, onPreview);
  }, [pathname, play]);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={runKey}
          data-testid="tool-transition"
          data-route={route}
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.025 }}
          transition={{
            opacity: { duration: SCENE_ENTER_MS / 1000, ease: "easeOut" },
            scale: { duration: SCENE_EXIT_MS / 1000, ease: [0.65, 0, 0.35, 1] },
          }}
          className="pointer-events-none fixed inset-0 z-[70] flex items-center justify-center overflow-hidden"
          style={{
            willChange: "opacity, transform",
            background:
              "radial-gradient(52% 40% at 50% 45%, rgb(var(--background)) 0%, rgb(var(--background)) 58%, rgb(var(--background) / 0.78) 74%, transparent 88%)",
          }}
        >
          <ToolTransitionScene route={route} />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
