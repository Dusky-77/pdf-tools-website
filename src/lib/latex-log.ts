import type { LatexDiagnostic } from "@/lib/latex-types";

/**
 * Parse a TeX engine log into human-readable diagnostics.
 *
 * Engines are run with `-file-line-error`, so most errors look like:
 *   main.tex:12: Undefined control sequence.
 * Older/cascading errors only appear as:
 *   ! Emergency stop.
 *   l.12 \badmacro
 * and we recover the line number from the `l.<n>` context line.
 */

const FILE_LINE_RE =
  /^(?:\.\/)?([^\s:][^:]*?):(\d+):\s*(.+?)\s*$/;
const WARNING_START_RE =
  /^(LaTeX|Package\s+\S+|Class\s+\S+|LaTeX Font)\s+(?:Font\s+)?Warning:\s*(.*)$/;

function cleanMessage(message: string): string {
  return message
    .replace(/\s+/g, " ")
    .replace(/\s+on input line \d+\.?\s*$/i, "")
    .replace(/\s+$/, "")
    .trim();
}

function findLineNumber(lines: string[], from: number, span: number): number | null {
  const end = Math.min(lines.length, from + span);
  for (let i = from; i < end; i += 1) {
    const match = /^l\.(\d+)\s/.exec(lines[i]);
    if (match) return Number(match[1]);
    const inline = /on input line (\d+)/.exec(lines[i]);
    if (inline) return Number(inline[1]);
  }
  return null;
}

export function parseLatexLog(
  log: string,
  mainFile = "main.tex"
): { errors: LatexDiagnostic[]; warnings: LatexDiagnostic[] } {
  const lines = log.replace(/\r\n?/g, "\n").split("\n");
  const errors: LatexDiagnostic[] = [];
  const warnings: LatexDiagnostic[] = [];
  const seen = new Set<string>();

  const push = (
    severity: "error" | "warning",
    message: string,
    line: number | null,
    file: string | null = null
  ) => {
    const text = cleanMessage(message);
    if (!text) return;
    // Drop font-substitution noise; it is rarely something a user can fix.
    if (/^Font shape .* undefined/i.test(text)) return;
    const key = `${severity}|${line ?? ""}|${text.slice(0, 120)}`;
    if (seen.has(key)) return;
    seen.add(key);
    const diagnostic: LatexDiagnostic = {
      line,
      message: text,
      severity,
      file,
    };
    if (severity === "error") errors.push(diagnostic);
    else warnings.push(diagnostic);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].replace(/\s+$/, "");
    if (!line) continue;

    const fileLine = FILE_LINE_RE.exec(line);
    if (fileLine && /\.(tex|sty|cls|def|ltx|cfg)$/i.test(fileLine[1])) {
      const file = fileLine[1].replace(/^\.\//, "");
      const lineNo = Number(fileLine[2]);
      const message = fileLine[3];
      if (WARNING_START_RE.test(message) || /\bWarning:/i.test(message)) {
        push("warning", message, lineNo, file);
      } else {
        push("error", message, file === mainFile ? lineNo : null, file);
      }
      continue;
    }

    if (line.startsWith("!")) {
      const message = line.slice(1).trim();
      let lineNo = findLineNumber(lines, i + 1, 16);
      if (lineNo === null) {
        // Missing files and similar errors are followed by a cascade such as
        // "main.tex:3: Emergency stop." once the engine gives up. Borrow that
        // line number for the real error.
        for (let j = i + 1; j < Math.min(lines.length, i + 16); j += 1) {
          const next = FILE_LINE_RE.exec(lines[j]);
          if (next && next[1].replace(/^\.\//, "") === mainFile) {
            lineNo = Number(next[2]);
            break;
          }
        }
      }
      push("error", message, lineNo, null);
      continue;
    }

    const warning = WARNING_START_RE.exec(line);
    if (warning) {
      const sameLine = /on input line (\d+)/.exec(warning[2]);
      const lineNo = sameLine
        ? Number(sameLine[1])
        : findLineNumber(lines, i + 1, 6);
      push("warning", warning[2], lineNo, null);
    }
  }

  // `Emergency stop.` and the final fatal-error line are usually cascades of
  // the real error; showing only them hides the cause.
  const cascade = /^(Emergency stop\.?|==> Fatal error occurred.*|Job aborted.*)$/i;
  const hasRealError = errors.some((e) => !cascade.test(e.message));
  const finalErrors = (hasRealError
    ? errors.filter((e) => !cascade.test(e.message))
    : errors
  ).slice(0, 60);

  return { errors: finalErrors, warnings: warnings.slice(0, 40) };
}

export function logSuggestsRerun(log: string): boolean {
  return /Rerun to get|Label\(s\) may have changed|Please rerun LaTeX/i.test(log);
}

export function logNeedsBibliography(log: string, code: string): "bibtex" | "biber" | null {
  if (/\\addbibresource|\\printbibliography|biblatex/i.test(code)) return "biber";
  if (/\\bibliography\s*\{|\\bibliographystyle\s*\{/.test(code)) return "bibtex";
  if (/No file main\.bbl|Citation .* undefined/i.test(log)) return "bibtex";
  return null;
}
