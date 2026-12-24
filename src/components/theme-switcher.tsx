"use client";

import * as React from "react";
import { useTheme } from "next-themes";
import { motion, AnimatePresence } from "framer-motion";
import { Sun, Moon, Sparkles, CloudFog, Coffee, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

const themes = [
  { id: "light", label: "Light", icon: Sun, description: "Soft & clean" },
  { id: "dark", label: "Dark", icon: Moon, description: "Deep charcoal" },
  { id: "midnight", label: "Midnight", icon: Sparkles, description: "Violet accents" },
  { id: "haze", label: "Haze", icon: CloudFog, description: "Glassy teal" },
  { id: "latte", label: "Latte", icon: Coffee, description: "Warm cream & espresso" },
] as const;

export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, setTheme, resolvedTheme } = useTheme();
  const [open, setOpen] = React.useState(false);
  // Hydration-safe "mounted" flag without a setState-in-effect cascade.
  const mounted = React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );
  const containerRef = React.useRef<HTMLDivElement>(null);

  // Close on outside click / escape
  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointer = (e: MouseEvent | PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);

  if (!mounted) {
    return (
      <Button variant="outline" size="icon" className={cn("rounded-xl", className)} disabled>
        <Sun className="h-4 w-4" />
      </Button>
    );
  }

  const current = themes.find((t) => t.id === (theme || resolvedTheme)) || themes[0];
  const Icon = current.icon;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setOpen((o) => !o)}
        className="gap-2 rounded-xl border-border/60 bg-background/60 backdrop-blur-md"
        aria-expanded={open}
        aria-haspopup="listbox"
      >
        <Icon className="h-4 w-4" />
        <span className="hidden sm:inline">{current.label}</span>
        <ChevronDown
          className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")}
        />
      </Button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 28 }}
            className="absolute right-0 top-full z-[60] mt-2 w-60 origin-top-right overflow-hidden rounded-2xl border border-border/70 bg-popover/95 p-1.5 shadow-2xl shadow-black/20 backdrop-blur-xl"
            role="listbox"
          >
            {themes.map((t) => {
              const TIcon = t.icon;
              const selected = (theme || resolvedTheme) === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  onClick={() => {
                    setTheme(t.id);
                    setOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                    selected
                      ? "bg-primary/15 text-primary"
                      : "text-foreground hover:bg-accent/60"
                  )}
                >
                  <div
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-lg",
                      selected ? "bg-primary/20" : "bg-muted/60"
                    )}
                  >
                    <TIcon className="h-4 w-4" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium">{t.label}</div>
                    <div className="text-xs text-muted-foreground">{t.description}</div>
                  </div>
                  {selected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
