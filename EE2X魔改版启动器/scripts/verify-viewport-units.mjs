// 防止旧 WebView2 忽略动态视口单位后，容器高度再次塌陷。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import postcss from 'postcss';

const root = path.resolve(import.meta.dirname, '..');
const dynamicUnit = /\b(\d*\.?\d+)([dsl])v([wh])\b/g;
const normalize = value => value.replace(/\s+/g, '');
const failures = [];
function files(directory) {
  return fs.readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : file.endsWith('.css') ? [file] : [];
  });
}
function verify(file) {
  let count = 0;
  postcss.parse(fs.readFileSync(file, 'utf8'), {from: file}).walkDecls(declaration => {
    const fallback = declaration.value.replace(dynamicUnit, '$1v$3');
    if (fallback === declaration.value) return;
    count++;
    let previous = declaration.prev();
    while (previous && !(previous.type === 'decl' && previous.prop === declaration.prop)) previous = previous.prev();
    if (!(previous && previous.important === declaration.important && normalize(previous.value) === normalize(fallback)))
      failures.push(`${path.relative(root, file)}:${declaration.source.start.line} ${declaration.prop}:${declaration.value} 缺少兼容视口单位回退`);
  });
  return count;
}
const sourceDeclarations = files(path.join(root, 'src')).reduce((n, file) => n + verify(file), 0);
const builtDeclarations = files(path.join(root, 'dist/assets')).reduce((n, file) => n + verify(file), 0);
assert.ok(sourceDeclarations > 0 && builtDeclarations > 0, '必须检查源码与生产CSS中的实际动态视口声明');
assert.deepEqual(failures, [], failures.join('\n'));
console.log(JSON.stringify({passed: true, sourceDeclarations, builtDeclarations}));
