// Builds the frontend only when web/dist is missing or older than the sources.
import { existsSync, statSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dist = join(root, "web", "dist", "index.html");

function newestMtime(dir) {
  let newest = 0;
  let entries = [];
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) newest = Math.max(newest, newestMtime(p));
    else if (/\.(tsx?|css|html)$/.test(e.name)) newest = Math.max(newest, statSync(p).mtimeMs);
  }
  return newest;
}

const srcMtime = Math.max(newestMtime(join(root, "web", "src")), newestMtime(join(root, "web", "index.html")));
const distMtime = existsSync(dist) ? statSync(dist).mtimeMs : 0;

if (distMtime < srcMtime) {
  console.log("[learnbank] 构建前端 (web/dist) …");
  const r = spawnSync(process.execPath, [join(root, "node_modules", "vite", "bin", "vite.js"), "build"], {
    cwd: root,
    stdio: "inherit",
  });
  if (r.status !== 0) {
    console.error("[learnbank] 前端构建失败，请先运行 npm run build 查看错误。");
    process.exit(r.status ?? 1);
  }
}
