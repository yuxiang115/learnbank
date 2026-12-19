// Dev mode: API server (PORT, default 4321) + Vite dev server with HMR.
import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiPort = process.env.PORT || "4321";

const children = [];
function run(name, args, env) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  child.on("exit", (code) => {
    if (code !== 0 && code !== null) {
      console.error(`[dev] ${name} exited with code ${code}`);
    }
  });
  children.push(child);
  return child;
}

run("api", [join(root, "server", "index.mjs")], { PORT: apiPort });
run("vite", [join(root, "node_modules", "vite", "bin", "vite.js")], { PORT: apiPort });

function shutdown() {
  for (const c of children) {
    try { c.kill(); } catch {}
  }
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
