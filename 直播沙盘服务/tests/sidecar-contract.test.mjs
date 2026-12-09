import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ticketModule from '../live-ticket.cjs';

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sidecar = path.resolve(directory, '../EE2X远航版独立项目/01-启动器源码/EE2X远航版启动器/live-sidecar/target/release/live_sidecar.exe');
const portablePwsh = path.resolve(directory, '../EE2X远航版独立项目/01-启动器源码/EE2X远航版启动器/src-tauri/resources/live/pwsh/pwsh.exe');
const { issueLiveTicket } = ticketModule;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('Windows 单端侧车从标准输入接收凭证并完成封存上报', { skip: process.platform !== 'win32' || !existsSync(sidecar) || !existsSync(portablePwsh) }, async () => {
  const work = await mkdtemp(path.join(tmpdir(), 'ee2x-sidecar-contract-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const roundId = 'a'.repeat(64);
  const secret = '1'.repeat(64);
  const fakeScript = path.join(work, 'Fake-LiveTelemetry.ps1');
  const gameRoot = path.join(work, 'game');
  const spoolDirectory = path.join(work, 'outbox');
  const fakePacket = { schemaVersion: 1, matchId: roundId, sequence: 1, gameSeconds: 10,
    phase: 'endgame', executableHash: 'A'.repeat(64), players: [
      { slot: 1, name: '甲', team: 0, score: 10, deadUnits: 0, territoriesClaimed: 0, collected: 4, spent: 1 },
      { slot: 2, name: '乙', team: 1, score: 9, deadUnits: 0, territoriesClaimed: 0, collected: 3, spent: 1 }
    ], units: [] };
  await writeFile(fakeScript, `param([string]$GameRoot,[int]$GamePid)\n[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n[Console]::WriteLine('${JSON.stringify(fakePacket)}')\n`, 'utf8');
  assert.equal(JSON.parse(execFileSync(portablePwsh, ['-NoProfile', '-NonInteractive', '-File', fakeScript,
    '-GameRoot', work, '-GamePid', '123'], { encoding: 'utf8' })).phase, 'endgame');
  const { mkdir } = await import('node:fs/promises');
  await mkdir(gameRoot);
  const server = spawn(process.execPath, ['isolated-server.mjs'], { cwd: directory, windowsHide: true,
    env: { ...process.env, EE2X_LIVE_SIGNING_KEY: secret, EE2X_LIVE_DB_PATH: path.join(work, 'live.sqlite'),
      EE2X_LIVE_PORT: String(port), EE2X_LIVE_DELAY_MS: '500' }, stdio: 'ignore' });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { ready = (await fetch(`${base}/health`)).ok; if (ready) break; } catch {}
      await sleep(50);
    }
    assert.equal(ready, true);
    const ticket = issueLiveTicket({ roundId, leaseId: 'b'.repeat(64), userId: 1,
      deviceId: 'device-0001', localSlot: 1, gameName: '甲', exeHash: 'A'.repeat(64) }, secret);
    const wrongWorker = spawn(sidecar, [], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
    wrongWorker.stdin.end(JSON.stringify({ roundId, localMatchId: 'c'.repeat(64), ticket,
      receiverUrl: base, gameRoot, gamePid: 123, probeScript: fakeScript,
      pwshPath: portablePwsh, spoolDirectory, expiresAtMs: Date.now() + 600_000 }));
    assert.notEqual(await new Promise(resolve => wrongWorker.once('exit', resolve)), 0,
      '同 PID 的另一局本机指纹不得借旧凭证上报');
    assert.equal((await (await fetch(`${base}/api/rounds`)).json()).rounds.length, 0);
    const worker = spawn(sidecar, [], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    worker.stderr.on('data', chunk => { stderr += chunk; });
    worker.stdin.end(JSON.stringify({ roundId, localMatchId: roundId, ticket, receiverUrl: base, gameRoot, gamePid: 123,
      probeScript: fakeScript, pwshPath: portablePwsh, spoolDirectory, expiresAtMs: Date.now() + 600_000 }));
    let timeoutId;
    const status = await Promise.race([
      new Promise(resolve => worker.once('exit', resolve)),
      new Promise((_, reject) => { timeoutId = setTimeout(() => {
        worker.kill(); reject(new Error('Sidecar timed out'));
      }, 15_000); })
    ]).finally(() => clearTimeout(timeoutId));
    assert.equal(status, 0, stderr);
    await sleep(600);
    assert.equal((await (await fetch(`${base}/api/state?round=${roundId}&summary=1`)).json()).publishedSequence, 1, stderr);
  } finally {
    server.kill();
    await new Promise(resolve => server.once('exit', resolve));
    await rm(work, { recursive: true, force: true });
  }
});
