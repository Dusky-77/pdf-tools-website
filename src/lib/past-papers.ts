import {
  PAST_PAPER_BUSINESS_MIGRATIONS,
  PAST_PAPER_SUBJECTS,
  type PastPaperLevel,
  type PastPaperSubject,
} from "@/lib/past-papers-catalog";

export type {
  PastPaperLevel,
  PastPaperSubject,
};
export { PAST_PAPER_BUSINESS_MIGRATIONS, PAST_PAPER_SUBJECTS };

export const PAST_PAPER_LEVELS: PastPaperLevel[] = ["IGCSE", "O-Level", "A-Level"];

export const PAST_PAPER_MIN_YEAR = 2010;
export const PAST_PAPER_MAX_YEAR = 2027;
export const PAST_PAPER_YEARS = Array.from(
  { length: PAST_PAPER_MAX_YEAR - PAST_PAPER_MIN_YEAR + 1 },
  (_, i) => PAST_PAPER_MAX_YEAR - i
);

export const MAX_PAST_PAPER_SUBJECTS = 5;
export const MAX_PAST_PAPER_SESSIONS = 30;
export const LARGE_BATCH_SESSIONS = 9;

/** Codes whose subjects never sit the March series (from common/sessions/rules.py). */
export const PAST_PAPER_NO_MARCH = new Set([
  "2058", "2059", "2210", "2217", "2251", "2281", "4024", "4037",
  "5014", "5054", "5070", "5090", "7081", "7115", "7707",
  "0493", "0448", "9696",
]);

const MARCH_FIRST_YEAR = 2015;

/** Sessions skipped in common/config/settings.py at the time of integration. */
const SKIPPED_SESSIONS = new Set(["2026-w"]);

export type PastPaperSeason = "m" | "s" | "w";
export type PastPaperKind = "qp" | "ms" | "er" | "in";
export type PastPaperSource =
  | "auto"
  | "bestexamhelp"
  | "xtremepapers"
  | "dynamic"
  | "pastpapers.co"
  | "primary";
export type PastPaperNaming = "technical" | "friendly";
export type PastPaperLayout = "folders" | "flat";

export type PastPaperOptions = {
  subjects: string[];
  yearFrom: number;
  yearTo: number;
  seasons: PastPaperSeason[];
  kinds: PastPaperKind[];
  source: PastPaperSource;
  naming: PastPaperNaming;
  layout: PastPaperLayout;
};

export type PastPaperJob = {
  id: string;
  code: string;
  subjectName: string;
  level: PastPaperLevel;
  year: number;
  season: PastPaperSeason;
};

export const PAST_PAPER_SEASONS: {
  id: PastPaperSeason;
  label: string;
  short: string;
  tip: string;
}[] = [
  {
    id: "m",
    label: "Feb / March",
    short: "March",
    tip: "March series (from 2015, and not offered by every subject).",
  },
  {
    id: "s",
    label: "May / June",
    short: "May–June",
    tip: "The main May/June exam series.",
  },
  {
    id: "w",
    label: "Oct / Nov",
    short: "Oct–Nov",
    tip: "The October/November resit series.",
  },
];

export const PAST_PAPER_KINDS: {
  id: PastPaperKind;
  label: string;
  short: string;
  tip: string;
}[] = [
  {
    id: "qp",
    label: "Question papers",
    short: "QP",
    tip: "Question papers (QP) — every component and variant the listings expose.",
  },
  {
    id: "ms",
    label: "Mark schemes",
    short: "MS",
    tip: "Mark schemes (MS) — the matching marking guidance for each paper.",
  },
  {
    id: "er",
    label: "Examiner reports",
    short: "ER",
    tip: "Examiner reports (ER). These are mainly hosted for recent series, so older years often have none.",
  },
  {
    id: "in",
    label: "Inserts",
    short: "IN",
    tip: "Insert booklets (IN / IN2) — mainly Geography, Pakistan Studies and a few other subjects.",
  },
];

export const PAST_PAPER_SOURCES: {
  id: PastPaperSource;
  label: string;
  hint: string;
}[] = [
  {
    id: "auto",
    label: "Automatic (all sources)",
    hint: "Tries bestexamhelp → xtremepapers → DynamicPapers → pastpapers.co → Cambridge Assistant → PapaCambridge, with the original delays and retries.",
  },
  {
    id: "bestexamhelp",
    label: "bestexamhelp",
    hint: "Source only: bestexamhelp. No fallback chain.",
  },
  {
    id: "xtremepapers",
    label: "xtremepapers",
    hint: "Source only: xtremepapers. No fallback chain.",
  },
  {
    id: "dynamic",
    label: "DynamicPapers",
    hint: "Source only: DynamicPapers. No fallback chain.",
  },
  {
    id: "pastpapers.co",
    label: "pastpapers.co",
    hint: "Source only: pastpapers.co. No fallback chain.",
  },
  {
    id: "primary",
    label: "PapaCambridge",
    hint: "Source only: PapaCambridge (primary). No fallback chain.",
  },
];

