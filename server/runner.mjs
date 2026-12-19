// Local code execution: runs learner code with the real toolchain installed on this machine.
// (The browser engines in web/ run code in WebAssembly; this is the fallback for real compilers and frameworks.)
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, sep } from "node:path";
import { readFileSync } from "node:fs";
import { compareOutput } from "../shared/grade.mjs";

const MAX_OUTPUT_CHARS = 256 * 1024;
const BUILD_TIMEOUT_MS = 60_000;
const DEFAULT_TIME_LIMIT_MS = 3000;
const MAX_TIME_LIMIT_MS = 20_000;

export function loadRuntimes(root) {
  return JSON.parse(readFileSync(join(root, "config", "runtimes.json"), "utf8"));
}

function killTree(child) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on("error", () => {});
  } else {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {
      try {
        child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }
  }
}

/** Run one process to completion (or timeout), capturing stdout/stderr. Never rejects. */
export function runProcess(argv, { cwd, stdin = "", timeoutMs = 3000 } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    try {
      child = spawn(argv[0], argv.slice(1), {
        cwd,
        windowsHide: true,
        detached: process.platform !== "win32",
        env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1", NO_COLOR: "1" },
      });
    } catch (e) {
      resolve({ code: null, stdout: "", stderr: String(e.message), timedOut: false, overflow: false, durationMs: 0 });
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let overflow = false;
    let settled = false;
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, overflow, durationMs: Date.now() - started });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      stdout += d;
      if (stdout.length > MAX_OUTPUT_CHARS) {
        overflow = true;
        killTree(child);
      }
    });
    child.stderr.on("data", (d) => {
      stderr += d;
      if (stderr.length > MAX_OUTPUT_CHARS) {
        overflow = true;
        killTree(child);
      }
    });
    child.on("error", (err) => {
      stderr += `\n${err.message}`;
      finish(null);
    });
    child.on("close", (code) => finish(code));
    child.stdin.on("error", () => {});
    child.stdin.end(stdin);
  });
}

function expandEnv(text) {
  return text.replace(/\$\{(\w+)\}/g, (_, name) => process.env[name] ?? "");
}

/** A runtime's detect commands, plus the same commands resolved against well-known install locations. */
function candidateCommands(def) {
  const commands = [];
  for (const cmd of def.detect ?? []) {
    commands.push(cmd);
    for (const dir of def.fallbackPaths ?? []) {
      commands.push([join(expandEnv(dir), cmd[0]), ...cmd.slice(1)]);
    }
  }
  return commands;
}

function expandArg(arg, vars) {
  if (arg === "{bin}") return vars.bin;
  return arg.replace(/\{dir\}/g, vars.dir).replace(/\{out\}/g, vars.out);
}

export class Runner {
  constructor(runtimes) {
    this.runtimes = runtimes;
    this.cache = new Map();
  }

  /** Is the toolchain for this language installed? Cached for a minute. */
  async detect(id) {
    const def = this.runtimes[id];
    if (!def) return { id, label: id, available: false, version: null, bin: null };
    const hit = this.cache.get(id);
    if (hit && Date.now() - hit.at < 60_000) return hit.value;
    let value = { id, label: def.label ?? id, available: false, version: null, bin: null };
    for (const cmd of candidateCommands(def)) {
      const r = await runProcess(cmd, { timeoutMs: 15_000 });
      if (r.code === 0) {
        const text = `${r.stdout}\n${r.stderr}`.trim();
        value = {
          id,
          label: def.label ?? id,
          available: true,
          version: text.split(/\r?\n/)[0] ?? "",
          bin: cmd.length > 1 ? cmd.slice(0, -1) : cmd,
        };
        break;
      }
    }
    this.cache.set(id, { at: Date.now(), value });
    return value;
  }

  async detectAll() {
    const ids = Object.keys(this.runtimes);
    const found = await Promise.all(ids.map((id) => this.detect(id)));
    return found.map(({ bin, ...rest }) => rest);
  }

  /**
   * Run `code` (plus the hidden `harness`, if any) against each test.
   * A test is { name, stdin, expected, hidden }; expected === null means "just show me the output".
   */
  async run({ language, code, harness, tests, timeLimitMs, compare }) {
    const empty = { ok: false, language, results: [], passed: 0, total: tests?.length ?? 0 };
    const def = this.runtimes[language];
    if (!def) {
      return { ...empty, error: `未配置语言 "${language}" 的运行时（见 config/runtimes.json）` };
    }
    const det = await this.detect(language);
    if (!det.available) {
      return { ...empty, error: `本机未安装 ${det.label}（${(def.detect ?? [])[0]?.join(" ") ?? language} 不可用）` };
    }
    const binPath = det.bin[0] ?? "";
    if (binPath.includes(sep)) {
      // Found outside PATH (e.g. C:\Program Files\Go\bin\go.exe): make it available to child processes
      // (go build, go mod tidy, git, cgo, …) as well.
      const binDir = dirname(binPath);
      const current = (process.env.PATH ?? "").split(delimiter);
      if (!current.includes(binDir)) process.env.PATH = `${binDir}${delimiter}${process.env.PATH ?? ""}`;
    }

    const dir = await mkdtemp(join(tmpdir(), "learnbank-"));
    const out = join(dir, process.platform === "win32" ? "solution.exe" : "solution");
    const vars = { dir, out, bin: det.bin };
    const expand = (argv) => argv.map((a) => expandArg(a, vars)).flat();
    try {
      const mainFile = def.mainFile ?? "main";
      await writeFile(join(dir, harness ? (def.userFile ?? "solution") : mainFile), code ?? "", "utf8");
      if (harness) await writeFile(join(dir, mainFile), harness, "utf8");
      for (const [name, content] of Object.entries(def.extraFiles ?? {})) {
        await writeFile(join(dir, name), content, "utf8");
      }

      let build = null;
      for (const cmd of def.prepare ?? []) {
        const r = await runProcess(expand(cmd), { cwd: dir, timeoutMs: BUILD_TIMEOUT_MS });
        if (r.code !== 0 && !build) {
          build = { ok: false, stderr: r.stderr || r.stdout, durationMs: r.durationMs };
        }
      }
      if (def.build) {
        const r = await runProcess(expand(def.build), { cwd: dir, timeoutMs: BUILD_TIMEOUT_MS });
        build = { ok: r.code === 0, stderr: r.stderr || r.stdout, durationMs: r.durationMs };
      }
      if (build && !build.ok) {
        return { ...empty, ok: false, error: "编译失败", build, total: tests.length };
      }

      const argv = expand(def.run);
      const limit = Math.min(Math.max(timeLimitMs ?? DEFAULT_TIME_LIMIT_MS, 100), MAX_TIME_LIMIT_MS);
      const results = [];
      for (const t of tests) {
        const r = await runProcess(argv, { cwd: dir, stdin: t.stdin ?? "", timeoutMs: limit });
        const clean = !r.timedOut && !r.overflow && r.code === 0;
        const pass = t.expected == null ? null : clean && compareOutput(t.expected, r.stdout, compare);
        results.push({
          index: results.length,
          name: t.name,
          hidden: Boolean(t.hidden),
          pass,
          stdin: t.stdin ?? "",
          expected: t.expected,
          actual: r.stdout,
          stderr: r.stderr,
          exitCode: r.code,
          timedOut: r.timedOut,
          outputLimit: r.overflow,
          durationMs: r.durationMs,
        });
      }
      return {
        ok: true,
        language,
        build,
        results,
        passed: results.filter((r) => r.pass === true).length,
        total: results.length,
      };
    } finally {
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
    }
  }
}
