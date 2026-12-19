// Go in the browser: the Yaegi interpreter compiled to WebAssembly (web/public/go).
// Standard library only, language up to roughly Go 1.22 — see engines/go/main.go.
import type { LangRequest, RawResult } from "../types";

interface GoEngine {
  version: string;
  run: (
    user: string,
    harness: string,
    stdin: string,
  ) => Promise<{ stdout: string; stderr: string; error: string; errorKind: string; exitCode: number }>;
}

let enginePromise: Promise<GoEngine> | null = null;

function assetBase(): string {
  return new URL("go/", self.location.origin + import.meta.env.BASE_URL).href;
}

async function loadEngine(onStatus: (message: string) => void): Promise<GoEngine> {
  const base = assetBase();
  onStatus("正在加载 Go 引擎（首次约 40MB，之后有缓存）…");
  const execResponse = await fetch(`${base}wasm_exec.js`);
  if (!execResponse.ok) throw new Error(`加载 wasm_exec.js 失败（HTTP ${execResponse.status}）`);
  // wasm_exec.js is a plain script that defines globalThis.Go; run it in the global scope.
  (0, eval)(await execResponse.text());
  const Go = (self as any).Go;
  if (!Go) throw new Error("wasm_exec.js 没有正确加载");
  const go = new Go();
  const wasmResponse = await fetch(`${base}yaegi.wasm`);
  if (!wasmResponse.ok) throw new Error(`加载 yaegi.wasm 失败（HTTP ${wasmResponse.status}）`);
  onStatus("正在初始化 Go 解释器…");
  const { instance } = await WebAssembly.instantiate(await wasmResponse.arrayBuffer(), go.importObject);
  void go.run(instance); // never resolves: the Go program stays alive to serve run() calls
  const engine = (self as any).__learnbankGo as GoEngine | undefined;
  if (!engine) throw new Error("Go 引擎没有正确初始化");
  return engine;
}

export async function runGo(req: LangRequest, onStatus: (message: string) => void): Promise<RawResult> {
  if (!enginePromise) {
    enginePromise = loadEngine(onStatus).catch((error) => {
      enginePromise = null;
      throw error;
    });
  }
  const engine = await enginePromise;
  const out = await engine.run(req.code ?? "", req.harness ?? "", req.stdin ?? "");
  if (out.errorKind === "compile") {
    return { stdout: out.stdout, stderr: out.stderr, exitCode: 1, errorKind: "compile", error: out.error };
  }
  const stderr = [out.stderr, out.error].filter(Boolean).join("\n");
  return {
    stdout: out.stdout,
    stderr,
    exitCode: out.exitCode,
    errorKind: out.errorKind === "runtime" ? "runtime" : undefined,
    error: out.error || undefined,
  };
}
