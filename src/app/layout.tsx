import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme-provider";
import { Nav } from "@/components/nav";
import { SmoothScroll } from "@/components/smooth-scroll";
import { TooltipLayer } from "@/components/tooltip-layer";
import { WelcomeIntro } from "@/components/motion/welcome-intro";
import { ToolTransitionLayer } from "@/components/motion/tool-transition-layer";
import {
  DISCORD_COMPONENT_EMBED_JSON,
  OG_IMAGE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_URL,
  THEME_COLOR,
} from "@/lib/discord-embed";
import { Toaster } from "sonner";
import { Analytics } from "@vercel/analytics/next";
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
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_NAME,
    template: `%s · ${SITE_NAME}`,
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    url: "/",
    locale: "en_US",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
};

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
  colorScheme: "light dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Discord Components V2 component embed (Container type 17, not an embed object). */}
        <script
          id="discord:component-embed"
          type="application/json"
          dangerouslySetInnerHTML={{ __html: DISCORD_COMPONENT_EMBED_JSON }}
        />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-dvh flex flex-col antialiased`}
      >
        <ThemeProvider
          attribute="data-theme"
          defaultTheme="light"
          themes={["light", "dark", "midnight", "haze", "latte"]}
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
        <Analytics />
      </body>
    </html>
  );
}
