"use client";

import { useEffect } from "react";

/**
 * Momentum-style smooth wheel scrolling for the whole app.
 *
 * Mouse wheels deliver discrete jumps (especially on Windows). This module
 * eases the page (or the nearest scrollable panel under the cursor) toward an
 * accumulated target with a frame-rate independent lerp and a per-frame speed
 * cap, so scrolling flows instead of stepping. When an inner panel reaches its
 * edge the remaining delta is handed to the page so scrolling never stops dead.
 *
 * IMPORTANT: CSS `scroll-behavior: smooth` must stay OFF on html and overflow
 * containers. With it on, every per-frame position write started a fresh
 * native smooth animation and the two systems fought, which felt jumpy/stuck.
 *
 * Disabled for `prefers-reduced-motion`, pinch-zoom (ctrl+wheel), keyboard
 * scrolling, scrollbar drags and touch — those stay native.
 */

type ScrollKey = Element | Window;

type ScrollState = {
  current: number;
  target: number;
  raf: number;
  horizontal: boolean;
  last: number | undefined;
};

const LERP_TAU_MS = 88; // lower = snappier, higher = floatier
const SETTLE_EPSILON = 0.4;
const MAX_STEP_PX = 46; // per 16.7 ms frame, keeps huge wheel bursts flowing

function isWindow(key: ScrollKey): key is Window {
  return key === window;
}

function maxScroll(key: ScrollKey, horizontal: boolean): number {
  if (isWindow(key)) {
    const doc = document.scrollingElement || document.documentElement;
    return Math.max(
      0,
      horizontal
        ? doc.scrollWidth - window.innerWidth
        : doc.scrollHeight - window.innerHeight
    );
  }
  const el = key as Element;
  return Math.max(
    0,
    horizontal ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight
  );
}

function readPos(key: ScrollKey, horizontal: boolean): number {
  if (isWindow(key)) {
    return horizontal ? window.scrollX : window.scrollY;
  }
  const el = key as Element;
  return horizontal ? el.scrollLeft : el.scrollTop;
}

function writePos(key: ScrollKey, value: number, horizontal: boolean) {
  if (isWindow(key)) {
    window.scrollTo({
      left: horizontal ? value : window.scrollX,
      top: horizontal ? window.scrollY : value,
      behavior: "instant" as ScrollBehavior,
    });
    return;
  }
  const el = key as Element;
  el.scrollTo({
    left: horizontal ? value : el.scrollLeft,
    top: horizontal ? el.scrollTop : value,
    behavior: "instant" as ScrollBehavior,
  });
}

const OVERFLOW_RE = /(auto|scroll|overlay)/;

function canScroll(el: Element, horizontal: boolean): boolean {
  if (el === document.body || el === document.documentElement) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (horizontal) {
    if (!OVERFLOW_RE.test(style.overflowX)) return false;
    return el.scrollWidth - el.clientWidth > 1;
  }
  if (!OVERFLOW_RE.test(style.overflowY)) return false;
  return el.scrollHeight - el.clientHeight > 1;
}

/** Nearest ancestor that can actually scroll along the dominant axis. */
function findScrollable(start: EventTarget | null, horizontal: boolean): ScrollKey {
  let node: Node | null = start instanceof Node ? start : null;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node instanceof Element && canScroll(node, horizontal)) return node;
    node = node.parentNode;
  }
  return window;
}

