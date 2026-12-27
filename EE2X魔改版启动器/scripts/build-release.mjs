import fs from "node:fs";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const projectRoot = path.resolve(import.meta.dirname, "..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const outputDir = path.join(projectRoot, "output");

function run(command, args, extraEnv = {}, { allowFailure = false } = {}) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    shell: process.platform === "win32" && /\.(cmd|bat)$/i.test(command),
    stdio: "inherit",
    env: {
      ...process.env,
      ...extraEnv
    }
  });
  if (result.error) {
    console.error(result.error);
  }
  if (!allowFailure && result.status !== 0) {
    throw new Error(`命令执行失败: ${command}, exit=${result.status ?? 1}`);
  }
  return result;
}

function resolveSigningKeyContent() {
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) {
    return null;
  }

  const candidates = [
    process.env.TAURI_SIGNING_PRIVATE_KEY_PATH,
    process.env.EE2X_TAURI_UPDATER_KEY_PATH,
    process.env.USERPROFILE
      ? path.join(process.env.USERPROFILE, ".tauri", "ee2x-updater.key")
      : null,
    process.env.HOME ? path.join(process.env.HOME, ".tauri", "ee2x-updater.key") : null
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      const raw = fs.readFileSync(candidate, "utf-8").trim();
      let keyContent = raw;
      if (!raw.startsWith("untrusted comment:")) {
        try {
          const decoded = Buffer.from(raw, "base64").toString("utf-8").trim();
          if (decoded.startsWith("untrusted comment:")) {
            keyContent = decoded;
          }
        } catch {
          // keep original content; Tauri will report if the key is invalid
        }
      }
      return {
        keyPath: candidate,
        keyContent: `${keyContent}\n`
      };
    }
  }
  throw new Error(
    "未找到 Tauri updater 私钥。请设置 TAURI_SIGNING_PRIVATE_KEY，或将私钥放到 ~/.tauri/ee2x-updater.key。"
  );
}

const signingKey = resolveSigningKeyContent();

if (signingKey) {
  console.log(`使用本地 updater 私钥: ${signingKey.keyPath}`);
}

function readPackageVersion() {
  const packageJsonPath = path.join(projectRoot, "package.json");
  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf-8"));
  return String(packageJson.version).trim();
}

function readProductName() {
  const tauriConfigPath = path.join(projectRoot, "src-tauri", "tauri.conf.json");
  const tauriConfig = JSON.parse(fs.readFileSync(tauriConfigPath, "utf-8"));
  return String(tauriConfig.productName).trim();
}

function resolvePythonExe() {
  const candidates = [
    process.env.EE2X_PYTHON_EXE,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Programs", "Python", "Python312", "python.exe")
      : null,
    "python.exe"
  ].filter(Boolean);

  for (const candidate of candidates) {
    const result = spawnSync(candidate, ["-c", "print('ok')"], {
      cwd: projectRoot,
      shell: false,
      encoding: "utf-8"
    });
    if (result.status === 0) {
      return candidate;
    }
  }

  throw new Error("未找到可用的 Python 解释器，无法为 updater 包生成 .sig。");
}

function ensurePythonModule(pythonExe, moduleName, packageName = moduleName) {
  const result = spawnSync(pythonExe, ["-c", `import ${moduleName}`], {
    cwd: projectRoot,
    shell: false,
    stdio: "ignore"
  });
  if (result.status === 0) {
    return;
  }
  console.log(`正在为 ${pythonExe} 安装 ${packageName} ...`);
  run(pythonExe, ["-m", "pip", "install", packageName]);
}

function artifactPaths(version) {
  const bundleDir = path.join(projectRoot, "src-tauri", "target", "release", "bundle", "nsis");
  const productName = readProductName();
  return {
    bundleDir,
    setupExe: path.join(bundleDir, `${productName}_${version}_x64-setup.exe`),
    updaterZip: path.join(bundleDir, `${productName}_${version}_x64-setup.nsis.zip`),
    updaterSig: path.join(bundleDir, `${productName}_${version}_x64-setup.nsis.zip.sig`)
  };
}

function signUpdaterArtifact(version) {
  const pythonExe = resolvePythonExe();
  ensurePythonModule(pythonExe, "minisign", "py-minisign");
  const { updaterZip, updaterSig } = artifactPaths(version);
  if (!fs.existsSync(updaterZip)) {
    throw new Error(`未找到 updater 包: ${updaterZip}`);
  }

  const keyPath = path.join(os.tmpdir(), `ee2x-updater-key-${process.pid}.txt`);
  const scriptPath = path.join(os.tmpdir(), `ee2x-updater-sign-${process.pid}.py`);
  fs.writeFileSync(keyPath, signingKey.keyContent, "utf-8");
  fs.writeFileSync(
    scriptPath,
    [
      "from pathlib import Path",
      "import sys",
      "import minisign",
      "import zipfile",
      "import os",
      "",
      "key_path = Path(sys.argv[1])",
      "zip_path = Path(sys.argv[2])",
      "sig_path = Path(sys.argv[3])",
      "with zipfile.ZipFile(zip_path) as source:",
      "    entries = [(item.filename, source.read(item)) for item in source.infolist()]",
      "temporary = zip_path.with_suffix('.stored.tmp')",
      "with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_STORED) as target:",
      "    for name, data in entries: target.writestr(name, data)",
      "os.replace(temporary, zip_path)",
      "sk = minisign.SecretKey.from_file(key_path)",
      "sk.decrypt('')",
      "sig = sk.sign_file(zip_path, prehash=False, trusted_comment=\"EE2X launcher updater\")",
      "sig_path.write_bytes(bytes(sig))"
    ].join("\n"),
    "utf-8"
  );

  try {
    run(
      pythonExe,
      [scriptPath, keyPath, updaterZip, updaterSig],
      {},
      { allowFailure: false }
    );
  } finally {
    fs.rmSync(keyPath, { force: true });
    fs.rmSync(scriptPath, { force: true });
  }
}

