import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';

// 唯一日常构建入口：主项目默认包含快捷键、背景库、武备库和全部业务接口。
const root = path.resolve(import.meta.dirname, '..');
const plugins = spawnSync(process.env.EE2X_PYTHON || 'python', ['-X', 'utf8', 'scripts/prepare-offline-plugins.py'], {cwd: root, stdio: 'inherit'});
if (plugins.status !== 0) throw plugins.error || new Error('离线插件校验失败');
const engine = spawnSync(process.env.EE2X_PYTHON || 'python', ['-X', 'utf8', path.join(root, 'scripts/build-game-update-engine.py')], {cwd: root, stdio: 'inherit'});
if (engine.error) throw engine.error;
if (engine.status !== 0) throw new Error('游戏更新接收引擎构建失败，请检查Python与PyInstaller依赖。');
const config = JSON.parse(fs.readFileSync(path.join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const output = path.resolve(process.env.EE2X_LOCAL_OUTPUT || path.join(root, 'output', '统一启动器'));
const args = [path.join(root, 'node_modules/@tauri-apps/cli/tauri.js'), 'build', '--no-bundle', '--', '--locked'];
if (process.env.EE2X_OFFLINE === '1') args.push('--offline');
const result = spawnSync(process.execPath, args, {cwd: root, stdio: 'inherit', env: process.env});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
fs.mkdirSync(output, {recursive: true});
const files = [];
function copy(source, relative) {
  const target = path.join(output, relative);
  fs.mkdirSync(path.dirname(target), {recursive: true});
  fs.copyFileSync(source, target);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  if (sha256 !== crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex')) throw new Error(`复制校验失败：${relative}`);
  files.push({path: relative.replaceAll('\\', '/'), bytes: fs.statSync(target).size, sha256});
}
copy(path.join(root, 'src-tauri/target/release/ee2x_mod_launcher.exe'), 'ee2x_mod_launcher.exe');
function resourcePaths(pattern) {
  if (!pattern.includes('*')) return [pattern];
  const folder = path.posix.dirname(pattern);
  const leaf = path.posix.basename(pattern);
  if (folder.includes('*') || !/^\*(?:\.[\w-]+)?$/.test(leaf)) {
    throw new Error('不支持的资源匹配模式: ' + pattern);
  }
  const matches = fs.readdirSync(path.join(root, 'src-tauri', folder), {withFileTypes: true})
    .filter(entry => entry.isFile() && entry.name.endsWith(leaf.slice(1)))
    .map(entry => path.posix.join(folder, entry.name));
  if (!matches.length) throw new Error('构建资源缺失: ' + pattern);
  return matches;
}
for (const pattern of config.bundle.resources) {
  for (const relative of resourcePaths(pattern)) {
    const source = path.join(root, 'src-tauri', relative);
    if (fs.statSync(source).isFile()) copy(source, relative);
  }
}
fs.writeFileSync(path.join(output, '文件校验.json'), JSON.stringify({
  version: config.version, builtAt: new Date().toISOString(), identifier: config.identifier,
  features: ['快捷键设置', '背景库', '武备库', '完整业务接口', '游戏运行停绘'],
  installed: false, published: false, files
}, null, 2) + '\n');
console.log(JSON.stringify({output, version: config.version, files: files.length, published: false}));
