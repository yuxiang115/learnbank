// Main-thread side of the browser engines: worker lifecycle, time limits, output comparison.
import { compareOutput } from "../lib/compare";
import type { RunOutput, TestResult } from "../types";
import { BROWSER_ENGINES } from "./engines";
import type { EngineRunRequest, EngineStatus, LangRequest, RawResult, WorkerResponse } from "./types";

const workers = new Map<string, Worker>();
let nextId = 1;

// Loading an engine (Pyodide, Yaegi) can take seconds: don't count that against the learner's time limit.
const LOAD_ALLOWANCE_MS = 120_000;
const GRACE_MS = 1_500;
// Interpreted Go is far slower than compiled Go; give it a longer leash.
const SLOW_ENGINES: Record<string, number> = { go: 3 };

class TimeoutError extends Error {}

function getWorker(language: string): { worker: Worker; fresh: boolean } {
  const existing = workers.get(language);
  if (existing) return { worker: existing, fresh: false };
  // Vite analyses worker options at build time, so they must be static.
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  workers.set(language, worker);
  return { worker, fresh: true };
}

function runOne(worker: Worker, language: string, payload: LangRequest, timeoutMs: number, onStatus: EngineStatus): Promise<RawResult> {
  return new Promise((resolve, reject) => {
    const id = nextId++;
    const onMessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (!msg || msg.id !== id) return;
      if (msg.kind === "status") {
        onStatus(msg.message);
        return;
      }
      cleanup();
      const { id: _id, kind: _kind, ...result } = msg;
      resolve(result);
    };
    const onError = (event: ErrorEvent) => {
      cleanup();
      reject(new Error(event.message || "运行引擎崩溃"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
    const timer = setTimeout(() => {
      cleanup();
      worker.terminate();
      workers.delete(language);
      reject(new TimeoutError());
    }, timeoutMs);
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    worker.postMessage({ id, kind: "run", language, ...payload });
  });
}

const timedOut = (test: EngineRunRequest["tests"][number], limit: number): TestResult => ({
  index: test.index,
  name: test.name,
  hidden: test.hidden,
  pass: test.expected == null ? null : false,
  stdin: test.stdin,
  expected: test.expected,
  actual: "",
  stderr: `运行超时（超过 ${limit} ms）`,
  exitCode: null,
  timedOut: true,
  durationMs: limit,
});

/** Run code against a list of tests entirely in the browser. */
export async function runInBrowser(req: EngineRunRequest, onStatus: EngineStatus = () => {}): Promise<RunOutput> {
  const info = BROWSER_ENGINES[req.language];
  const engineLabel = `浏览器 · ${info?.label ?? req.language}`;
  const limit = Math.max(100, (req.timeLimitMs || 3000) * (SLOW_ENGINES[req.language] ?? 1));
  const results: TestResult[] = [];

  for (let i = 0; i < req.tests.length; i += 1) {
    const test = req.tests[i];
    const { worker, fresh } = getWorker(req.language);
    const started = performance.now();
    let raw: RawResult;
    try {
      raw = await runOne(
        worker,
        req.language,
        { code: req.code, harness: req.harness, stdin: test.stdin },
        limit + (fresh ? LOAD_ALLOWANCE_MS : GRACE_MS),
        onStatus,
      );
    } catch (error) {
      if (error instanceof TimeoutError) {
        // An endless loop: the remaining cases would time out as well.
        for (let k = i; k < req.tests.length; k += 1) results.push(timedOut(req.tests[k], limit));
        break;
      }
      return {
        ok: false,
        language: req.language,
        error: `浏览器引擎出错：${error instanceof Error ? error.message : String(error)}`,
        results: [],
        passed: 0,
        total: req.tests.length,
        engine: "browser",
        engineLabel,
      };
    }
    if (raw.errorKind === "compile") {
      return {
        ok: false,
        language: req.language,
        error: "编译失败",
        build: { ok: false, stderr: raw.error ?? raw.stderr, durationMs: raw.durationMs ?? 0 },
        results: [],
        passed: 0,
        total: req.tests.length,
        engine: "browser",
        engineLabel,
      };
    }
    const pass = test.expected == null ? null : raw.exitCode === 0 && compareOutput(test.expected, raw.stdout, req.compare);
    results.push({
      index: test.index,
      name: test.name,
      hidden: test.hidden,
      pass,
      stdin: test.stdin,
      expected: test.expected,
      actual: raw.stdout,
      stderr: raw.stderr,
      exitCode: raw.exitCode,
      timedOut: false,
      durationMs: raw.durationMs ?? Math.round(performance.now() - started),
    });
  }

  return {
    ok: true,
    language: req.language,
    results,
    passed: results.filter((r) => r.pass === true).length,
    total: results.length,
    engine: "browser",
    engineLabel,
  };
}
