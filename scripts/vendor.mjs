// Copies the browser runtimes into web/public so the app works offline and without CDN access:
//   web/public/pyodide/  Python (Pyodide, from node_modules)
//   web/public/go/       Go (Yaegi interpreter compiled to WebAssembly, built by scripts/build-go-engine.mjs)
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pyodideSrc = join(root, "node_modules", "pyodide");
const pyodideOut = join(root, "web", "public", "pyodide");
const PYODIDE_FILES = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];

let copied = 0;
for (const name of PYODIDE_FILES) {
  const src = join(pyodideSrc, name);
  if (!existsSync(src)) continue;
  const dst = join(pyodideOut, name);
  if (existsSync(dst) && statSync(dst).size === statSync(src).size) continue;
  mkdirSync(pyodideOut, { recursive: true });
  copyFileSync(src, dst);
  copied += 1;
}
if (copied) console.log(`[vendor] 已同步 ${copied} 个 Pyodide 文件到 web/public/pyodide`);
if (!existsSync(join(pyodideSrc, "pyodide.mjs"))) {
  console.warn("[vendor] 没有找到 node_modules/pyodide：Python 浏览器引擎不可用（运行 npm install 安装）。");
}
const goWasm = join(root, "web", "public", "go", "yaegi.wasm");
if (!existsSync(goWasm)) {
  console.warn("[vendor] 没有找到 web/public/go/yaegi.wasm：Go 浏览器引擎不可用（运行 node scripts/build-go-engine.mjs 生成）。");
}
