// Rebuilds the in-browser Go engine (Yaegi compiled to WebAssembly).
// The build output lives under web/public/go/ (git-ignored), so Go is needed once after cloning and whenever the engine source changes.
//
//   node scripts/build-go-engine.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const engineDir = join(root, "engines", "go");
const outDir = join(root, "web", "public", "go");

function findGo() {
  const candidates = [
    process.env.GO_BIN,
    "go",
    "C:\\Program Files\\Go\\bin\\go.exe",
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "Programs", "Go", "bin", "go.exe") : null,
    "/usr/local/go/bin/go",
    "/opt/homebrew/bin/go",
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      execFileSync(bin, ["version"], { stdio: "ignore" });
      return bin;
    } catch {
      /* try the next one */
    }
  }
  throw new Error("找不到 go 命令。请先安装 Go（https://go.dev/dl/），或设置环境变量 GO_BIN 指向 go.exe。");
}

const go = findGo();
const env = { ...process.env, GOOS: "js", GOARCH: "wasm" };
mkdirSync(outDir, { recursive: true });
const wasm = join(outDir, "yaegi.wasm");

console.log(`[go-engine] go build (${go})`);
execFileSync(go, ["build", "-C", engineDir, "-trimpath", "-ldflags=-s -w", "-o", wasm, "."], { env, stdio: "inherit" });

const goroot = execFileSync(go, ["env", "GOROOT"], { encoding: "utf8" }).trim();
const execJs = [join(goroot, "lib", "wasm", "wasm_exec.js"), join(goroot, "misc", "wasm", "wasm_exec.js")].find((p) =>
  existsSync(p),
);
if (!execJs) throw new Error(`在 GOROOT=${goroot} 下找不到 wasm_exec.js`);
copyFileSync(execJs, join(outDir, "wasm_exec.js"));

const mb = (file) => (statSync(join(outDir, file)).size / 1024 / 1024).toFixed(1) + " MB";
console.log(`[go-engine] 已生成 web/public/go/yaegi.wasm (${mb("yaegi.wasm")}) 和 wasm_exec.js`);