export const PAST_PAPER_NAMINGS: {
  id: PastPaperNaming;
  label: string;
  example: string;
  tip: string;
}[] = [
  {
    id: "technical",
    label: "Technical",
    example: "0610_s24_qp_11.pdf",
    tip: "Technical naming, e.g. 0610_s24_qp_11.pdf (the fetcher default).",
  },
  {
    id: "friendly",
    label: "Friendly",
    example: "Jun 2024 P11 Q.pdf",
    tip: "Friendly naming, e.g. Jun 2024 P11 Q.pdf, sorted into readable months.",
  },
];

export const PAST_PAPER_LAYOUTS: {
  id: PastPaperLayout;
  label: string;
  tip: string;
}[] = [
  {
    id: "folders",
    label: "Session folders + yearlies",
    tip: "One folder per exam series, plus merged yearly PDFs (one per paper and paper type) at the subject root — the original folder-wise layout.",
  },
  {
    id: "flat",
    label: "Single folder",
    tip: "Every PDF directly inside one subject folder (e.g. \"0610 IGCSE Biology\"). Yearly merges are skipped, exactly like the CLI's flat layout.",
  },
];

export function subjectHasMarch(code: string, year: number): boolean {
  if (year < MARCH_FIRST_YEAR) return false;
  if (PAST_PAPER_NO_MARCH.has(code)) return false;
  return true;
}

export function seasonExists(code: string, year: number, season: PastPaperSeason): boolean {
  if (SKIPPED_SESSIONS.has(`${year}-${season}`)) return false;
  if (season === "m") return subjectHasMarch(code, year);
  return true;
}

/** Build the ordered list of one-request-per-series jobs for the current options. */
export function planPastPaperJobs(options: PastPaperOptions): PastPaperJob[] {
  const byCode = new Map(PAST_PAPER_SUBJECTS.map((s) => [s.code, s]));
  const jobs: PastPaperJob[] = [];
  const low = Math.min(options.yearFrom, options.yearTo);
  const high = Math.max(options.yearFrom, options.yearTo);
  const seasonOrder: PastPaperSeason[] = ["m", "s", "w"];
  for (const code of options.subjects) {
    const subject = byCode.get(code);
    if (!subject) continue;
    for (let year = low; year <= high; year += 1) {
      for (const season of seasonOrder) {
        if (!options.seasons.includes(season)) continue;
        if (!seasonExists(code, year, season)) continue;
        jobs.push({
          id: `${code}:${year}:${season}`,
          code,
          subjectName: subject.name,
          level: subject.level,
          year,
          season,
        });
      }
    }
  }
  return jobs;
}

export function pastPaperSeasonLabel(season: PastPaperSeason): string {
  return PAST_PAPER_SEASONS.find((s) => s.id === season)?.label ?? season;
}

export function pastPaperKindLabel(kind: PastPaperKind): string {
  return PAST_PAPER_KINDS.find((k) => k.id === kind)?.short ?? kind.toUpperCase();
}

export function pastPaperSourceLabel(source: PastPaperSource): string {
  return PAST_PAPER_SOURCES.find((s) => s.id === source)?.label ?? source;
}

/** Per-subject spec run (root folder, actual code, paper list, yearly range). */
export type PastPaperSpecRun = {
  requestedCode: string;
  subjectName: string;
  level: PastPaperLevel;
  code: string;
  name: string;
  root: string;
  papers: number[];
  yearFrom: number;
  yearTo: number;
  flatRoot?: string;
};

/**
 * Mirrors common/runner.run_subject output folders and the business-studies
 * migration in subjects/business/*.py. Used client-side to place merged
 * yearlies exactly where the CLI would write them.
 */
export function pastPaperSpecRuns(
  code: string,
  yearFrom: number,
  yearTo: number,
  layout: PastPaperLayout
): PastPaperSpecRun[] {
  const subject = PAST_PAPER_SUBJECTS.find((s) => s.code === code);
  if (!subject) return [];
  const low = Math.min(yearFrom, yearTo);
  const high = Math.max(yearFrom, yearTo);
  const rootFor = (c: string, name: string) =>
    layout === "flat" ? `${c} ${name}` : `${c}_${name.replace(/ /g, "_")}`;
  const specs: PastPaperSpecRun[] = [
    {
      requestedCode: code,
      subjectName: subject.name,
      level: subject.level,
      code,
      name: subject.name,
      root: rootFor(code, subject.name),
      papers: subject.papers,
      yearFrom: low,
      yearTo: high,
    },
  ];
  const migration = PAST_PAPER_BUSINESS_MIGRATIONS[code];
  if (migration && high >= migration.fromYear) {
    specs.push({
      requestedCode: code,
      subjectName: subject.name,
      level: subject.level,
      code: migration.code,
      name: migration.name,
      root: rootFor(migration.code, migration.name),
      papers: migration.papers,
      yearFrom: Math.max(low, migration.fromYear),
      yearTo: high,
    });
  }
  return specs;
}
