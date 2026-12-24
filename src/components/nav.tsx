"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Scissors,
  Merge,
  Home,
  History,
  Settings,
  Layers,
  FileImage,
  Stamp,
  GraduationCap,
  FileCode2,
  ChevronDown,
  LayoutGrid,
  Library,
} from "lucide-react";
import { PdfShrinkIcon } from "@/components/icons/pdf-shrink-icon";
import { cn } from "@/lib/utils";
import { ThemeSwitcher } from "@/components/theme-switcher";

type NavIcon = ComponentType<{ className?: string }>;

const links: {
  href: string;
  label: string;
  icon: NavIcon;
  short: string;
  /** Shorter label used in the full inline bar so all links fit. */
  navLabel?: string;
}[] = [
  { href: "/", label: "Home", icon: Home, short: "Home" },
  { href: "/split", label: "Split", icon: Scissors, short: "Split" },
  { href: "/merge", label: "Merge", icon: Merge, short: "Merge" },
  { href: "/latex", label: "LaTeX", icon: FileCode2, short: "LaTeX" },
  { href: "/convert", label: "PDF → SVG", icon: FileImage, short: "SVG" },
  { href: "/flatten", label: "Flatten", icon: Stamp, short: "Flatten" },
  {
    href: "/compress",
    label: "Compress PDF",
    icon: PdfShrinkIcon,
    short: "Shrink",
    navLabel: "Compress",
  },
  { href: "/markscheme", label: "Markscheme", icon: GraduationCap, short: "Marks" },
  {
    href: "/past-papers",
    label: "Past Papers",
    icon: Library,
    short: "Papers",
    navLabel: "Papers",
  },
  { href: "/history", label: "History", icon: History, short: "History" },
  { href: "/settings", label: "Settings", icon: Settings, short: "Settings" },
];

// Shown inline (icon-only) between `lg` and `2xl`; the rest live in the
// expandable "More" menu. At `2xl` and up every link is visible with a label.
const compactLinks = links.slice(0, 4);

function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/" && pathname.startsWith(href));
}

export function Nav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  // Close the menu on outside click and Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/90 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
        <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6 2xl:max-w-7xl">
          <Link href="/" className="group flex shrink-0 items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              <Layers className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight">
              PDF<span className="text-primary">Tools</span>
            </span>
          </Link>

          {/* Full inline navigation on very wide screens. */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 rounded-2xl border border-border/50 bg-card/60 p-1 shadow-sm 2xl:flex"
          >
            {links.map((link) => {
              const active = isActivePath(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "relative flex items-center gap-1 rounded-xl px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {active && (
                    <motion.div
                      layoutId="nav-pill"
                      className="absolute inset-0 rounded-xl bg-primary/12"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <Icon className="relative h-4 w-4" />
                  <span className="relative whitespace-nowrap">
                    {link.navLabel ?? link.label}
                  </span>
                </Link>
              );
            })}
          </nav>

          {/* Compact navigation with an expandable "More" menu. */}
          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 rounded-2xl border border-border/50 bg-card/60 p-1.5 shadow-sm lg:flex 2xl:hidden"
          >
            {compactLinks.map((link) => {
              const active = isActivePath(pathname, link.href);
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={link.label}
                  data-tooltip={link.label}
                  className={cn(
                    "relative flex items-center justify-center rounded-xl p-2.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "text-primary"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {active && (
                    <motion.div
                      layoutId="nav-pill-compact"
                      className="absolute inset-0 rounded-xl bg-primary/12"
                      transition={{ type: "spring", stiffness: 380, damping: 30 }}
                    />
                  )}
                  <Icon className="relative h-4 w-4" />
                </Link>
              );
            })}

            <span
              aria-hidden="true"
              className="mx-1 h-5 w-px shrink-0 bg-border/70"
            />

            <div ref={menuRef} className="relative">
              <button
                type="button"
                aria-expanded={menuOpen}
                aria-controls="nav-more-menu"
                aria-haspopup="menu"
                data-tooltip={menuOpen ? undefined : "All tools"}
                onClick={() => setMenuOpen((open) => !open)}
                className={cn(
                  "flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  menuOpen
                    ? "bg-primary/12 text-primary"
                    : "text-muted-foreground hover:text-foreground"
                )}
              >
                <LayoutGrid className="h-4 w-4" />
                <span className="whitespace-nowrap">More</span>
                <motion.span
                  animate={{ rotate: menuOpen ? 180 : 0 }}
                  transition={
                    reduceMotion
                      ? { duration: 0 }
                      : { type: "spring", stiffness: 520, damping: 28, mass: 0.6 }
                  }
                  className="flex"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </motion.span>
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    id="nav-more-menu"
                    role="menu"
                    aria-label="All tools"
                    initial={{ opacity: 0, y: -10, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{
                      opacity: 0,
                      y: -6,
                      scale: 0.98,
                      transition: reduceMotion
                        ? { duration: 0 }
                        : { duration: 0.15, ease: [0.4, 0, 1, 1] },
                    }}
                    transition={
                      reduceMotion
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 420, damping: 34, mass: 0.7 }
                    }
                    style={{ transformOrigin: "top right", willChange: "transform, opacity" }}
                    className="absolute right-0 top-[calc(100%+0.7rem)] z-50 w-64 overflow-hidden rounded-2xl border border-border/60 bg-card/95 p-2 shadow-2xl backdrop-blur-md"
                  >
                    <p className="px-2.5 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      All tools
                    </p>
                    <div className="grid gap-0.5">
                      {links.map((link, index) => {
                        const active = isActivePath(pathname, link.href);
                        const Icon = link.icon;
                        return (
                          <motion.div
                            key={link.href}
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={
                              reduceMotion
                                ? { duration: 0 }
                                : {
                                    duration: 0.24,
                                    delay: 0.045 + 0.024 * index,
                                    ease: [0.22, 1, 0.36, 1],
                                  }
                            }
                          >
                            <Link
                              href={link.href}
                              role="menuitem"
                              aria-current={active ? "page" : undefined}
                              onClick={() => setMenuOpen(false)}
                              className={cn(
                                "flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                active
                                  ? "bg-primary/10 text-primary"
                                  : "text-muted-foreground hover:bg-muted/50 hover:text-foreground"
                              )}
                            >
                              <Icon className="h-4 w-4 shrink-0" />
                              <span className="whitespace-nowrap">
                                {link.label}
                              </span>
                              {active && (
                                <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                              )}
                            </Link>
                          </motion.div>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <nav
        aria-label="Primary"
        className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-11 items-center gap-0 border-t border-border/60 bg-background/95 px-1 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden supports-[backdrop-filter]:bg-background/80"
      >
        {links.map((link) => {
          const active = isActivePath(pathname, link.href);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-0 py-1.5 text-[7px] font-medium leading-tight tracking-tight transition-colors min-[360px]:text-[8px] sm:text-[9px]",
                active
                  ? "bg-primary/10 text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-[18px] w-[18px] shrink-0" />
              <span className="max-w-full truncate">{link.short}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
