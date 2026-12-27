import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const defaultDistRoot = process.env.EE2X_SEGRA_DIST_ROOT || "G:\\data\\app\\Segra-gamerecode\\dist";
const defaultSourceRoot = process.env.EE2X_SEGRA_SOURCE_ROOT || "G:\\data\\app\\Segra-gamerecode\\Segra";
const targetDir = path.join(projectRoot, "src-tauri", "resources", "segra");
const selfContainedRuntimeFiles = [
  "hostfxr.dll",
  "hostpolicy.dll",
  "coreclr.dll",
  "System.Private.CoreLib.dll"
];

function parseArgs() {
  const args = process.argv.slice(2);
  const parsed = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg.startsWith("--")) {
      parsed[arg.slice(2)] = args[index + 1] && !args[index + 1].startsWith("--")
        ? args[++index]
        : "true";
    }
  }
  return parsed;
}

function parseVersion(name) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(name);
  if (!match) {
    return null;
  }
  return match.slice(1).map((part) => Number(part));
}

function compareVersion(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] - right[index];
    }
  }
  return 0;
}

function findLatestDist(distRoot) {
  const entries = fs
    .readdirSync(distRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, version: parseVersion(entry.name) }))
    .filter((entry) => entry.version);

  if (entries.length === 0) {
    throw new Error(`未在 ${distRoot} 找到 Segra 语义版本发布目录。`);
  }

  entries.sort((a, b) => compareVersion(b.version, a.version));
  return path.join(distRoot, entries[0].name);
}

function assertPathInside(child, parent, label) {
  const childPath = path.resolve(child);
  const parentPath = path.resolve(parent);
  const relative = path.relative(parentPath, childPath);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`${label} 不在预期目录内: ${childPath}`);
  }
}

function readRuntimeConfig(sourceDir) {
  const runtimeConfigPath = path.join(sourceDir, "Segra.runtimeconfig.json");
  try {
    return JSON.parse(fs.readFileSync(runtimeConfigPath, "utf-8"));
  } catch (error) {
    throw new Error(`无法读取 Segra.runtimeconfig.json: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertSelfContainedRuntime(sourceDir, label) {
  const runtimeConfig = readRuntimeConfig(sourceDir);
  const runtimeOptions = runtimeConfig?.runtimeOptions;
  if (!runtimeOptions || typeof runtimeOptions !== "object") {
    throw new Error(`${label} 的 Segra.runtimeconfig.json 缺少 runtimeOptions。`);
  }

  if (Array.isArray(runtimeOptions.frameworks) && runtimeOptions.frameworks.length > 0) {
    throw new Error(
      `${label} 是框架依赖发布，不允许打入启动器：Segra.runtimeconfig.json 包含 frameworks，请改用 dotnet publish --self-contained -r win-x64。`
    );
  }

  if (!Array.isArray(runtimeOptions.includedFrameworks) || runtimeOptions.includedFrameworks.length === 0) {
    throw new Error(`${label} 不是有效的自包含发布：Segra.runtimeconfig.json 缺少 includedFrameworks。`);
  }

  const missingRuntimeFiles = selfContainedRuntimeFiles.filter(
    (relative) => !fs.existsSync(path.join(sourceDir, relative))
  );
  if (missingRuntimeFiles.length > 0) {
    throw new Error(`${label} 缺少自包含运行时关键文件: ${missingRuntimeFiles.join(", ")}`);
  }
}

function assertRuntimeSource(sourceDir) {
  const required = [
    "Segra.exe",
    "Segra.dll",
    "Segra.deps.json",
    "Segra.runtimeconfig.json",
    path.join("wwwroot", "index.html")
  ];
  const missing = required.filter((relative) => !fs.existsSync(path.join(sourceDir, relative)));
  if (missing.length > 0) {
    throw new Error(`Segra 运行时发布目录缺少必要文件: ${missing.join(", ")}`);
  }

  const forbidden = ["Segra.csproj", "Segra.sln", "Backend", "Frontend", ".git", "node_modules"];
  const foundForbidden = forbidden.filter((relative) => fs.existsSync(path.join(sourceDir, relative)));
  if (foundForbidden.length > 0) {
    throw new Error(`检测到源码目录特征，不能作为安装包运行时同步: ${foundForbidden.join(", ")}`);
  }

  assertSelfContainedRuntime(sourceDir, "Segra 运行时发布目录");
}

function copyComplianceFiles(sourceRoot, target) {
  const licenseCandidates = [
    path.join(sourceRoot, "LICENSE.GPL2"),
    path.join(sourceRoot, "LICENSE"),
    path.join(sourceRoot, "COPYING")
  ];
  const license = licenseCandidates.find((candidate) => fs.existsSync(candidate));
  if (!license) {
    throw new Error(`未找到 Segra GPL 许可证文件，已检查: ${licenseCandidates.join(", ")}`);
  }

  const sourceReference =
    process.env.EE2X_SEGRA_SOURCE_REFERENCE ||
    "Corresponding source must be provided as the customized Segra source repository or source package for this EE2X release.";

  fs.copyFileSync(license, path.join(target, "LICENSE.GPL2"));
  fs.writeFileSync(
    path.join(target, "EE2X_SEGRA_NOTICE.txt"),
    [
      "EE2X Segra Runtime Notice",
      "",
      "This directory contains the customized Segra runtime bundled as an internal component of EE2X远航版启动器.",
      "Segra is licensed under GPLv2. See LICENSE.GPL2 in this directory.",
      "",
      "This installation package intentionally includes the runtime only, not the full Segra source tree.",
      "Corresponding source for the customized Segra build must be provided separately when distributing this package.",
      "",
      sourceReference,
      `Bundled at: ${new Date().toISOString()}`
    ].join("\n"),
    "utf-8"
  );
}

function main() {
  const args = parseArgs();
  const configuredSource = args.source || process.env.EE2X_SEGRA_DIST;
  const distRoot = args["dist-root"] || defaultDistRoot;
  if (!configuredSource && !fs.existsSync(distRoot)) {
    // Release builds remain reproducible from the checked-in, validated runtime when the
    // optional external Segra build workspace is unavailable on this machine.
    assertRuntimeSource(targetDir);
    console.log(`外部 Segra 发布目录不存在，复用已验证运行时: ${targetDir}`);
    return;
  }
  const sourceDir = path.resolve(configuredSource || findLatestDist(distRoot));
  const sourceRoot = path.resolve(args["source-root"] || defaultSourceRoot);
  const resourcesRoot = path.join(projectRoot, "src-tauri", "resources");

  assertPathInside(targetDir, resourcesRoot, "Segra 资源目标目录");
  assertRuntimeSource(sourceDir);

  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });
  fs.cpSync(sourceDir, targetDir, { recursive: true });
  copyComplianceFiles(sourceRoot, targetDir);

  console.log(`已同步 Segra 运行时: ${sourceDir}`);
  console.log(`目标目录: ${targetDir}`);
}

main();
