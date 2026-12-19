// Worker entry for the browser engines. One worker per language keeps a loaded engine
// (Pyodide, Yaegi) alive between runs; the main thread terminates it on timeout.
import { runJs } from "./lang/javascript";
import { runPython } from "./lang/python";
import { runGo } from "./lang/go";
import type { RawResult, WorkerRequest } from "./types";

const ctx: any = self;

ctx.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg || msg.kind !== "run") return;
  const started = performance.now();
  const status = (message: string) => ctx.postMessage({ id: msg.id, kind: "status", message });
  try {
    let result: RawResult;
    switch (msg.language) {
      case "javascript":
      case "typescript":
        result = runJs(msg, msg.language);
        break;
      case "python":
        result = await runPython(msg, status);
        break;
      case "go":
        result = await runGo(msg, status);
        break;
      default:
        throw new Error(`浏览器引擎暂不支持 ${msg.language}`);
    }
    ctx.postMessage({ id: msg.id, kind: "result", ...result, durationMs: Math.round(performance.now() - started) });
  } catch (error) {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    ctx.postMessage({
      id: msg.id,
      kind: "result",
      stdout: "",
      stderr: text,
      exitCode: 1,
      errorKind: "engine",
      error: text,
      durationMs: Math.round(performance.now() - started),
    });
  }
};
