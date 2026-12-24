"use client";

import { motion } from "framer-motion";
import { Merge, Play, Sparkles, Waves } from "lucide-react";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  MOTION_PREVIEW_EVENT,
  TOOL_PREVIEW_EVENT,
  setMotionPreference,
  useMotionSettings,
} from "@/lib/motion-prefs";
import { useSplitterStore } from "@/store/splitter-store";
import { toast } from "sonner";

export default function SettingsPage() {
  const { clearHistory, reset } = useSplitterStore();
  const { preferences, welcomeIntro, toolTransitions, reduceMotion } =
    useMotionSettings();

  const previewIntro = () => {
    window.dispatchEvent(new Event(MOTION_PREVIEW_EVENT));
  };

  const previewToolTransition = () => {
    window.dispatchEvent(
      new CustomEvent(TOOL_PREVIEW_EVENT, { detail: { route: "/merge" } }),
    );
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-8 sm:px-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="mb-2 text-3xl font-bold tracking-tight">Settings</h1>
        <p className="mb-8 text-muted-foreground">
          Appearance and data preferences.
        </p>

        <div className="space-y-6">
          <Card className="overflow-visible relative z-10">
            <CardHeader>
              <CardTitle className="text-lg">Theme</CardTitle>
              <CardDescription>
                Choose between Light, Dark, Midnight, Haze, and Latte. Preference is saved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ThemeSwitcher />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Motion &amp; Animation</CardTitle>
              <CardDescription>
                The welcome sequence on load and a unique scene each time you
                open a tool. Saved to this browser.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-1">
              <div className="flex items-start justify-between gap-4 rounded-xl px-1 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                    <Sparkles className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <label
                      htmlFor="motion-welcome-intro"
                      className="block cursor-pointer text-sm font-medium"
                    >
                      Welcome intro animation
                    </label>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      Floats in after the page is ready and magics away in about
                      4.6 seconds. Click anywhere or press Esc to skip.
                    </p>
                  </div>
                </div>
                <Switch
                  id="motion-welcome-intro"
                  checked={preferences.welcomeIntro}
                  onCheckedChange={(value) =>
                    setMotionPreference("welcomeIntro", value)
                  }
                  aria-label="Welcome intro animation"
                />
              </div>

              <div className="h-px bg-border/60" />

              <div className="flex items-start justify-between gap-4 rounded-xl px-1 py-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
                    <Waves className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <label
                      htmlFor="motion-tool-transitions"
                      className="block cursor-pointer text-sm font-medium"
                    >
                      Tool entry animations
                    </label>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                      A signature scene tailored to each tool that plays for
                      about 2.8 seconds — sheets glide and snap for Merge, a page
                      slices apart for Split, layers tighten for Flatten, and a
                      sheet flips for PDF → SVG. Never blocks the controls.
                    </p>
                  </div>
                </div>
                <Switch
                  id="motion-tool-transitions"
                  checked={preferences.toolTransitions}
                  onCheckedChange={(value) =>
                    setMotionPreference("toolTransitions", value)
                  }
                  aria-label="Tool entry animations"
                />
              </div>

              <div className="mt-2 flex flex-col gap-3 rounded-xl border border-border/60 bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {reduceMotion ? (
                    <span className="font-medium text-foreground">
                      Reduced motion is on in your system settings
                    </span>
                  ) : (
                    "Saved instantly. Changes apply to future intros and tool openings."
                  )}
                  {reduceMotion
                    ? " — both animations stay paused until it is turned off."
                    : null}
                </p>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={previewIntro}
                    disabled={!welcomeIntro}
                    className="gap-1.5"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Preview intro
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={previewToolTransition}
                    disabled={!toolTransitions}
                    className="gap-1.5"
                  >
                    <Merge className="h-3.5 w-3.5" />
                    Preview merge
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Data</CardTitle>
              <CardDescription>
                History is stored only in this browser (localStorage). Files themselves
                are never persisted after download.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button
                variant="outline"
                onClick={() => {
                  clearHistory();
                  toast.success("History cleared");
                }}
              >
                Clear history
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  reset();
                  toast.success("Workspace reset");
                }}
              >
                Reset workspace
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">About</CardTitle>
              <CardDescription>
                A local toolkit built with Next.js, Tailwind, Framer Motion,
                pdf-lib and PyMuPDF. SplitPDF keeps the original CLI logic
                (1-based pages, optional custom names, skipped-page reporting),
                while the Markscheme Extractor parses Cambridge (CAIE) mark
                scheme PDFs — bordered tables, legacy flowing-text layouts, MCQ
                keys and multi-paper bundles — entirely on this machine.
              </CardDescription>
            </CardHeader>
          </Card>
        </div>
      </motion.div>
    </div>
  );
}
