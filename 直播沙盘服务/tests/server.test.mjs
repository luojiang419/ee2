import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = 'test-token-for-local-telemetry-123456';
const matchId = 'a'.repeat(64);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve) => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

test('telemetry stays private until delay and rejects mixed or out-of-order sessions', async () => {
  const archiveDirectory = await mkdtemp(path.join(tmpdir(), 'ee2x-live-test-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const diagnosticState = () => fetch(`${base}/api/state`, { headers: { Authorization: `Bearer ${token}` } });
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: directory, env: { ...process.env, EE2X_LIVE_TOKEN: token, EE2X_LIVE_PORT: String(port), EE2X_LIVE_DELAY_MS: '600', EE2X_LIVE_ELECTION_WINDOW_MS: '100', EE2X_LIVE_ARCHIVE_DIR: archiveDirectory },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
  });
  try {
    let ready = false;
    for (let attempt = 0; attempt < 40; attempt++) {
      try { const response = await fetch(`${base}/api/state?summary=1`); ready = response.ok; if (ready) break; } catch {}
      await sleep(50);
    }
    assert.equal(ready, true, 'server started');
    const resources = ['Food', 'Wood', 'Stone', 'Gold', 'Tin', 'Iron', 'Saltpeter', 'Oil', 'Uranium']
      .map((name, index) => ({ name, collected: 10 + index, spent: index, bought: 0, sold: 0, remaining: 5 + index }));
    const packet = { schemaVersion: 1, matchId, sequence: 1, gameSeconds: 50, phase: 'playing', executableHash: 'A'.repeat(64),
      players: [
        { slot: 1, name: '甲', team: 0, isObserver: false, score: 10, deadUnits: 0, territoriesClaimed: 1, collected: 30, spent: 5,
          resources, statistics: { militaryScore: 42, goldFromTrade: 3, mouseClicks: 17, flagsEarned: 1,
            civilianCount: 12, militaryCount: 4 },
          unitTypes: [{ type: 'Tank', produced: 3, lost: 1, killedCost: 40, lostCost: 20 }] },
        { slot: 2, name: '乙', team: 1, isObserver: false, score: 11, deadUnits: 0, territoriesClaimed: 1, collected: 25, spent: 7 }
      ], units: [{ id: 101, ownerSlot: 1, type: 'Tank', x: 10, y: 20, health: 0.8 }] };
    const candidateId = 'c'.repeat(32), rosterHash = 'd'.repeat(64);
    const electionPost = (pathname, body) => fetch(`${base}${pathname}`, { method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    async function elect(id) {
      const identity = { matchId: id, candidateId, rosterHash };
      const query = new URLSearchParams(identity);
      const challenge = await (await fetch(`${base}/api/election/challenge?${query}`, { headers: { Authorization: `Bearer ${token}` } })).json();
      await sleep(120);
      const selection = await (await electionPost('/api/election/join', { ...identity, nonce: challenge.nonce })).json();
      assert.equal(selection.role, 'reporter');
      return { candidateId, electionTerm: selection.term, leaseId: selection.leaseId };
    }
    let lease = await elect(matchId);
    const standbyId = 'e'.repeat(32);
    const standbyQuery = new URLSearchParams({ matchId, candidateId: standbyId, rosterHash });
    const standbyChallenge = await (await fetch(`${base}/api/election/challenge?${standbyQuery}`, { headers: { Authorization: `Bearer ${token}` } })).json();
    const standby = await (await electionPost('/api/election/join', { matchId, candidateId: standbyId, rosterHash, nonce: standbyChallenge.nonce })).json();
    assert.equal(standby.role, 'standby', 'only one candidate holds the reporter lease');
    const send = (body, auth = true, compressed = false) => {
      const payload = JSON.stringify({ ...body, ...lease });
      return fetch(`${base}/api/ingest`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${token}` } : {}),
          ...(compressed ? { 'Content-Encoding': 'gzip' } : {}) }, body: compressed ? gzipSync(payload, { level: 1 }) : payload });
    };
    assert.equal((await send(packet, false)).status, 401);
    assert.equal((await send({ ...packet, filler: 'x'.repeat(257 * 1024) })).status, 413, 'oversized uploads are bounded');
    assert.equal((await send({ ...packet, filler: 'x'.repeat(257 * 1024) }, true, true)).status, 413, 'gzip expansion is bounded');
    assert.equal((await electionPost('/api/ingest', packet)).status, 403, 'only elected reporter may upload');
    assert.equal((await electionPost('/api/ingest', { ...packet, candidateId: standbyId, electionTerm: lease.electionTerm, leaseId: lease.leaseId })).status, 403);
    assert.equal((await send({ ...packet, players: [{ ...packet.players[0], resources: resources.slice(0, 8) }, packet.players[1]] })).status, 400);
    assert.equal((await send(packet, true, true)).status, 202, 'compressed telemetry is accepted');
    const archived = (await readFile(path.join(archiveDirectory, `${matchId}.jsonl`), 'utf8')).trim().split('\n');
    assert.equal(archived.length, 1, 'accepted packet is durably archived once');
    assert.equal(JSON.parse(archived[0]).packet.players[0].resources[8].name, 'Uranium');
    assert.equal(JSON.parse(archived[0]).packet.units[0].id, 101);
    assert.equal((await fetch(`${base}/api/state`)).status, 401, 'private diagnostics require authorization');
    const sealedSummary = await (await fetch(`${base}/api/state?summary=1`)).json();
    assert.equal(sealedSummary.publishedSequence, 0);
    assert.equal('bufferedCount' in sealedSummary, false, 'private queue size is not public');
    assert.equal('latestReceivedAt' in sealedSummary, false, 'private ingest time is not public');
    let state = await (await diagnosticState()).json();
    assert.equal(state.latest, null, 'unpublished data is inaccessible');
    assert.equal(state.bufferedCount, 1);
    assert.equal((await send(packet)).status, 200, 'idempotent retry');
    assert.equal((await readFile(path.join(archiveDirectory, `${matchId}.jsonl`), 'utf8')).trim().split('\n').length, 1,
      'duplicate packet does not create another archive row');
    assert.equal((await send({ ...packet, sequence: 3, gameSeconds: 52 })).status, 409);
    const otherQuery = new URLSearchParams({ matchId: 'b'.repeat(64), candidateId, rosterHash });
    assert.equal((await fetch(`${base}/api/election/challenge?${otherQuery}`, { headers: { Authorization: `Bearer ${token}` } })).status, 409);
    await sleep(750);
    state = await (await diagnosticState()).json();
    assert.equal(state.latest.sequence, 1);
    assert.equal(state.latest.units[0].id, 101);
    assert.equal(state.latest.players[0].resources[8].name, 'Uranium');
    assert.equal(state.latest.players[0].resources[8].collected, 18);
    assert.equal(state.latest.players[0].resources[8].remaining, 13);
    assert.equal(state.latest.players[0].statistics.militaryScore, 42);
    assert.equal(state.latest.players[0].statistics.flagsEarned, 1);
    assert.equal(state.latest.players[0].statistics.civilianCount, 12);
    assert.equal(state.latest.players[0].statistics.militaryCount, 4);
    assert.equal(state.latest.players[0].unitTypes[0].type, 'Tank');
    assert.equal(state.latest.leaseId, undefined, 'reporter credential is not published');
    const summary = await (await fetch(`${base}/api/state?summary=1`)).json();
    assert.equal('latest' in summary, false, 'periodic health polling does not resend units');
    assert.equal((await send({ ...packet, sequence: 2, gameSeconds: 52,
      players: [{ ...packet.players[0], deadUnits: 1,
        unitTypes: [{ ...packet.players[0].unitTypes[0], lost: 2 }] }, packet.players[1]],
      units: [{ ...packet.units[0], x: 99 }] })).status, 202);
    state = await (await diagnosticState()).json();
    assert.equal(state.latest.sequence, 1, 'new telemetry is still sealed');
    assert.equal(state.latest.units[0].x, 10, 'new unit coordinates do not leak');
    const stream = await fetch(`${base}/api/stream?after=0`, { headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(stream.headers.get('content-encoding'), 'gzip');
    const reader = stream.body.getReader();
    let initial = '';
    while (!initial.includes('event: checkpoint') || !initial.includes('\n\n', initial.indexOf('event: checkpoint'))) {
      const { value, done } = await reader.read();
      assert.equal(done, false);
      initial += new TextDecoder().decode(value);
    }
    assert.match(initial, /event: checkpoint/);
    const firstCheckpoint = JSON.parse(initial.match(/event: checkpoint\ndata: ([^\n]+)/)[1]);
    assert.deepEqual(firstCheckpoint.timelineHistory[0][2].map(player => player[8]), [5, 7],
      'new viewers receive only already published per-player spending totals');
    const close = await electionPost('/api/close', { matchId, ...lease });
    assert.equal(close.status, 202);
    assert.equal((await fetch(`${base}/api/election/challenge?${otherQuery}`, { headers: { Authorization: `Bearer ${token}` } })).status, 409, 'next match waits for sealed data');
    let nextEvent = '';
    while (!nextEvent.includes('id: 2\n')) {
      const { value, done } = await Promise.race([
        reader.read(), sleep(2_500).then(() => { throw new Error('gzip SSE did not flush the next event'); })
      ]);
      assert.equal(done, false);
      nextEvent += new TextDecoder().decode(value);
    }
    assert.match(nextEvent, /event: telemetry/);
    await reader.cancel();
    state = await (await diagnosticState()).json();
    assert.equal(state.active, false);
    assert.equal(state.latest.sequence, 2);
    const typedStream = await fetch(`${base}/api/stream`);
    const typedReader = typedStream.body.getReader();
    let typedInitial = '';
    while (!typedInitial.includes('event: checkpoint') ||
        !typedInitial.includes('\n\n', typedInitial.indexOf('event: checkpoint'))) {
      const { value, done } = await typedReader.read();
      assert.equal(done, false);
      typedInitial += new TextDecoder().decode(value);
    }
    const typedCheckpoint = JSON.parse(typedInitial.match(/event: checkpoint\ndata: ([^\n]+)/)[1]);
    assert.deepEqual(typedCheckpoint.lossEvents[0].losses, [{ type: 'Tank', count: 1 }],
      'new viewers recover the native unit type that was lost');
    await typedReader.cancel();
    lease = await elect('b'.repeat(64));
    assert.equal((await send({ ...packet, matchId: 'b'.repeat(64) })).status, 202, 'next match starts after close');
    for (let sequence = 2; sequence <= 20; sequence++) {
      assert.equal((await send({ ...packet, matchId: 'b'.repeat(64), sequence, gameSeconds: 50 + sequence })).status, 202);
    }
    await sleep(800);
    const staleStream = await fetch(`${base}/api/stream?after=1`);
    const staleReader = staleStream.body.getReader();
    let staleInitial = '';
    while (!staleInitial.includes('event: checkpoint')) {
      const { value, done } = await Promise.race([
        staleReader.read(), sleep(2_500).then(() => { throw new Error('stale client did not receive a checkpoint'); })
      ]);
      assert.equal(done, false);
      staleInitial += new TextDecoder().decode(value);
    }
    assert.match(staleInitial, /id: 20\nevent: checkpoint/);
    await staleReader.cancel();
    const largeUnits = Array.from({ length: 120 }, (_, index) => ({ id: 1000 + index, ownerSlot: 1,
      type: `Unit-${index}-${'x'.repeat(55)}`, x: index, y: index + 1, health: 1 }));
    const largeTypes = Array.from({ length: 27 }, (_, index) => ({ type: `Type-${index}`, produced: index,
      lost: 0, killed: index % 3, converted: 0, killedCost: index * 2, lostCost: 0 }));
    const nativeHistory = Array.from({ length: 96 }, (_, index) => [index * 72 / 95, 12, 4, 16, 2, index > 50 ? 1 : 0]);
    assert.equal((await send({ ...packet, matchId: 'b'.repeat(64), sequence: 21, gameSeconds: 72,
      mapWidth: 400, mapHeight: 400, units: largeUnits,
      players: [{ ...packet.players[0], unitTypes: largeTypes,
        historyCounts: nativeHistory,
        statistics: { ...packet.players[0].statistics, currentEpochRaw: 3, populationUsed: 110,
          unitTributeGiven: 0, resourceTributeGiven: 0, lastTradeTime: -1, fealtySwornAt: -1 } }, packet.players[1]] })).status, 202);
    await sleep(800);
    state = await (await diagnosticState()).json();
    assert.equal(state.latest.players[0].unitTypes.length, 27);
    assert.equal(state.latest.players[0].historyCounts.length, 96);
    assert.equal(state.latest.mapWidth, 400);
    assert.equal(state.latest.players[0].unitTypes[2].killed, 2);
    assert.equal(state.latest.players[0].statistics.populationUsed, 110);
    assert.equal(state.latest.players[0].statistics.lastTradeTime, -1);
    const largeStream = await fetch(`${base}/api/stream`);
    const largeReader = largeStream.body.getReader();
    let largeInitial = '';
    while (!largeInitial.includes('"timelineHistory":')) {
      const { value, done } = await Promise.race([
        largeReader.read(), sleep(2_500).then(() => { throw new Error('large checkpoint was not delivered'); })
      ]);
      assert.equal(done, false, 'large checkpoint connection stays open');
      largeInitial += new TextDecoder().decode(value);
    }
    assert.match(largeInitial, /id: 21\nevent: checkpoint/);
    assert.match(largeInitial, /"timelineHistory":/);
    await largeReader.cancel();
  } finally {
    child.kill();
    if (!path.resolve(archiveDirectory).startsWith(path.resolve(tmpdir()) + path.sep)) throw new Error('Unsafe test cleanup path');
    await rm(archiveDirectory, { recursive: true, force: true });
  }
});
