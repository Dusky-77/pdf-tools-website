"use client";

import { motion } from "framer-motion";
import { ThemeSwitcher } from "@/components/theme-switcher";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useSplitterStore } from "@/store/splitter-store";
import { toast } from "sonner";

export default function SettingsPage() {
  const { clearHistory, reset } = useSplitterStore();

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
                Choose between Light, Dark, Midnight, and Haze. Preference is saved.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ThemeSwitcher />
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
