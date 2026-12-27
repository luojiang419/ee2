import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const projectRoot = path.resolve(import.meta.dirname, "..");
const tauriCli = path.join(projectRoot, "node_modules", "@tauri-apps", "cli", "tauri.js");

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    shell: Boolean(options.shell),
    stdio: "inherit"
  });
  if (result.error) {
    console.error(result.error);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function readPackageVersion() {
  const packageJson = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf-8"));
  return String(packageJson.version).trim();
}

function readProductName() {
  const tauriConfig = JSON.parse(
    fs.readFileSync(path.join(projectRoot, "src-tauri", "tauri.conf.json"), "utf-8")
  );
  return String(tauriConfig.productName).trim();
}

function copySingleInstallerArtifacts(version) {
  const releaseDir = path.join(projectRoot, "src-tauri", "target", "release");
  const bundleDir = path.join(releaseDir, "bundle", "nsis");
  const setupExe = path.join(bundleDir, `${readProductName()}_${version}_x64-setup.exe`);
  const launcherExe = path.join(releaseDir, "ee2x_mod_launcher.exe");
  const segraExe = path.join(releaseDir, "resources", "segra", "Segra.exe");
  const outputDir = path.join(projectRoot, "dist", `${version}-segra-recording`);

  for (const file of [setupExe, launcherExe, segraExe]) {
    if (!fs.existsSync(file)) {
      throw new Error(`单安装包构建产物缺失: ${file}`);
    }
  }

  fs.mkdirSync(outputDir, { recursive: true });
  fs.copyFileSync(setupExe, path.join(outputDir, path.basename(setupExe)));
  fs.copyFileSync(launcherExe, path.join(outputDir, path.basename(launcherExe)));

  console.log(`单安装包产物已同步到: ${outputDir}`);
}

const singleInstallerConfig = path.join(os.tmpdir(), `ee2x-single-installer-${process.pid}.json`);
fs.writeFileSync(
  singleInstallerConfig,
  JSON.stringify({ bundle: { createUpdaterArtifacts: false } }, null, 2),
  "utf-8"
);

try {
  run(process.execPath, [path.join(projectRoot, "scripts", "sync-segra-runtime.mjs")]);
  run(process.execPath, [path.join(projectRoot, "scripts", "validate-segra-runtime.mjs")]);
  run(
    process.execPath,
    [tauriCli, "build", "--config", singleInstallerConfig]
  );
} finally {
  fs.rmSync(singleInstallerConfig, { force: true });
}

copySingleInstallerArtifacts(readPackageVersion());
