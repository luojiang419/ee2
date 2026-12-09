import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
function run(binary, args) {
  const result = spawnSync(binary, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) process.exit(result.status || 1);
}
run("python", ["scripts/build-engine.py"]);
run(process.execPath, [
  path.join(root, "node_modules/@tauri-apps/cli/tauri.js"),
  "build",
]);