export function SmoothScroll() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (reduce.matches) return;

    const states = new Map<ScrollKey, ScrollState>();

    const stop = (key: ScrollKey) => {
      const st = states.get(key);
      if (!st) return;
      if (st.raf) cancelAnimationFrame(st.raf);
      st.raf = 0;
      st.last = undefined;
      st.target = readPos(key, st.horizontal);
      st.current = st.target;
    };

    const stopAll = () => {
      states.forEach((_, key) => stop(key));
    };

    const step = (key: ScrollKey, st: ScrollState) => {
      const tick = (now: number) => {
        if (st.raf === 0) return;
        if (states.get(key) !== st) {
          st.raf = 0;
          return;
        }
        const prev = st.last ?? now;
        const dt = Math.min(50, Math.max(1, now - prev));
        st.last = now;

        const alpha = 1 - Math.exp(-dt / LERP_TAU_MS);
        const maxStep = MAX_STEP_PX * (dt / 16.667);
        const remaining = st.target - st.current;
        let delta = remaining * alpha;
        if (delta > maxStep) delta = maxStep;
        else if (delta < -maxStep) delta = -maxStep;

        if (Math.abs(remaining) <= SETTLE_EPSILON || Math.abs(delta) < 0.05) {
          st.current = st.target;
          writePos(key, st.current, st.horizontal);
          st.raf = 0;
          st.last = undefined;
          return;
        }
        st.current += delta;
        writePos(key, st.current, st.horizontal);
        st.raf = requestAnimationFrame(tick);
      };
      st.last = undefined;
      st.raf = requestAnimationFrame(tick);
    };

    /**
     * Add `delta` to a scroller's target, clamped to its range.
     * Returns the leftover delta that could not be consumed (at an edge).
     */
    const push = (key: ScrollKey, horizontal: boolean, delta: number): number => {
      const max = maxScroll(key, horizontal);
      if (max <= 0) return delta;

      let st = states.get(key);
      const actual = readPos(key, horizontal);
      if (!st || st.horizontal !== horizontal) {
        if (st) {
          if (st.raf) cancelAnimationFrame(st.raf);
          st.raf = 0;
        }
        st = { current: actual, target: actual, raf: 0, horizontal, last: undefined };
        states.set(key, st);
      } else if (st.raf === 0) {
        // Idle: resync with reality (scrollbar drag, keyboard, layout shift).
        st.current = actual;
        st.target = actual;
      }

      const raw = st.target + delta;
      const next = Math.min(max, Math.max(0, raw));
      const leftover = raw - next;
      if (next !== st.target) {
        st.target = next;
        if (st.raf === 0) step(key, st);
      }
      return leftover;
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.defaultPrevented) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      let dx = e.deltaX * unit;
      let dy = e.deltaY * unit;
      if (e.shiftKey && Math.abs(dx) < Math.abs(dy)) {
        dx = dy;
        dy = 0;
      }
      if (dx === 0 && dy === 0) return;
      const horizontal = Math.abs(dx) > Math.abs(dy);
      const delta = horizontal ? dx : dy;

      const primary = findScrollable(e.target, horizontal);
      // Never scroll the page behind an open modal (body scroll is locked).
      if (isWindow(primary)) {
        if (window.getComputedStyle(document.body).overflow === "hidden") return;
      }
      const leftover = push(primary, horizontal, delta);
      let consumed = leftover !== delta;

      // Hand the remainder to the page so an inner panel reaching its edge
      // continues into a single, unbroken scroll. Menus marked
      // `data-scroll-contain` (e.g. dropdown listboxes) keep the wheel to
      // themselves instead of scrolling the page underneath.
      if (leftover !== 0 && !isWindow(primary)) {
        const contained = primary instanceof Element && primary.hasAttribute("data-scroll-contain");
        if (!contained) {
          const pageLeftover = push(window, horizontal, leftover);
          if (pageLeftover !== leftover) consumed = true;
        }
      }

      if (consumed) e.preventDefault();
    };

    // Keyboard / scrollbar drag / touch take over immediately.
    const cancelKeys = new Set([
      "ArrowUp",
      "ArrowDown",
      "PageUp",
      "PageDown",
      "Home",
      "End",
      " ",
      "Spacebar",
    ]);
    const onKeyDown = (e: KeyboardEvent) => {
      if (cancelKeys.has(e.key)) stopAll();
    };

    window.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown, { passive: true });
    window.addEventListener("pointerdown", stopAll, { passive: true });
    window.addEventListener("touchstart", stopAll, { passive: true });
    window.addEventListener("blur", stopAll);

    return () => {
      stopAll();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", stopAll);
      window.removeEventListener("touchstart", stopAll);
      window.removeEventListener("blur", stopAll);
    };
  }, []);

  return null;
}
