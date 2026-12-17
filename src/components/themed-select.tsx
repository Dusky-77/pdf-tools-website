"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export type ThemedSelectOption = {
  value: string;
  label: string;
  hint?: string;
};

type MenuPos = {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  placement: "top" | "bottom";
};

const MENU_MIN_WIDTH = 208;
const MENU_GAP = 8;
const VIEWPORT_PAD = 8;

/**
 * An accessible listbox styled and animated like the rest of the app.
 *
 * Native <select> popups are drawn by the OS (plain boxed menus, no theme, no
 * animation), and an in-flow absolute menu gets painted underneath later
 * backdrop-blur cards. The menu is therefore rendered in a portal with fixed
 * positioning, flipping above the trigger when space below is tight.
 */
export function ThemedSelect({
  value,
  onChange,
  options,
  ariaLabel,
  tooltip,
  disabled,
  icon,
  className,
  menuClassName,
}: {
  value: string;
  onChange: (value: string) => void;
  options: ThemedSelectOption[];
  ariaLabel: string;
  tooltip?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  className?: string;
  menuClassName?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [pos, setPos] = React.useState<MenuPos | null>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const selected = options[selectedIndex] ?? options[0];

  const close = React.useCallback((focusButton = false) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  }, []);

  const measure = React.useCallback(
    (flip = true): MenuPos | null => {
      const btn = buttonRef.current;
      if (!btn) return null;
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(Math.max(rect.width, MENU_MIN_WIDTH), vw - VIEWPORT_PAD * 2);
      const left = Math.min(Math.max(rect.left, VIEWPORT_PAD), vw - width - VIEWPORT_PAD);
      const estHeight = Math.min(options.length * 44 + 16, 296);
      const fitsBelow = rect.bottom + MENU_GAP + estHeight <= vh - VIEWPORT_PAD;
      const placeTop = flip && !fitsBelow && rect.top > estHeight + MENU_GAP + VIEWPORT_PAD;
      return placeTop
        ? { left, width, bottom: vh - rect.top + MENU_GAP, placement: "top" }
        : { left, width, top: rect.bottom + MENU_GAP, placement: "bottom" };
    },
    [options.length]
  );

  const openMenu = React.useCallback(() => {
    const next = measure();
    if (!next) return;
    setPos(next);
    setActiveIndex(selectedIndex);
    setOpen(true);
  }, [measure, selectedIndex]);

  // Reposition (not close) on scroll / resize while open.
  React.useEffect(() => {
    if (!open) return;
    const update = () => {
      const next = measure(false);
      if (next) setPos(next);
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, measure]);

  // Close on outside pointerdown / escape.
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close(true);
      }
    };
    const onPointer = (e: PointerEvent) => {
      const t = e.target as Node;
      if (containerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open, close]);

  // Keep the highlighted option visible when navigating with the keyboard.
  React.useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [open, activeIndex]);

  const commit = (index: number) => {
    const opt = options[index];
    if (opt) onChange(opt.value);
    close(true);
  };

  const onButtonKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      if (!open) {
        e.preventDefault();
        openMenu();
      }
    }
  };

  const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      commit(activeIndex);
    } else if (e.key === "Tab") {
      close();
    }
  };

  // The portal stays mounted so AnimatePresence can play the exit animation
  // when the menu closes (unmounting the portal immediately would cut it off).
  const menu =
    typeof document !== "undefined"
      ? createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                key="menu"
                ref={menuRef}
                initial={{
                  opacity: 0,
                  y: pos.placement === "bottom" ? -8 : 8,
                  scale: 0.94,
                }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: pos.placement === "bottom" ? -6 : 6,
                  scale: 0.95,
                  transition: { duration: 0.13, ease: "easeIn" },
                }}
                transition={{ type: "spring", stiffness: 480, damping: 31, mass: 0.7 }}
                style={{
                  position: "fixed",
                  left: pos.left,
                  width: pos.width,
                  ...(pos.placement === "bottom" ? { top: pos.top } : { bottom: pos.bottom }),
                  zIndex: 140,
                  transformOrigin: pos.placement === "bottom" ? "top left" : "bottom left",
                }}
                className={cn(
                  "overflow-hidden rounded-2xl border border-border/70 bg-popover/95 p-1.5 shadow-2xl shadow-black/25 backdrop-blur-xl",
                  menuClassName
                )}
              >
                <div
                  ref={listRef}
                  role="listbox"
                  aria-label={ariaLabel}
                  tabIndex={-1}
                  autoFocus
                  data-scroll-contain
                  onKeyDown={onListKeyDown}
                  className="max-h-72 space-y-0.5 overflow-y-auto pr-0.5 focus:outline-none"
                >
                  {options.map((opt, i) => {
                    const isSelected = opt.value === value;
                    const isActive = i === activeIndex;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        data-index={i}
                        tabIndex={-1}
                        onMouseEnter={() => setActiveIndex(i)}
                        onClick={() => commit(i)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition-colors",
                          isSelected
                            ? "bg-primary/12 font-medium text-primary"
                            : isActive
                              ? "bg-accent/70 text-foreground"
                              : "text-foreground/85"
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">{opt.label}</span>
                          {opt.hint && (
                            <span className="mt-0.5 block truncate text-[10px] font-normal leading-snug text-muted-foreground">
                              {opt.hint}
                            </span>
                          )}
                        </span>
                        {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className="relative" data-tooltip={tooltip}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (disabled) return;
          if (open) setOpen(false);
          else openMenu();
        }}
        onKeyDown={onButtonKeyDown}
        className={cn(
          "inline-flex h-10 items-center gap-1.5 rounded-xl border border-input bg-background/60 pl-2.5 pr-2 text-xs font-medium shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-input disabled:hover:bg-background/60",
          open && "border-primary/50 ring-2 ring-primary/20",
          className
        )}
      >
        {icon && <span className="shrink-0 text-muted-foreground">{icon}</span>}
        <span className="truncate">{selected?.label ?? value}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200", open && "rotate-180")}
        />
      </button>
      {menu}
    </div>
  );
}
