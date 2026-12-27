import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dirname, "..");
const defaultSegraDir = path.join(projectRoot, "src-tauri", "resources", "segra");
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

function resolveValidationTarget() {
  const args = parseArgs();
  const dir = path.resolve(args.dir || process.env.EE2X_SEGRA_VALIDATE_DIR || defaultSegraDir);
  const requireComplianceFiles =
    args["require-compliance"] === "true" ||
    (!args.dir && !process.env.EE2X_SEGRA_VALIDATE_DIR);
  return { dir, requireComplianceFiles };
}

function walkFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

function directorySize(files) {
  return files.reduce((sum, file) => sum + fs.statSync(file).size, 0);
}

function readRuntimeConfig(segraDir) {
  const runtimeConfigPath = path.join(segraDir, "Segra.runtimeconfig.json");
  try {
    return JSON.parse(fs.readFileSync(runtimeConfigPath, "utf-8"));
  } catch (error) {
    throw new Error(`无法读取 Segra.runtimeconfig.json: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assertSelfContainedRuntime(segraDir) {
  const runtimeConfig = readRuntimeConfig(segraDir);
  const runtimeOptions = runtimeConfig?.runtimeOptions;
  if (!runtimeOptions || typeof runtimeOptions !== "object") {
    throw new Error("Segra.runtimeconfig.json 缺少 runtimeOptions。");
  }

  if (Array.isArray(runtimeOptions.frameworks) && runtimeOptions.frameworks.length > 0) {
    throw new Error(
      "Segra 运行时是框架依赖发布，不允许打入启动器：Segra.runtimeconfig.json 包含 frameworks，请改用 dotnet publish --self-contained -r win-x64。"
    );
  }

  if (!Array.isArray(runtimeOptions.includedFrameworks) || runtimeOptions.includedFrameworks.length === 0) {
    throw new Error("Segra 运行时不是有效的自包含发布：Segra.runtimeconfig.json 缺少 includedFrameworks。");
  }

  const missingRuntimeFiles = selfContainedRuntimeFiles.filter(
    (relative) => !fs.existsSync(path.join(segraDir, relative))
  );
  if (missingRuntimeFiles.length > 0) {
    throw new Error(`Segra 运行时缺少自包含运行时关键文件: ${missingRuntimeFiles.join(", ")}`);
  }
}

function main() {
  const { dir: segraDir, requireComplianceFiles } = resolveValidationTarget();
  if (!fs.existsSync(segraDir)) {
    throw new Error(`Segra 运行时资源目录不存在: ${segraDir}`);
  }

  const required = [
    "Segra.exe",
    "Segra.dll",
    "Segra.deps.json",
    "Segra.runtimeconfig.json",
    "ObsKit.NET.dll",
    path.join("wwwroot", "index.html")
  ];
  if (requireComplianceFiles) {
    required.push("LICENSE.GPL2", "EE2X_SEGRA_NOTICE.txt");
  }
  const missing = required.filter((relative) => !fs.existsSync(path.join(segraDir, relative)));
  if (missing.length > 0) {
    throw new Error(`Segra 运行时资源缺少必要文件: ${missing.join(", ")}`);
  }

  const forbidden = ["Segra.csproj", "Segra.sln", "Backend", "Frontend", ".git", "node_modules"];
  const foundForbidden = forbidden.filter((relative) => fs.existsSync(path.join(segraDir, relative)));
  if (foundForbidden.length > 0) {
    throw new Error(`Segra 资源目录包含源码目录特征，请只同步发布运行时: ${foundForbidden.join(", ")}`);
  }

  assertSelfContainedRuntime(segraDir);

  const files = walkFiles(segraDir);
  const size = directorySize(files);
  if (files.length < 20 || size < 20 * 1024 * 1024) {
    throw new Error(`Segra 运行时资源异常偏小: files=${files.length}, size=${size}`);
  }

  console.log(
    `Segra 运行时校验通过: dir=${segraDir}, files=${files.length}, size=${(size / 1024 / 1024).toFixed(2)} MB`
  );
}

main();
