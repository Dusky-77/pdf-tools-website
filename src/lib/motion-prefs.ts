"use client";

import { useSyncExternalStore } from "react";

export type MotionPreferenceKey = "welcomeIntro" | "toolTransitions";
export type MotionPreferences = Record<MotionPreferenceKey, boolean>;

export const MOTION_PREFS_STORAGE_KEY = "pdf-tools:motion-prefs";
export const MOTION_PREVIEW_EVENT = "pdf-tools:preview-intro";
export const TOOL_PREVIEW_EVENT = "pdf-tools:preview-tool-transition";

export const DEFAULT_MOTION_PREFS: MotionPreferences = {
  welcomeIntro: true,
  toolTransitions: true,
};

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const listeners = new Set<() => void>();
let currentPreferences: MotionPreferences = DEFAULT_MOTION_PREFS;
let initialized = false;

function normalizePreferences(raw: unknown): MotionPreferences {
  if (!raw || typeof raw !== "object") return DEFAULT_MOTION_PREFS;
  const value = raw as Record<string, unknown>;
  return {
    welcomeIntro:
      typeof value.welcomeIntro === "boolean"
        ? value.welcomeIntro
        : DEFAULT_MOTION_PREFS.welcomeIntro,
    toolTransitions:
      typeof value.toolTransitions === "boolean"
        ? value.toolTransitions
        : DEFAULT_MOTION_PREFS.toolTransitions,
  };
}

function readStorage(): MotionPreferences {
  if (typeof window === "undefined") return DEFAULT_MOTION_PREFS;
  try {
    const raw = window.localStorage.getItem(MOTION_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_MOTION_PREFS;
    return normalizePreferences(JSON.parse(raw));
  } catch {
    // Private mode, disabled storage or a malformed value: stay with defaults.
    return DEFAULT_MOTION_PREFS;
  }
}

function persist(preferences: MotionPreferences) {
  try {
    window.localStorage.setItem(
      MOTION_PREFS_STORAGE_KEY,
      JSON.stringify(preferences),
    );
  } catch {
    // Storage is a convenience; animations still work for this page load.
  }
}

function emit() {
  listeners.forEach((listener) => listener());
}

function onStorage(event: StorageEvent) {
  if (event.key !== MOTION_PREFS_STORAGE_KEY) return;
  if (!event.newValue) {
    currentPreferences = DEFAULT_MOTION_PREFS;
  } else {
    try {
      currentPreferences = normalizePreferences(JSON.parse(event.newValue));
    } catch {
      currentPreferences = DEFAULT_MOTION_PREFS;
    }
  }
  emit();
}

function initialize() {
  if (typeof window === "undefined" || initialized) return;
  initialized = true;
  currentPreferences = readStorage();
  window.addEventListener("storage", onStorage);
}

// Load saved preferences as soon as the client bundle runs. During SSR and
// hydration React uses the default snapshot below, then swaps in these values.
initialize();

function subscribe(listener: () => void) {
  initialize();
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): MotionPreferences {
  initialize();
  return currentPreferences;
}

function getServerSnapshot(): MotionPreferences {
  return DEFAULT_MOTION_PREFS;
}

export function useMotionPreferences(): MotionPreferences {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

/**
 * Read the current preferences synchronously (outside React). Useful for
 * one-shot decisions such as whether the initial intro may autoplay.
 */
export function getMotionPreferences(): MotionPreferences {
  initialize();
  return currentPreferences;
}

export function prefersReducedMotion(): boolean {
  return getReducedMotionSnapshot();
}

export function setMotionPreference(
  key: MotionPreferenceKey,
  value: boolean,
) {
  initialize();
  if (currentPreferences[key] === value) return;
  currentPreferences = { ...currentPreferences, [key]: value };
  persist(currentPreferences);
  emit();
}

function subscribeToReducedMotion(listener: () => void) {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => {};
  }
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function getReducedMotionSnapshot(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

function getReducedMotionServerSnapshot(): boolean {
  return false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToReducedMotion,
    getReducedMotionSnapshot,
    getReducedMotionServerSnapshot,
  );
}

/** True after hydration, false in the server render and hydration pass. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

/**
 * The preferences actually applied after the OS reduced-motion setting wins.
 * The stored toggles stay untouched so they resume when reduced motion is off.
 */
export function useMotionSettings() {
  const preferences = useMotionPreferences();
  const reduceMotion = usePrefersReducedMotion();
  return {
    preferences,
    reduceMotion,
    welcomeIntro: preferences.welcomeIntro && !reduceMotion,
    toolTransitions: preferences.toolTransitions && !reduceMotion,
  };
}
