import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Nav } from "@/components/nav";
import { SmoothScroll } from "@/components/smooth-scroll";
import { TooltipLayer } from "@/components/tooltip-layer";
import { WelcomeIntro } from "@/components/motion/welcome-intro";
import { ToolTransitionLayer } from "@/components/motion/tool-transition-layer";
import { Toaster } from "sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PDF Tools & LaTeX Compiler - Split, Merge, Markscheme, SVG",
  description:
    "Compile LaTeX with XeLaTeX, pdfLaTeX or LaTeX, split and merge PDFs, extract Cambridge mark scheme guidelines, export pages to SVG and flatten PDFs with a calm, modern interface.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-dvh flex flex-col antialiased`}
      >
        <ThemeProvider
          attribute="data-theme"
          defaultTheme="light"
          themes={["light", "dark", "midnight", "haze"]}
          enableSystem={false}
          disableTransitionOnChange={false}
        >
          <SmoothScroll />
          <TooltipLayer />
          <Nav />
          {/* Content sits below sticky header; bottom padding clears mobile nav */}
          <main className="relative z-0 flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-10">{children}</main>
          <ToolTransitionLayer />
          <WelcomeIntro />
          <Toaster
            position="bottom-right"
            richColors
            closeButton
            toastOptions={{
              className: "rounded-2xl border border-border/60 shadow-xl",
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}
