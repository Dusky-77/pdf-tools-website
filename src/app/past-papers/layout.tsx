import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Past Paper Fetcher - Cambridge IGCSE, O-Level & A-Level Papers",
  description:
    "Fetch Cambridge past papers on demand: question papers, mark schemes, examiner reports and inserts from the original multi-source fetcher, with yearly merges and a single ZIP download. Nothing is stored.",
};

export default function PastPapersLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
