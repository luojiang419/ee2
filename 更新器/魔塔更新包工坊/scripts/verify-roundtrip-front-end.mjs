// 将真实上传的六版测试目录交给页面同一份比对实现，核对发布清单。
import assert from "node:assert/strict";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { File } from "node:buffer";
import { webcrypto } from "node:crypto";
import path from "node:path";
import ts from "typescript";

if (!globalThis.crypto) globalThis.crypto = webcrypto;
const root = path.resolve(process.argv[2] || "");
const run = JSON.parse(await readFile(path.join(root, "run.json"), "utf8"));
assert.equal(path.resolve(run.runRoot), root);
assert.match(run.repoId, /^jiangjiang419\/ee2x-update-studio-test-20261115-[\w-]+$/);
const source = await readFile(new URL("../src/model.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const model = await import(`data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`);
async function listFiles(directory, relative = "") {
  const output = [];
  for (const entry of await readdir(path.join(directory, relative), { withFileTypes: true })) {
    const name = path.join(relative, entry.name);
    if (entry.isDirectory()) output.push(...await listFiles(directory, name));
    else if (entry.isFile()) {
      const absolute = path.join(directory, name);
      const info = await stat(absolute);
      const value = new File([await readFile(absolute)], entry.name, { lastModified: info.mtimeMs });
      Object.defineProperty(value, "webkitRelativePath", { value: "版本/" + name.replaceAll("\\", "/") });
      output.push(value);
    } else throw new Error("测试样本包含不支持的链接");
  }
  return output;
}
const results = [];
for (let i = 1; i <= 6; i++) {
  const version = `0.0.${i}`, base = `0.0.${i - 1}`;
  const oldFiles = await listFiles(path.join(root, "snapshots", base));
  const newFiles = await listFiles(path.join(root, "snapshots", version));
  const result = await model.compareFiles(oldFiles, newFiles, model.DEFAULT_EXCLUDES, () => {}, new AbortController().signal);
  const manifest = JSON.parse(await readFile(path.join(root, "packages", version, "manifest.json"), "utf8"));
  const changed = result.files.filter(x => x.kind !== "deleted").map(({ path, size, sha256 }) => ({ path, size, sha256 }));
  const sorted = values => [...values].sort((a, b) => a.path.localeCompare(b.path));
  assert.deepEqual(sorted(changed), sorted(manifest.files));
  assert.deepEqual(result.files.filter(x => x.kind === "deleted").map(x => x.path).sort(), [...manifest.deleteList].sort());
  results.push({ version, passed: true, changed: changed.length, deleted: manifest.deleteList.length, fileHashesMatchPublishedManifest: true });
}
await writeFile(path.join(root, "frontend-diff-check.json"), JSON.stringify({ passed: true, versions: results }, null, 2));
console.log(JSON.stringify({ passed: true, frontendDiffMatchesAllSixPublishedManifests: true, versions: results }, null, 2));
