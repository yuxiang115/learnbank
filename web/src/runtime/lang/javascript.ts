// JavaScript / TypeScript in a Web Worker, with a small Node-like environment
// (console, require('fs'|'path'|'util'), process, module.exports) and a virtual stdin.
import { transform } from "sucrase";
import type { LangRequest, RawResult } from "../types";

const MAX_OUTPUT = 1024 * 1024;

class ExitSignal extends Error {
  constructor(readonly code: number) {
    super(`process.exit(${code})`);
  }
}

function quote(text: string): string {
  return `'${text.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}'`;
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Format a value the way Node's console.log / util.inspect does. */
export function inspect(value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): string {
  switch (typeof value) {
    case "string":
      return depth === 0 ? value : quote(value);
    case "number":
      return Object.is(value, -0) ? "-0" : String(value);
    case "bigint":
      return `${value}n`;
    case "boolean":
    case "undefined":
      return String(value);
    case "symbol":
      return value.toString();
    case "function":
      return `[Function: ${(value as Function).name || "anonymous"}]`;
    default:
      break;
  }
  if (value === null) return "null";
  const obj = value as object;
  if (obj instanceof Error) return obj.stack ?? `${obj.name}: ${obj.message}`;
  if (obj instanceof Date) return obj.toISOString();
  if (obj instanceof RegExp) return String(obj);
  if (seen.has(obj)) return "[Circular *1]";
  if (depth > 2) return Array.isArray(obj) ? "[Array]" : "[Object]";
  seen.add(obj);
  try {
    const inner = (v: unknown) => inspect(v, depth + 1, seen);
    if (Array.isArray(obj)) {
      return obj.length ? `[ ${obj.map(inner).join(", ")} ]` : "[]";
    }
    if (obj instanceof Map) {
      const items = [...obj.entries()].map(([k, v]) => `${inner(k)} => ${inner(v)}`);
      return items.length ? `Map(${obj.size}) { ${items.join(", ")} }` : `Map(0) {}`;
    }
    if (obj instanceof Set) {
      const items = [...obj.values()].map(inner);
      return items.length ? `Set(${obj.size}) { ${items.join(", ")} }` : "Set(0) {}";
    }
    const entries = Object.entries(obj as Record<string, unknown>);
    const prefix = isPlainObject(obj) ? "" : `${(obj as any).constructor?.name ?? "Object"} `;
    if (!entries.length) return `${prefix}{}`;
    const body = entries
      .map(([key, v]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : quote(key)}: ${inner(v)}`)
      .join(", ");
    return `${prefix}{ ${body} }`;
  } finally {
    seen.delete(obj);
  }
}

export function runJs(req: LangRequest, language: string): RawResult {
  let stdout = "";
  let stderr = "";
  const write = (target: "out" | "err", text: unknown) => {
    const s = String(text);
    const current = target === "out" ? stdout : stderr;
    if (current.length + s.length > MAX_OUTPUT) throw new Error("输出超过 1MB 上限");
    if (target === "out") stdout += s;
    else stderr += s;
  };

  let position = 0;
  const stdin = req.stdin ?? "";
  const readAll = () => {
    const rest = stdin.slice(position);
    position = stdin.length;
    return rest;
  };
  const readLine = () => {
    if (position >= stdin.length) return null;
    const nl = stdin.indexOf("\n", position);
    const line = nl === -1 ? stdin.slice(position) : stdin.slice(position, nl);
    position = nl === -1 ? stdin.length : nl + 1;
    return line;
  };

  const consoleShim = {
    log: (...args: unknown[]) => write("out", `${args.map((a) => inspect(a)).join(" ")}\n`),
    info: (...args: unknown[]) => write("out", `${args.map((a) => inspect(a)).join(" ")}\n`),
    debug: (...args: unknown[]) => write("out", `${args.map((a) => inspect(a)).join(" ")}\n`),
    warn: (...args: unknown[]) => write("err", `${args.map((a) => inspect(a)).join(" ")}\n`),
    error: (...args: unknown[]) => write("err", `${args.map((a) => inspect(a)).join(" ")}\n`),
    table: (data: unknown) => write("out", `${inspect(data)}\n`),
    assert: (condition: unknown, ...args: unknown[]) => {
      if (!condition) write("err", `Assertion failed${args.length ? `: ${args.map((a) => inspect(a)).join(" ")}` : ""}\n`);
    },
    time: () => {},
    timeEnd: () => {},
  };

  const fsShim = {
    readFileSync: (path: unknown, options?: unknown) => {
      if (path === 0 || path === "/dev/stdin") {
        const data = readAll();
        return options && typeof options === "object" && (options as { encoding?: unknown }).encoding === null
          ? new TextEncoder().encode(data)
          : data;
      }
      throw new Error(`ENOENT: no such file or directory, open '${String(path)}'`);
    },
    writeSync: (fd: number, data: string) => {
      write(fd === 2 ? "err" : "out", data);
      return data.length;
    },
    existsSync: () => false,
  };

  const pathShim = {
    sep: "/",
    join: (...parts: string[]) => parts.join("/").replace(/\/+/g, "/"),
    resolve: (...parts: string[]) => `/${parts.join("/").replace(/\/+/g, "/").replace(/^\//, "")}`,
    basename: (p: string) => String(p).split(/[\\/]/).pop() ?? "",
    dirname: (p: string) => {
      const parts = String(p).split(/[\\/]/);
      parts.pop();
      return parts.join("/") || "/";
    },
    extname: (p: string) => {
      const base = String(p).split(/[\\/]/).pop() ?? "";
      const dot = base.lastIndexOf(".");
      return dot > 0 ? base.slice(dot) : "";
    },
  };

  const processShim = {
    argv: ["node", "main.js"],
    env: {} as Record<string, string>,
    platform: "browser",
    version: "v22 (LearnBank 浏览器引擎)",
    cwd: () => "/",
    exit: (code = 0) => {
      throw new ExitSignal(Number(code) || 0);
    },
    stdout: { write: (s: unknown) => (write("out", s), true) },
    stderr: { write: (s: unknown) => (write("err", s), true) },
  };

  const readlineShim = {
    createInterface: () => ({
      question: (query: string, callback: (answer: string) => void) => {
        write("out", query);
        callback(readLine() ?? "");
      },
      close: () => {},
      on: () => {},
      prompt: () => {},
      setPrompt: () => {},
    }),
  };

  let solutionExports: any = {};
  const requireShim = (name: string) => {
    const moduleName = String(name).replace(/^node:/, "");
    if (moduleName === "./solution.js" || moduleName === "./solution" || moduleName === "solution") return solutionExports;
    if (moduleName === "fs") return fsShim;
    if (moduleName === "path") return pathShim;
    if (moduleName === "util") {
      return { inspect, format: (...args: unknown[]) => args.map((a) => (typeof a === "string" ? a : inspect(a))).join(" ") };
    }
    throw new Error(`Cannot find module '${name}'：浏览器引擎只提供 fs、path、util`);
  };

  const evaluate = (source: string, filename: string, moduleObj: { exports: any }) => {
    const fn = new Function(
      "console",
      "require",
      "module",
      "exports",
      "process",
      "__filename",
      "__dirname",
      "readline",
      source,
    );
    fn(consoleShim, requireShim, moduleObj, moduleObj.exports, processShim, filename, "/", readlineShim);
  };

  const compile = (source: string) =>
    language === "typescript"
      ? transform(source, { transforms: ["typescript", "imports"], disableESTransforms: true }).code
      : source;

  const formatError = (error: unknown) =>
    error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : inspect(error);

  try {
    const userSource = compile(req.code ?? "");
    if (req.harness) {
      const userModule = { exports: solutionExports };
      evaluate(userSource, "solution.js", userModule);
      solutionExports = userModule.exports;
      evaluate(compile(req.harness), "main.js", { exports: {} });
    } else {
      evaluate(userSource, "main.js", { exports: {} });
    }
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    if (error instanceof ExitSignal) return { stdout, stderr, exitCode: error.code };
    const text = formatError(error);
    const kind = error instanceof SyntaxError ? "compile" : "runtime";
    const sep = stderr && !stderr.endsWith("\n") ? "\n" : "";
    return { stdout, stderr: `${stderr}${sep}${text}`, exitCode: 1, errorKind: kind, error: text };
  }
}
