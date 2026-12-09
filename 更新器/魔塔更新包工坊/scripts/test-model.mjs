// 验证演示页面的真实本地内容比对，避免同大小同时间文件漏检。
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { File } from "node:buffer";
import test from "node:test";
import ts from "typescript";
if (!globalThis.crypto) globalThis.crypto = webcrypto;
const source = await readFile(
  new URL("../src/model.ts", import.meta.url),
  "utf8",
);
const js = ts.transpileModule(source, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
  },
}).outputText;
const model = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);
function file(path, content, time = 12345) {
  const value = new File([content], path.split("/").pop(), {
    lastModified: time,
  });
  Object.defineProperty(value, "webkitRelativePath", {
    value: `版本目录/${path}`,
  });
  return value;
}
const compare = (old, next, rules = "") =>
  model.compareFiles(old, next, rules, () => {}, new AbortController().signal);
test("同大小同时间的内容变化必须识别", async () => {
  const result = await compare(
    [file("db/data.txt", "AAAA")],
    [file("db/data.txt", "BBBB")],
  );
  assert.equal(result.files[0].kind, "modified");
  assert.equal(result.files[0].sha256.length, 64);
});
test("同内容不同修改时间保持不变，新增与删除分别列出", async () => {
  const result = await compare(
    [file("same", "一致", 1), file("removed", "旧")],
    [file("same", "一致", 2), file("added", "新")],
  );
  assert.equal(result.unchanged, 1);
  assert.deepEqual(
    result.files.map((x) => [x.path, x.kind]),
    [
      ["added", "added"],
      ["removed", "deleted"],
    ],
  );
});
test("排除规则作用于目录和通配文件", async () => {
  const result = await compare(
    [],
    [
      file(".git/config", "secret"),
      file("saves/old.sav", "存档"),
      file("debug.log", "日志"),
      file("data/db.txt", "保留"),
    ],
    model.DEFAULT_EXCLUDES,
  );
  assert.equal(result.excluded, 3);
  assert.deepEqual(
    result.files.map((x) => x.path),
    ["data/db.txt"],
  );
});
test("中文路径、零字节文件、大小改变可正确处理", async () => {
  const result = await compare(
    [file("内容/属性.txt", "旧")],
    [file("内容/属性.txt", "新属性"), file("空文件.txt", "")],
  );
  assert.equal(result.files.length, 2);
  assert.equal(result.files.find((x) => x.path === "空文件.txt").size, 0);
});
test("拒绝大小写冲突的输入路径", async () => {
  await assert.rejects(
    compare([], [file("Data/A.txt", "a"), file("data/a.txt", "b")]),
    /大小写冲突/,
  );
});
test("取消立即停止内容比对", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    model.compareFiles([], [file("a", "abc")], "", () => {}, controller.signal),
    /已取消/,
  );
});
test("版本比较按数字处理，拒绝相同与倒退版本", () => {
  assert.equal(model.newer("8.61.10", "8.61.9"), true);
  assert.equal(model.newer("8.61.7", "8.61.7"), false);
  assert.equal(model.newer("8.60.9", "8.61.0"), false);
  assert.equal(model.versionValid("8.61.7"), true);
  assert.equal(model.versionValid("../8"), false);
});
test("示例汇总与文件列表相符，默认选择不含删除项", () => {
  const s = model.sampleResult,
    changed = s.files.filter((x) => x.kind === "modified").length;
  assert.equal(
    s.oldCount,
    s.unchanged + changed + s.files.filter((x) => x.kind === "deleted").length,
  );
  assert.equal(
    s.newCount,
    s.unchanged + changed + s.files.filter((x) => x.kind === "added").length,
  );
  assert.equal(s.files.filter((x) => x.kind !== "deleted").length, 13);
});
