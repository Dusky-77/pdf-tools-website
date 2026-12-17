"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";

/**
 * Site-themed tooltip layer.
 *
 * Native `title` tooltips are OS-drawn dark boxes that ignore the app theme
 * and appear late with no animation. Instead, elements carry a `data-tooltip`
 * attribute and this single layer (mounted once in the root layout) shows a
 * glassy, animated bubble after a short hover intent, positioned above the
 * element (or below when there is no room). Rendered in a portal so it is
 * never clipped by cards or scroll containers.
 */

type Tip = {
  text: string;
  left: number;
  anchor: { top: number } | { bottom: number };
  placement: "top" | "bottom";
};

const SHOW_DELAY_MS = 420;
const MAX_WIDTH = 288;

export function TooltipLayer() {
  const [tip, setTip] = React.useState<Tip | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const targetRef = React.useRef<Element | null>(null);

  React.useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      targetRef.current = null;
      setTip(null);
    };

    const show = (el: Element) => {
      const text = el.getAttribute("data-tooltip");
      if (!text || !el.isConnected) return;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      if (rect.bottom < 0 || rect.top > window.innerHeight) return;

      const vw = window.innerWidth;
      const half = MAX_WIDTH / 2;
      const center = rect.left + rect.width / 2;
      const clampedCenter = Math.min(Math.max(center, half + 8), vw - half - 8);
      const placeTop = rect.top > 64;

      setTip({
        text,
        left: clampedCenter,
        placement: placeTop ? "top" : "bottom",
        anchor: placeTop
          ? { bottom: window.innerHeight - rect.top + 8 }
          : { top: rect.bottom + 8 },
      });
    };

    const schedule = (el: Element, delay: number) => {
      clearTimer();
      targetRef.current = el;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        if (targetRef.current === el) show(el);
      }, delay);
    };

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target) return;
      const el = target.closest("[data-tooltip]");
      if (!el) return;
      if (targetRef.current === el) return;
      schedule(el, SHOW_DELAY_MS);
    };

    const onPointerOut = (e: PointerEvent) => {
      const active = targetRef.current;
      if (!active) return;
      const related = e.relatedTarget;
      if (related instanceof Node && active.contains(related)) return;
      hide();
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const el = target?.closest("[data-tooltip]");
      if (!el) return;
      schedule(el, 120);
    };

    const onFocusOut = () => hide();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onPointerOver);
    document.addEventListener("pointerout", onPointerOut);
    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);

    return () => {
      clearTimer();
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerout", onPointerOut);
      document.removeEventListener("pointerdown", hide, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("blur", hide);
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {tip && (
        <motion.div
          key={`${tip.text}-${tip.left}-${tip.placement}`}
          role="tooltip"
          initial={{ opacity: 0, x: "-50%", y: tip.placement === "top" ? 4 : -4, scale: 0.95 }}
          animate={{ opacity: 1, x: "-50%", y: 0, scale: 1 }}
          exit={{ opacity: 0, x: "-50%", y: tip.placement === "top" ? 3 : -3, scale: 0.97 }}
          transition={{ type: "spring", stiffness: 520, damping: 32, mass: 0.6 }}
          style={{
            position: "fixed",
            left: tip.left,
            ...tip.anchor,
            zIndex: 200,
            maxWidth: MAX_WIDTH,
            pointerEvents: "none",
          }}
          className="w-max rounded-xl border border-border/70 bg-popover/95 px-2.5 py-1.5 text-xs font-medium leading-snug text-popover-foreground shadow-xl shadow-black/20 backdrop-blur-xl"
        >
          {tip.text}
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
