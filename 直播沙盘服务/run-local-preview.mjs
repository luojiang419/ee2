import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const gamePid = Number(process.argv[2]);
const port = Number(process.argv[3] || 4011);
const archiveDirectory = process.argv[4] ? path.resolve(process.argv[4]) : null;
const archiveSuffix = process.argv[5] || '';
if (!Number.isInteger(gamePid) || gamePid <= 0 || !Number.isInteger(port) || port < 1024 || port > 65535) {
  throw new Error('Usage: node run-local-preview.mjs <game-pid> [port]');
}

// 两个子进程由当前会话监督，共享仅在内存中的上报令牌；不修改旧直播服务。
const common = { ...process.env, EE2X_LIVE_TOKEN: randomBytes(32).toString('hex'),
  EE2X_LIVE_PORT: String(port), EE2X_LIVE_DELAY_MS: '60000', EE2X_GAME_PID: String(gamePid),
  EE2X_LIVE_URL: `http://127.0.0.1:${port}`,
  ...(archiveDirectory ? { EE2X_LIVE_ARCHIVE_DIR: archiveDirectory } : {}),
  ...(archiveSuffix ? { EE2X_LIVE_ARCHIVE_SUFFIX: archiveSuffix } : {}) };
const children = [];
function launch(file, extraEnv = {}) {
  const child = spawn(process.execPath, [path.join(directory, file)], {
    cwd: directory, env: { ...common, ...extraEnv }, stdio: 'inherit', windowsHide: true
  });
  children.push(child);
  child.on('exit', (code) => {
    if (code !== 0) console.error(`${file} exited with code ${code}`);
    for (const other of children) if (other !== child && !other.killed) other.kill();
    process.exitCode = code || 1;
  });
}
process.on('SIGINT', () => { for (const child of children) child.kill(); });
process.on('SIGTERM', () => { for (const child of children) child.kill(); });
launch('server.mjs');
launch('probe.mjs');
console.log(`新版直播预览已启动：http://127.0.0.1:${port}/?mode=live（60 秒封存）`);
if (archiveDirectory) console.log(`原始遥测归档：${archiveDirectory}`);
