import { spawn } from "child_process";

export type PythonRunResult = {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
};

/**
 * Run a Python script with the first interpreter available on PATH
 * (`python`, `py`, `python3` on Windows; `python3`, `python` elsewhere).
 * Kills the child and resolves with `timedOut: true` after `timeoutMs`.
 */
export function runPython(args: string[], timeoutMs: number): Promise<PythonRunResult> {
  return new Promise((resolve) => {
    const tryCmds =
      process.platform === "win32" ? ["python", "py", "python3"] : ["python3", "python"];
    let idx = 0;
    let settled = false;

    const finish = (result: PythonRunResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const attempt = () => {
      if (idx >= tryCmds.length) {
        finish({ code: 1, stdout: "", stderr: "Python not found on PATH.", timedOut: false });
        return;
      }
      const cmd = tryCmds[idx++];
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(cmd, args, {
          env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
          windowsHide: true,
        });
      } catch {
        attempt();
        return;
      }

      const timer = setTimeout(() => {
        timedOut = true;
        try {
          child.kill();
        } catch {
          // ignore
        }
        finish({ code: null, stdout, stderr, timedOut: true });
      }, timeoutMs);

      child.stdout?.on("data", (d) => (stdout += d.toString("utf8")));
      child.stderr?.on("data", (d) => (stderr += d.toString("utf8")));

      child.on("error", () => {
        clearTimeout(timer);
        if (!stdout && !stderr && !timedOut) {
          attempt();
        }
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) return;
        finish({ code, stdout, stderr, timedOut: false });
      });
    };
    attempt();
  });
}

/** Python logging goes to stderr; stdout contains one JSON object (possibly with stray lines). */
export function parseJsonFromStdout<T>(stdout: string): T | null {
  const text = (stdout || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}
