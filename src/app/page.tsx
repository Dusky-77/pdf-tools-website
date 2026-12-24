"use client";

import type { ComponentType } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Scissors,
  Merge,
  ArrowRight,
  Shield,
  Zap,
  Layers,
  Sparkles,
  FileImage,
  Stamp,
  GraduationCap,
  FileCode2,
  Library,
} from "lucide-react";
import { PdfShrinkIcon } from "@/components/icons/pdf-shrink-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const tools: {
  href: string;
  icon: ComponentType<{ className?: string }>;
  title: string;
  desc: string;
  cta: string;
  badge?: string;
}[] = [
  {
    href: "/split",
    icon: Scissors,
    title: "Split PDF",
    desc: "Pick any page ranges (overlaps allowed), name each part, download files or a ZIP. Real page previews.",
    cta: "Open splitter",
  },
  {
    href: "/merge",
    icon: Merge,
    title: "Merge PDFs",
    desc: "Upload several PDFs and sort page-by-page (drag individual pages) or file-by-file — or type the order — to build one combined PDF.",
    cta: "Open merger",
    badge: "New",
  },
  {
    href: "/latex",
    icon: FileCode2,
    title: "LaTeX Compiler",
    desc: "Write in a real code editor and compile with XeLaTeX, pdfLaTeX or LaTeX. Live PDF preview, exact error lines, and downloads for the PDF, source and log.",
    cta: "Open compiler",
    badge: "New",
  },
  {
    href: "/markscheme",
    icon: GraduationCap,
    title: "Markscheme Extractor",
    desc: "Cambridge-only. Pull every question, answer, mark and examiner guidance out of mark scheme PDFs — including multi-paper bundles and MCQ keys.",
    cta: "Extract mark schemes",
    badge: "New",
  },
  {
    href: "/convert",
    icon: FileImage,
    title: "PDF → SVG",
    desc: "Turn every page into vector SVG with PyMuPDF. Outline text as paths, copy markup, or download a ZIP.",
    cta: "Open converter",
  },
  {
    href: "/flatten",
    icon: Stamp,
    title: "Flatten PDF",
    desc: "Lock text into unselectable vector outlines (Ghostscript) or full-page raster at custom DPI.",
    cta: "Open flattener",
  },
  {
    href: "/compress",
    icon: PdfShrinkIcon,
    title: "Compress PDF",
    desc: "Shrink PDFs with lossless structure, selective JPEG/DPI recompression, or Ghostscript screen/printer presets. Compare before/after sizes and keep the original if nothing got smaller.",
    cta: "Open compressor",
    badge: "New",
  },
  {
    href: "/past-papers",
    icon: Library,
    title: "Past Paper Fetcher",
    desc: "Pull Cambridge IGCSE, O-Level and A-Level question papers, mark schemes, examiner reports and inserts with the original multi-source fetcher - then download PDFs or one ZIP with yearly merges.",
    cta: "Open fetcher",
    badge: "New",
  },
];

const features = [
  {
    icon: Layers,
    title: "Multiple tools, one UI",
    desc: "Split, merge, compress, flatten and extract mark schemes — all tools share the same calm workspace, themes, and download patterns.",
  },
  {
    icon: Zap,
    title: "Fast workflows",
    desc: "Side panels keep ranges and options visible while you work, and options adapt to what each file supports.",
  },
  {
    icon: Shield,
    title: "Temporary by design",
    desc: "Uploads are processed briefly then discarded. History stays in your browser only.",
  },
  {
    icon: Sparkles,
    title: "Same engines as the CLIs",
    desc: "Split rules from the original splitter; SVG export and mark scheme extraction via PyMuPDF; PDF compression via pikepdf/Pillow with Ghostscript presets.",
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <section className="relative overflow-hidden pt-16 pb-16 sm:pt-24 sm:pb-20">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="relative z-10 text-center"
        >
          <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-border/60 bg-card/60 px-4 py-1.5 text-sm text-muted-foreground backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-primary animate-pulse" />
            Split · Merge · Compress · Markscheme · SVG · No account
          </div>

          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl md:text-6xl">
            PDF tools that feel{" "}
            <span className="bg-gradient-to-r from-primary to-[rgb(var(--primary)/0.7)] bg-clip-text text-transparent">
              calm
            </span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted-foreground">
            Split and merge PDFs, compress oversized files, extract Cambridge
            mark scheme guidelines into clean, exportable questions, export
            every page as SVG, or compile LaTeX with XeLaTeX and download the
            PDF - with previews, side panels, and a premium interface.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-3 sm:gap-4">
            <Button asChild size="xl" variant="glow" className="gap-2">
              <Link href="/split">
                <Scissors className="h-5 w-5" />
                Split a PDF
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/merge">
                <Merge className="h-4 w-4" />
                Merge PDFs
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/latex">
                <FileCode2 className="h-4 w-4" />
                LaTeX Compiler
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/markscheme">
                <GraduationCap className="h-4 w-4" />
                Markscheme Extractor
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/convert">
                <FileImage className="h-4 w-4" />
                PDF → SVG
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/flatten">
                <Stamp className="h-4 w-4" />
                Flatten PDF
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="gap-2">
              <Link href="/compress">
                <PdfShrinkIcon className="h-4 w-4" />
                Compress PDF
              </Link>
            </Button>
          </div>
        </motion.div>

        <div
          className="pointer-events-none absolute left-1/2 top-0 -z-0 h-[420px] w-[700px] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
          style={{
            background:
              "radial-gradient(circle, rgb(var(--primary) / 0.25), transparent 70%)",
          }}
        />
      </section>

      <section className="grid gap-5 pb-16 sm:grid-cols-2">
        {tools.map((t, i) => {
          const Icon = t.icon;
          return (
            <motion.div
              key={t.href}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08 + i * 0.06 }}
            >
              <Link href={t.href} className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <Card className="h-full border-border/50 bg-card/70 transition-all hover:-translate-y-1 hover:shadow-2xl hover:shadow-primary/10 hover:border-primary/30">
                  <CardContent className="p-6 flex flex-col h-full">
                    <div className="mb-4 flex items-center justify-between gap-2">
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        <Icon className="h-6 w-6" />
                      </div>
                      {t.badge && (
                        <span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-primary">
                          {t.badge}
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-semibold">{t.title}</h2>
                    <p className="mt-2 text-sm text-muted-foreground leading-relaxed flex-1">
                      {t.desc}
                    </p>
                    <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary">
                      {t.cta}
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </CardContent>
                </Card>
              </Link>
            </motion.div>
          );
        })}
      </section>

      <section className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4 pb-24">
        {features.map((f, i) => {
          const Icon = f.icon;
          return (
            <motion.div
              key={f.title}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.15 + i * 0.05 }}
            >
              <Card className="h-full border-border/50 bg-card/50">
                <CardContent className="p-5">
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-semibold text-sm">{f.title}</h3>
                  <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                    {f.desc}
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </section>
    </div>
  );
}
