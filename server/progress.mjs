// Learning progress persisted as one readable JSON file (data/progress.json).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { emptyProgress, qkey } from "../shared/report.mjs";

const clip = (text, max) => {
  const s = String(text ?? "");
  return s.length > max ? s.slice(0, max) + "\n…（已截断）" : s;
};

export class ProgressStore {
  constructor(file) {
    this.file = file;
    this.chain = Promise.resolve();
  }

  async load() {
    try {
      const data = JSON.parse(await readFile(this.file, "utf8"));
      return { ...emptyProgress(), ...data };
    } catch {
      return emptyProgress();
    }
  }

  /** Run `mutator(data)` against the latest file contents and persist the result. */
  update(mutator) {
    const run = this.chain.then(async () => {
      const data = await this.load();
      const result = mutator(data);
      data.updatedAt = new Date().toISOString();
      await mkdir(dirname(this.file), { recursive: true });
      const tmp = `${this.file}.${process.pid}.tmp`;
      await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
      await rename(tmp, this.file);
      return result;
    });
    this.chain = run.catch(() => {});
    return run;
  }
}

export function ensureEntry(progress, bankId, questionId) {
  const key = qkey(bankId, questionId);
  if (!progress.questions[key]) {
    progress.questions[key] = { status: "unanswered", attempts: 0, correctStreak: 0, history: [] };
  }
  return progress.questions[key];
}

export function recordAttempt(progress, bankId, questionId, { status, score, answer, code, run, durationMs }) {
  const entry = ensureEntry(progress, bankId, questionId);
  const now = new Date().toISOString();
  entry.attempts = (entry.attempts ?? 0) + 1;
  entry.status = status;
  entry.score = score;
  entry.correctStreak = status === "correct" ? (entry.correctStreak ?? 0) + 1 : 0;
  entry.lastAt = now;
  if (answer !== undefined) entry.lastAnswer = answer;
  if (code !== undefined) entry.lastCode = clip(code, 20000);
  if (run !== undefined) entry.lastRun = run;
  entry.history = [...(entry.history ?? []), { at: now, status, score, durationMs: durationMs ?? null }].slice(-20);
  return entry;
}

/** Compact view of a code run, kept for the report and for debugging with an agent. */
export function summarizeRun(out) {
  return {
    passed: out.passed,
    total: out.total,
    buildError: out.build && !out.build.ok ? clip(out.build.stderr, 3000) : undefined,
    failed: (out.results ?? [])
      .filter((r) => !r.pass)
      .slice(0, 3)
      .map((r) => ({
        name: r.name,
        stdin: clip(r.stdin, 500),
        expected: clip(r.expected, 1000),
        actual: clip(r.actual, 1000),
        stderr: clip(r.stderr, 1500),
      })),
  };
}

export function entrySummary(entry) {
  if (!entry) return { status: "unanswered", attempts: 0, correctStreak: 0, lastAt: null, revealed: false };
  return {
    status: entry.status ?? "unanswered",
    attempts: entry.attempts ?? 0,
    correctStreak: entry.correctStreak ?? 0,
    lastAt: entry.lastAt ?? null,
    revealed: Boolean(entry.revealed),
  };
}
