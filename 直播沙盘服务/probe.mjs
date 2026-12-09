import { spawn } from 'node:child_process';
import { setPriority } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const token = process.env.EE2X_LIVE_TOKEN;
const endpoint = process.env.EE2X_LIVE_URL || 'http://127.0.0.1:4010';
if (!token || token.length < 24) throw new Error('EE2X_LIVE_TOKEN must contain at least 24 characters');
const gameRoot = process.env.EE2X_GAME_ROOT || path.resolve(directory, '..', 'Empire Earth II');
const gamePid = Number(process.env.EE2X_GAME_PID || 0);
const sharedMatchId = process.env.EE2X_LIVE_MATCH_ID || null;
if (sharedMatchId && !/^[a-f0-9]{64}$/.test(sharedMatchId)) throw new Error('EE2X_LIVE_MATCH_ID must be a shared 64-character lowercase hex ID');
const candidateId = randomBytes(16).toString('hex');
let activeMatchId = null;
let lease = null;
let role = 'standby';
let failures = 0;
let sampleCount = 0;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function capture(includeUnits) {
  return new Promise((resolve, reject) => {
    const args = ['-NoProfile', '-NonInteractive', '-File', path.join(directory, 'Read-LiveTelemetry.ps1'), '-GameRoot', gameRoot];
    if (gamePid) args.push('-GamePid', String(gamePid));
    if (includeUnits) args.push('-IncludeUnits');
    const child = spawn('pwsh.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    try { setPriority(child.pid, 5); } catch { /* Best effort: never block the game or launcher. */ }
    let stdout = '', stderr = '';
    const timer = setTimeout(() => child.kill(), 20_000);
    child.stdout.on('data', (chunk) => { stdout += chunk; if (stdout.length > 512_000) child.kill(); });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(stderr.trim() || `Probe exited ${code}`));
      try { resolve(JSON.parse(stdout)); } catch { reject(new Error('Probe returned invalid JSON')); }
    });
  });
}

async function post(pathname, value) {
  const raw = Buffer.from(JSON.stringify(value));
  const compressed = raw.length >= 512 ? gzipSync(raw, { level: 1 }) : null;
  const useGzip = compressed && compressed.length <= raw.length * 0.9;
  const response = await fetch(new URL(pathname, endpoint), {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      ...(useGzip ? { 'Content-Encoding': 'gzip' } : {}) },
    body: useGzip ? compressed : raw, signal: AbortSignal.timeout(10_000)
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${body.error || 'server rejected telemetry'}`);
  return body;
}

async function get(pathname, parameters) {
  const url = new URL(pathname, endpoint);
  for (const [key, value] of Object.entries(parameters)) url.searchParams.set(key, value);
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${body.error || 'server rejected candidate'}`);
  return body;
}

function rosterHash(packet) {
  // Observer state can differ by client; room identity uses stable slot/name/team only.
  const roster = packet.players.map((player) => [player.slot, player.name.normalize('NFC'), player.team])
    .sort((left, right) => left[0] - right[0]);
  return createHash('sha256').update(JSON.stringify([packet.executableHash, roster])).digest('hex');
}

for (;;) {
  const startedAt = Date.now();
  try {
    const packet = await capture(role === 'reporter' && sampleCount % 3 === 0);
    const captureMs = Date.now() - startedAt;
    if (captureMs > 7_000) console.warn(`Live capture slow: ${captureMs}ms`);
    sampleCount += 1;
    if (sharedMatchId) packet.matchId = sharedMatchId;
    if (activeMatchId && packet.matchId !== activeMatchId && lease) {
      await post('/api/close', { matchId: activeMatchId, candidateId, electionTerm: lease.term, leaseId: lease.leaseId });
      activeMatchId = null;
      lease = null;
      role = 'standby';
    }
    const identity = { matchId: packet.matchId, rosterHash: rosterHash(packet), candidateId };
    const challenge = await get('/api/election/challenge', identity);
    const selection = await post('/api/election/join', { ...identity, nonce: challenge.nonce });
    if (selection.role !== 'reporter') {
      if (role !== 'standby') console.log('Reporter lease ended; standing by');
      role = 'standby';
      lease = null;
      activeMatchId = null;
      failures = 0;
      await wait(3_000);
      continue;
    }
    if (role !== 'reporter' || lease?.term !== selection.term) {
      console.log(`Selected as reporter for match ${packet.matchId}, term=${selection.term}, RTT=${selection.measuredRttMs}ms`);
    }
    role = 'reporter';
    lease = { term: selection.term, leaseId: selection.leaseId };
    activeMatchId = packet.matchId;
    packet.sequence = selection.nextSequence;
    await post('/api/ingest', { ...packet, candidateId, electionTerm: lease.term, leaseId: lease.leaseId });
    failures = 0;
    if (packet.phase === 'endgame') {
      await post('/api/close', { matchId: activeMatchId, candidateId, electionTerm: lease.term, leaseId: lease.leaseId });
      console.log(`Match closed ${activeMatchId}`);
      activeMatchId = null;
      lease = null;
      role = 'standby';
      await wait(10_000);
    } else if (packet.sequence % 15 === 0) {
      console.log(`Live telemetry accepted: sequence=${packet.sequence}, gameSeconds=${packet.gameSeconds}, units=${packet.units.length}`);
    }
  } catch (error) {
    if (/^403: Reporter lease/.test(error.message)) {
      role = 'standby';
      lease = null;
      activeMatchId = null;
    }
    failures += 1;
    if (failures >= 3) role = 'standby';
    if (failures === 1 || failures % 10 === 0) console.error(`Live probe: ${error.message}`);
  }
  await wait(Math.max(100, 2_000 - (Date.now() - startedAt)));
}
