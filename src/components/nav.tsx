"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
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
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ThemeSwitcher } from "@/components/theme-switcher";

const links = [
  { href: "/", label: "Home", icon: Home, short: "Home" },
  { href: "/split", label: "Split", icon: Scissors, short: "Split" },
  { href: "/merge", label: "Merge", icon: Merge, short: "Merge" },
  { href: "/latex", label: "LaTeX", icon: FileCode2, short: "LaTeX" },
  { href: "/convert", label: "PDF → SVG", icon: FileImage, short: "SVG" },
  { href: "/flatten", label: "Flatten", icon: Stamp, short: "Flatten" },
  { href: "/markscheme", label: "Markscheme", icon: GraduationCap, short: "Marks" },
  { href: "/history", label: "History", icon: History, short: "History" },
  { href: "/settings", label: "Settings", icon: Settings, short: "Settings" },
];

export function Nav() {
  const pathname = usePathname();

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/90 backdrop-blur-xl supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="group flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary transition-transform group-hover:scale-105">
              <Layers className="h-5 w-5" />
            </div>
            <span className="text-lg font-semibold tracking-tight">
              PDF<span className="text-primary">Tools</span>
            </span>
          </Link>

          <nav
            aria-label="Primary"
            className="hidden items-center gap-0.5 rounded-2xl border border-border/50 bg-card/60 p-1.5 shadow-sm lg:flex"
          >
            {links.map((link) => {
              const active =
                pathname === link.href ||
                (link.href !== "/" && pathname.startsWith(link.href));
              const Icon = link.icon;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={link.label}
                  data-tooltip={link.label}
                  className={cn(
                    "relative flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring xl:px-3",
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
                  <span className="relative hidden whitespace-nowrap xl:inline">
                    {link.label}
                  </span>
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <nav
        aria-label="Primary"
        className="fixed bottom-0 left-0 right-0 z-50 grid grid-cols-9 items-center gap-0.5 border-t border-border/60 bg-background/95 px-1.5 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden supports-[backdrop-filter]:bg-background/80"
      >
        {links.map((link) => {
          const active =
            pathname === link.href ||
            (link.href !== "/" && pathname.startsWith(link.href));
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-w-0 flex-col items-center gap-0.5 rounded-xl px-0 py-1.5 text-[8px] font-medium leading-tight tracking-tight transition-colors min-[300px]:text-[9px] sm:px-0.5 sm:text-[10px]",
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
