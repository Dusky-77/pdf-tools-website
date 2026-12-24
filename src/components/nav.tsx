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
  X,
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
  /** Extra-short label used in the mobile bottom bar. */
  mobileLabel?: string;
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
    mobileLabel: "Compress",
  },
  { href: "/markscheme", label: "Markscheme", icon: GraduationCap, short: "Marks" },
  {
    href: "/past-papers",
    label: "Past Papers",
    icon: Library,
    short: "Papers",
    navLabel: "Papers",
    mobileLabel: "Papers",
  },
  { href: "/history", label: "History", icon: History, short: "History" },
  { href: "/settings", label: "Settings", icon: Settings, short: "Settings" },
];

// Shown inline (icon-only) between `lg` and `2xl`; the rest live in the
// expandable "More" menu. At `2xl` and up every link is visible with a label.
const compactLinks = links.slice(0, 4);

// Mobile bottom bar: four everyday destinations + an "All tools" sheet for the
// rest, so touch targets stay roomy instead of squeezing every link into a row.
const mobilePrimaryHrefs = ["/", "/split", "/compress", "/past-papers"];
const mobilePrimaryLinks = mobilePrimaryHrefs
  .map((href) => links.find((link) => link.href === href))
  .filter((link): link is (typeof links)[number] => Boolean(link));
const mobileOverflowLinks = links.filter(
  (link) => !mobilePrimaryHrefs.includes(link.href)
);

function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || (href !== "/" && pathname.startsWith(href));
}

export function Nav() {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const mobileSheetRef = useRef<HTMLDivElement>(null);
  const mobileTriggerRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();
  const activeOverflowLink = mobileOverflowLinks.find((link) =>
    isActivePath(pathname, link.href)
  );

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

  // Mobile "All tools" sheet: lock background scroll, focus the sheet, close on Escape.
  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    mobileSheetRef.current?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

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

      {/* Mobile bottom bar: 4 primary destinations + "More" to keep targets roomy. */}
      <nav
        aria-label="Primary"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-border/60 bg-background pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-10px_30px_-22px_rgba(0,0,0,0.45)] lg:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-stretch gap-0.5 px-2 min-[360px]:gap-1 min-[360px]:px-3">
          {mobilePrimaryLinks.map((link) => {
            const active = isActivePath(pathname, link.href);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                aria-label={link.label}
                className={cn(
                  "relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-2 text-[9px] font-medium leading-none transition-colors min-[320px]:text-[10px] min-[360px]:px-1 min-[360px]:text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  active
                    ? "text-primary"
                    : "text-muted-foreground active:text-foreground hover:text-foreground"
                )}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-2xl bg-primary/10"
                  />
                )}
                <Icon
                  className={cn(
                    "relative h-5 w-5 shrink-0 transition-transform",
                    active && "scale-105"
                  )}
                />
                <span className="relative max-w-full truncate leading-none">
                  {link.mobileLabel ?? link.short}
                </span>
              </Link>
            );
          })}

          <button
            ref={mobileTriggerRef}
            type="button"
            aria-expanded={mobileOpen}
            aria-haspopup="dialog"
            aria-controls="mobile-all-tools"
            aria-label={
              activeOverflowLink
                ? `More tools — current page: ${activeOverflowLink.label}`
                : "More tools"
            }
            onClick={() => setMobileOpen(true)}
            className={cn(
              "relative flex min-w-0 flex-col items-center justify-center gap-1 rounded-2xl px-0.5 py-2 text-[9px] font-medium leading-none transition-colors min-[320px]:text-[10px] min-[360px]:px-1 min-[360px]:text-[11px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              activeOverflowLink
                ? "text-primary"
                : "text-muted-foreground active:text-foreground hover:text-foreground"
            )}
          >
            {activeOverflowLink && (
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-2xl bg-primary/10"
              />
            )}
            <span className="relative">
              <LayoutGrid className="h-5 w-5" />
              {activeOverflowLink && (
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-primary ring-2 ring-background"
                />
              )}
            </span>
            <span className="relative max-w-full truncate leading-none">
              More
            </span>
          </button>
        </div>
      </nav>

      {/* Mobile "All tools" bottom sheet. */}
      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              key="mobile-tools-backdrop"
              initial={reduceMotion ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{
                opacity: 0,
                transition: reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.16, ease: "easeOut" },
              }}
              transition={reduceMotion ? { duration: 0 } : { duration: 0.2 }}
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
              className="fixed inset-0 z-[55] bg-black/45 backdrop-blur-[2px] lg:hidden"
            />
            <motion.div
              key="mobile-tools-sheet"
              id="mobile-all-tools"
              ref={mobileSheetRef}
              role="dialog"
              aria-modal="true"
              aria-label="All tools"
              tabIndex={-1}
              initial={reduceMotion ? false : { opacity: 0, y: 28 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                y: 24,
                transition: reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.16, ease: [0.4, 0, 1, 1] },
              }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { type: "spring", stiffness: 420, damping: 36, mass: 0.8 }
              }
              className="fixed inset-x-0 bottom-0 z-[60] mx-auto w-full max-w-lg rounded-t-3xl border border-b-0 border-border/60 bg-background/95 shadow-2xl shadow-black/25 backdrop-blur-xl focus:outline-none lg:hidden supports-[backdrop-filter]:bg-background/90"
            >
              <div className="flex justify-center pb-1 pt-2.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-10 rounded-full bg-border"
                />
              </div>

              <div className="flex items-center justify-between gap-3 px-5 pb-3 pt-1">
                <div className="min-w-0">
                  <p className="text-base font-semibold tracking-tight">All tools</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Jump to any PDF, study or LaTeX workspace.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close all tools"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border/60 bg-muted/40 text-muted-foreground transition-colors hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[min(64dvh,32rem)] overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
                <div className="grid grid-cols-2 gap-2 min-[340px]:grid-cols-3">
                  {links.map((link, index) => {
                    const active = isActivePath(pathname, link.href);
                    const Icon = link.icon;
                    return (
                      <motion.div
                        key={link.href}
                        initial={reduceMotion ? false : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={
                          reduceMotion
                            ? { duration: 0 }
                            : {
                                duration: 0.22,
                                delay: 0.03 + 0.022 * index,
                                ease: [0.22, 1, 0.36, 1],
                              }
                        }
                      >
                        <Link
                          href={link.href}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setMobileOpen(false)}
                          className={cn(
                            "flex h-full min-h-[4.75rem] flex-col items-center justify-center gap-2 rounded-2xl border px-2 py-3 text-center transition-colors active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                            active
                              ? "border-primary/40 bg-primary/10 text-primary"
                              : "border-border/50 bg-card/60 text-foreground hover:border-primary/30 hover:bg-card"
                          )}
                        >
                          <span
                            className={cn(
                              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                              active
                                ? "bg-primary text-primary-foreground shadow-sm"
                                : "bg-primary/10 text-primary"
                            )}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          <span className="text-[11px] font-medium leading-tight sm:text-xs">
                            {link.label}
                          </span>
                        </Link>
                      </motion.div>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
