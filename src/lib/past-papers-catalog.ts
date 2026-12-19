// Generated from the copied fetcher's subject modules (past_paper_fetcher/main.py
// and subjects/*/*.py). Keep this list in sync with those files; the API
// bridge reads the real subject modules at runtime, this catalog only drives UI.

export type PastPaperLevel = "IGCSE" | "O-Level" | "A-Level";

export type PastPaperSubject = {
  code: string;
  name: string;
  level: PastPaperLevel;
  /** Paper numbers passed to the subject module (range(1, n+1)). */
  papers: number[];
};

export const PAST_PAPER_SUBJECTS: PastPaperSubject[] = [
  { code: "0452", name: "IGCSE Accounting", level: "IGCSE", papers: [1, 2] },
  { code: "0606", name: "IGCSE Additional Mathematics", level: "IGCSE", papers: [1, 2] },
  { code: "0610", name: "IGCSE Biology", level: "IGCSE", papers: [1, 2, 3, 4, 5, 6] },
  { code: "0450", name: "IGCSE Business Studies", level: "IGCSE", papers: [1, 2] },
  { code: "0620", name: "IGCSE Chemistry", level: "IGCSE", papers: [1, 2, 3, 4, 5, 6] },
  { code: "0478", name: "IGCSE Computer Science", level: "IGCSE", papers: [1, 2] },
  { code: "0455", name: "IGCSE Economics", level: "IGCSE", papers: [1, 2] },
  { code: "0680", name: "IGCSE Environmental Management", level: "IGCSE", papers: [1, 2] },
  { code: "0460", name: "IGCSE Geography", level: "IGCSE", papers: [1, 2, 4] },
  { code: "0417", name: "IGCSE ICT", level: "IGCSE", papers: [1, 2, 3] },
  { code: "0493", name: "IGCSE Islamiyat", level: "IGCSE", papers: [1, 2] },
  { code: "0580", name: "IGCSE Mathematics", level: "IGCSE", papers: [1, 2, 3, 4] },
  { code: "0448", name: "IGCSE Pakistan Studies", level: "IGCSE", papers: [1, 2] },
  { code: "0625", name: "IGCSE Physics", level: "IGCSE", papers: [1, 2, 3, 4, 5, 6] },
  { code: "0495", name: "IGCSE Sociology", level: "IGCSE", papers: [1, 2] },
  { code: "7707", name: "O-Level Accounting", level: "O-Level", papers: [1, 2] },
  { code: "4037", name: "O-Level Additional Mathematics", level: "O-Level", papers: [1, 2] },
  { code: "5090", name: "O-Level Biology", level: "O-Level", papers: [1, 2, 3, 4, 5, 6] },
  { code: "7115", name: "O-Level Business Studies", level: "O-Level", papers: [1, 2] },
  { code: "5070", name: "O-Level Chemistry", level: "O-Level", papers: [1, 2, 3, 4] },
  { code: "2210", name: "O-Level Computer Science", level: "O-Level", papers: [1, 2] },
  { code: "2281", name: "O-Level Economics", level: "O-Level", papers: [1, 2] },
  { code: "5014", name: "O-Level Environmental Management", level: "O-Level", papers: [1, 2] },
  { code: "2217", name: "O-Level Geography", level: "O-Level", papers: [1, 2, 3] },
  { code: "2058", name: "O-Level Islamiyat", level: "O-Level", papers: [1, 2] },
  { code: "4024", name: "O-Level Mathematics", level: "O-Level", papers: [1, 2] },
  { code: "2059", name: "O-Level Pakistan Studies", level: "O-Level", papers: [1, 2] },
  { code: "5054", name: "O-Level Physics", level: "O-Level", papers: [1, 2, 3, 4] },
  { code: "2251", name: "O-Level Sociology", level: "O-Level", papers: [1, 2] },
  { code: "9706", name: "A-Level Accounting", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9700", name: "A-Level Biology", level: "A-Level", papers: [1, 2, 3, 4, 5] },
  { code: "9609", name: "A-Level Business", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9701", name: "A-Level Chemistry", level: "A-Level", papers: [1, 2, 3, 4, 5] },
  { code: "9618", name: "A-Level Computer Science", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9708", name: "A-Level Economics", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9231", name: "A-Level Further Mathematics", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9696", name: "A-Level Geography", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9626", name: "A-Level Information Technology (ICT)", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9709", name: "A-Level Mathematics", level: "A-Level", papers: [1, 2, 3, 4, 5, 6] },
  { code: "9702", name: "A-Level Physics", level: "A-Level", papers: [1, 2, 3, 4, 5] },
  { code: "9990", name: "A-Level Psychology", level: "A-Level", papers: [1, 2, 3, 4] },
  { code: "9699", name: "A-Level Sociology", level: "A-Level", papers: [1, 2, 3, 4] },
];

/** Business Studies syllabus migrations, mirrored from subjects/business/*.py. */
export const PAST_PAPER_BUSINESS_MIGRATIONS: Record<string, { code: string; fromYear: number; name: string; papers: number[] }> = {
  "0450": { code: "0264", fromYear: 2027, name: "IGCSE Business", papers: [1, 2] },
  "7115": { code: "7081", fromYear: 2027, name: "O-Level Business", papers: [1, 2] },
};
