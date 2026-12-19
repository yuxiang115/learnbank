// Python in the browser via Pyodide (CPython compiled to WebAssembly), vendored under web/public/pyodide.
import type { LangRequest, RawResult } from "../types";

interface Pyodide {
  runPythonAsync: (code: string) => Promise<unknown>;
  globals: { set: (name: string, value: unknown) => void };
}

let pyodidePromise: Promise<Pyodide> | null = null;

function assetBase(): string {
  return new URL("pyodide/", self.location.origin + import.meta.env.BASE_URL).href;
}

async function loadPyodide(onStatus: (message: string) => void): Promise<Pyodide> {
  onStatus("正在加载 Python 引擎（首次约 14MB，之后有缓存）…");
  const base = assetBase();
  const module = (await import(/* @vite-ignore */ `${base}pyodide.mjs`)) as {
    loadPyodide: (options: { indexURL: string }) => Promise<Pyodide>;
  };
  onStatus("正在初始化 Python 解释器…");
  return module.loadPyodide({ indexURL: base });
}

// Runs learner code with a hidden harness (which may "from solution import *"), capturing stdin/stdout/stderr.
const PY_RUNNER = `
import sys, io, json, types, traceback

class _Limited(io.StringIO):
    def write(self, s):
        if self.tell() + len(s) > 1048576:
            raise RuntimeError("输出超过 1MB 上限")
        return super().write(s)

def __lb_run():
    user, harness, stdin_text = __lb_user, __lb_harness, __lb_stdin
    out, err = _Limited(), _Limited()
    old = (sys.stdin, sys.stdout, sys.stderr)
    sys.stdin, sys.stdout, sys.stderr = io.StringIO(stdin_text), out, err
    code = 0
    try:
        if harness:
            mod = types.ModuleType("solution")
            mod.__file__ = "solution.py"
            sys.modules["solution"] = mod
            exec(compile(user, "solution.py", "exec"), mod.__dict__)
            exec(compile(harness, "main.py", "exec"), {"__name__": "__main__", "__file__": "main.py"})
        else:
            exec(compile(user, "main.py", "exec"), {"__name__": "__main__", "__file__": "main.py"})
    except SystemExit as e:
        c = e.code
        code = 0 if c is None else (c if isinstance(c, int) else 1)
    except BaseException:
        traceback.print_exc()
        code = 1
    finally:
        sys.stdin, sys.stdout, sys.stderr = old
        sys.modules.pop("solution", None)
    return json.dumps({"stdout": out.getvalue(), "stderr": err.getvalue(), "exitCode": code})

__lb_run()
`;

export async function runPython(req: LangRequest, onStatus: (message: string) => void): Promise<RawResult> {
  if (!pyodidePromise) {
    pyodidePromise = loadPyodide(onStatus).catch((error) => {
      pyodidePromise = null;
      throw error;
    });
  }
  const pyodide = await pyodidePromise;
  pyodide.globals.set("__lb_user", req.code ?? "");
  pyodide.globals.set("__lb_harness", req.harness ?? "");
  pyodide.globals.set("__lb_stdin", req.stdin ?? "");
  const raw = (await pyodide.runPythonAsync(PY_RUNNER)) as string;
  const out = JSON.parse(raw) as { stdout: string; stderr: string; exitCode: number };
  let errorKind: RawResult["errorKind"];
  if (out.exitCode !== 0) {
    errorKind = /^(SyntaxError|IndentationError|TabError):/m.test(out.stderr) ? "compile" : "runtime";
  }
  return { ...out, errorKind };
}
