import type { Metadata } from "next";
import { OG_IMAGE, SITE_NAME } from "@/lib/discord-embed";

const title = "Compress PDF";
const description =
  "Compress PDFs with auto-recommended lossless structure optimization, selective JPEG/DPI recompression, grayscale, or Ghostscript presets. Per-file settings, before/after size deltas, and the original kept when nothing gets smaller.";

/**
 * Route-level metadata explicitly repeats the Open Graph / Twitter image so
 * the site banner is never dropped when a nested layout defines its own
 * metadata. The image URL carries the banner's content hash for cache busting.
 */
export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/compress" },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    title: `${title} · ${SITE_NAME}`,
    description,
    url: "/compress",
    locale: "en_US",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: `${title} · ${SITE_NAME}`,
    description,
    images: [OG_IMAGE],
  },
};

export default function CompressLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