function syncReleaseArtifacts(version) {
  const { setupExe, updaterZip, updaterSig } = artifactPaths(version);
  const launcherExe = path.join(projectRoot, "src-tauri", "target", "release", "ee2x_mod_launcher.exe");
  const distDir = path.join(projectRoot, "dist", `${version}-lightweight`);
  fs.mkdirSync(outputDir, { recursive: true });
  fs.mkdirSync(distDir, { recursive: true });

  const artifacts = [
    [setupExe, path.join(outputDir, path.basename(setupExe))],
    [updaterZip, path.join(outputDir, path.basename(updaterZip))],
    [updaterSig, path.join(outputDir, path.basename(updaterSig))]
  ];

  for (const [source, target] of artifacts) {
    if (!fs.existsSync(source)) {
      throw new Error(`构建产物缺失: ${source}`);
    }
    fs.copyFileSync(source, target);
    console.log(`已同步到 output: ${target}`);
  }

  if (!fs.existsSync(launcherExe)) {
    throw new Error(`启动器 release exe 缺失: ${launcherExe}`);
  }
  fs.copyFileSync(setupExe, path.join(distDir, path.basename(setupExe)));
  fs.copyFileSync(launcherExe, path.join(distDir, path.basename(launcherExe)));
  console.log(`单安装包产物已同步到 dist: ${distDir}`);
}

// 先校验完整离线包，依赖缺失时不递增版本。
run(resolvePythonExe(), ["-X", "utf8", "scripts/prepare-offline-plugins.py"]);
// 与日常构建共用接收引擎校验，防止正式安装包沿用过期产物。
if (!process.env.EE2X_REPACKAGE_ONLY) {
  run(resolvePythonExe(), ["-X", "utf8", "scripts/build-game-update-engine.py"]);
}
if (!process.env.EE2X_SKIP_VERSION_BUMP) {
  run(npmCommand, ["run", "bump:version"]);
}
if (process.argv.includes("--multi")) {
  const version = readPackageVersion();
  const library = path.join(projectRoot, "staging/multi/library/manifest.json");
  if (!process.argv.includes("--reuse-library")) {
    run(resolvePythonExe(), ["-X", "utf8", "scripts/build-editions.py"]);
  }
  if (!fs.existsSync(library)) throw new Error("缺少双版本清单");
  const editions = JSON.parse(fs.readFileSync(library, "utf8"));
  const checked = new Map();
  for (const id of ["yuanhang", "mod"]) {
    const models = Object.keys(editions[id]).filter(key => key.toLowerCase().endsWith(".nifcache"));
    if (models.length < 2727 || !models.includes("zips/graphics/bld_fix_farm_wheat_EE2X.nifcache")) {
      throw new Error(`${id} 模型不完整，请重新生成双版本素材`);
    }
    for (const key of models) {
      const layer = editions.mod[key] === editions.yuanhang[key] ? "common" : id;
      const file = path.join(path.dirname(library), layer, key);
      if (!checked.has(file)) {
        checked.set(file, createHash("sha256").update(fs.readFileSync(file)).digest("hex"));
      }
      if (checked.get(file) !== editions[id][key]) throw new Error(`模型校验失败：${file}`);
    }
  }
  const lock = path.join(projectRoot, "src-tauri/Cargo.lock");
  const original = fs.readFileSync(lock, "utf8");
  fs.writeFileSync(lock, original.replace(/(name = "ee2x_mod_launcher"\r?\nversion = ")[^"]+/, `$1${version}`));
  run(process.execPath, ["scripts/build-local.mjs"], {
    EE2X_LOCAL_OUTPUT: path.join(projectRoot, "staging/multi/launcher")
  });
  run("ISCC.exe", ["/Q", "/DMultiLauncher=1", "/DVersion=" + version, "installer/ee2x-multi.iss"]);
  process.exit(0);
}
const buildStartedAt = Date.now();
const buildResult = process.env.EE2X_REPACKAGE_ONLY
  ? { status: 0 }
  : run(
      npmCommand,
      ["exec", "tauri", "build"],
      {},
      { allowFailure: true }
    );

const version = readPackageVersion();
if (buildResult.status !== 0) {
  const { setupExe, updaterZip } = artifactPaths(version);
  const launcherExe = path.join(projectRoot, "src-tauri/target/release/ee2x_mod_launcher.exe");
  for (const file of [setupExe, updaterZip, launcherExe]) {
    if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < buildStartedAt - 2000) {
      throw new Error(`构建未生成本轮完整产物，拒绝对旧文件补签：${file}`);
    }
  }
}
signUpdaterArtifact(version);
syncReleaseArtifacts(version);

if (buildResult.status !== 0) {
  console.log("Tauri 内置 updater 签名未完成，已改用本地 Python minisign 补签。");
}
