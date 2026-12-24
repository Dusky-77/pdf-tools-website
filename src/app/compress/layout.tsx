import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Compress PDF",
  description:
    "Compress PDFs with lossless structure optimization, selective JPEG/DPI recompression, grayscale, or Ghostscript presets. Compare before/after sizes and keep the original when nothing gets smaller.",
};

export default function CompressLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
