import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import ticketModule from '../live-ticket.cjs';

const directory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { issueLiveTicket } = ticketModule;
const secret = '1'.repeat(64);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}

test('隔离服务验凭证、耐久回执并在重启后继续封存', async () => {
  const work = await mkdtemp(path.join(tmpdir(), 'ee2x-isolated-http-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const roundId = 'a'.repeat(64);
  const ticket = issueLiveTicket({ roundId, leaseId: 'b'.repeat(64), userId: 1,
    deviceId: 'device-0001', localSlot: 1, gameName: '甲', exeHash: 'A'.repeat(64) }, secret);
  const packet = { schemaVersion: 1, matchId: roundId, sequence: 1, gameSeconds: 10,
    phase: 'playing', executableHash: 'A'.repeat(64), players: [
      { slot: 1, name: '甲', team: 0, score: 10, deadUnits: 0, territoriesClaimed: 0, collected: 4, spent: 1,
        statistics: { currentEpochRaw: 14, civilianCount: 12, militaryCount: 4,
          populationCount: 16, buildingCount: 3, tradeRouteCount: 2 },
        historyCounts: [[0, 5, 1, 6, 1, 0], [10, 12, 4, 16, 3, 2]],
        unitTypes: [{ type: 'T99A', produced: 2, lost: 0, killedCost: 0, lostCost: 0 }] },
      { slot: 2, name: '乙', team: 1, score: 9, deadUnits: 0, territoriesClaimed: 0, collected: 3, spent: 1 }
    ], units: [] };
  let child;
  const start = async () => {
    child = spawn(process.execPath, ['isolated-server.mjs'], { cwd: directory, windowsHide: true,
      env: { ...process.env, EE2X_LIVE_SIGNING_KEY: secret, EE2X_LIVE_DB_PATH: path.join(work, 'live.sqlite'),
        EE2X_LIVE_PORT: String(port), EE2X_LIVE_DELAY_MS: '500' }, stdio: 'ignore' });
    for (let attempt = 0; attempt < 40; attempt++) {
      try { if ((await fetch(`${base}/health`)).ok) return; } catch {}
      await sleep(50);
    }
    throw new Error('Isolated service did not start');
  };
  const stop = async () => {
    if (!child || child.exitCode !== null) return;
    child.kill();
    await new Promise(resolve => child.once('exit', resolve));
  };
  const ingest = (body, auth = ticket) => fetch(`${base}/api/ingest`, { method: 'POST',
    headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    await start();
    assert.equal((await ingest(packet, 'invalid')).status, 401);
    assert.equal((await ingest({ ...packet, matchId: 'c'.repeat(64) })).status, 403);
    const ack = await ingest(packet);
    assert.equal(ack.status, 202);
    assert.match((await ack.json()).payloadHash, /^[a-f0-9]{64}$/);
    assert.equal((await ingest(packet)).status, 200);
    assert.equal((await ingest({ ...packet, sequence: 3 })).status, 409);
    const largeRoundId = 'c'.repeat(64);
    const largeTicket = issueLiveTicket({ roundId: largeRoundId, leaseId: 'd'.repeat(64), userId: 1,
      deviceId: 'device-0001', localSlot: 1, gameName: '甲', exeHash: 'A'.repeat(64) }, secret);
    const largePacket = { ...packet, matchId: largeRoundId,
      players: Array.from({ length: 9 }, (_, index) => ({
        slot: index + 1, name: index === 0 ? '甲' : `Player ${index + 1}`, team: index % 2,
        score: 10, deadUnits: 0, territoriesClaimed: 0, collected: 4, spent: 1,
        unitTypes: Array.from({ length: 90 }, (_, type) => ({ type: `UnitType${type}`,
          produced: 1, lost: 0, killedCost: 0, lostCost: 0 }))
      })) };
    assert.ok(Buffer.byteLength(JSON.stringify(largePacket)) > 48 * 1024);
    assert.equal((await ingest(largePacket, largeTicket)).status, 202, '九槽位大包被独立接收');
    assert.equal((await fetch(`${base}/api/state?round=${roundId}&summary=1`)).status, 404);
    assert.equal((await fetch(`${base}/api/stream?round=${roundId}`)).status, 404);
    assert.equal((await fetch(`${base}/api/state?summary=1`)).status, 404);
    await stop();
    await start();
    await sleep(600);
    const state = await (await fetch(`${base}/api/state?round=${roundId}&summary=1`)).json();
    assert.equal(state.publishedSequence, 1);
    assert.equal(state.status, 'updating');
    assert.equal(state.archived, false);
    const initialPlayback = await (await fetch(`${base}/api/playback/frames?round=${roundId}`)).json();
    assert.equal(initialPlayback.schemaVersion, 'ee2x-public-window-v1');
    assert.equal(initialPlayback.publishedSequence, 1);
    assert.equal(initialPlayback.nextAfter, null);
    assert.deepEqual(initialPlayback.frames.map(frame => frame.sequence), [1]);
    assert.equal((await fetch(`${base}/api/playback/frames?round=${roundId}&after=-1`)).status, 400);
    assert.equal((await fetch(`${base}/api/playback/frames?round=${roundId}&limit=181`)).status, 400);
    assert.equal((await (await fetch(`${base}/api/state?round=${largeRoundId}`)).json()).latest.players.length, 9);
    assert.ok((await (await fetch(`${base}/api/rounds`)).json()).rounds.some(row => row.roundId === roundId));
    const directory = await fetch(`${base}/api/rounds`);
    const row = (await directory.json()).rounds.find(item => item.roundId === roundId);
    assert.equal(row.phase, 'playing');
    assert.deepEqual(row.players.map(player => player.name), ['甲', '乙']);
    assert.equal(row.participantCount, 2);
    const page = await (await fetch(`${base}/api/rounds?limit=1`)).json();
    assert.equal(page.rounds.length, 1);
    assert.ok(page.nextCursor);
    const nextPage = await (await fetch(`${base}/api/rounds?limit=1&cursor=${encodeURIComponent(page.nextCursor)}`)).json();
    assert.equal(nextPage.rounds.length, 1);
    assert.notEqual(page.rounds[0].roundId, nextPage.rounds[0].roundId);
    assert.equal((await fetch(`${base}/api/rounds?status=wrong`)).status, 400);
    assert.equal((await fetch(`${base}/api/rounds`, { headers: { 'If-None-Match': directory.headers.get('ETag') } })).status, 304);
    assert.equal((await fetch(`${base}/`)).status, 200);
    assert.match(await (await fetch(`${base}/`)).text(), /直播大厅/);
    assert.match(await (await fetch(`${base}/?mode=live&round=${roundId}`)).text(), /全部直播间/);
    assert.equal((await fetch(`${base}/assets/lobby-hero.png`)).headers.get('content-type'), 'image/png');
    assert.equal((await fetch(`${base}/assets/sandbox-surface.png`)).status, 200);
    const lossPacket = { ...packet, sequence: 2, gameSeconds: 12,
      players: [{ ...packet.players[0], deadUnits: 1,
        unitTypes: [{ ...packet.players[0].unitTypes[0], lost: 1 }] }, packet.players[1]] };
    assert.equal((await ingest(lossPacket)).status, 202);
    await sleep(600);
    const lossStream = await fetch(`${base}/api/stream?round=${roundId}`);
    const lossReader = lossStream.body.getReader();
    let checkpointText = '';
    while (!checkpointText.includes('event: checkpoint') ||
        !checkpointText.includes('\n\n', checkpointText.indexOf('event: checkpoint'))) {
      const { value, done } = await lossReader.read();
      assert.equal(done, false);
      checkpointText += new TextDecoder().decode(value);
    }
    const checkpoint = JSON.parse(checkpointText.match(/event: checkpoint\ndata: ([^\n]+)/)[1]);
    assert.deepEqual(checkpoint.lossEvents[0].losses, [{ type: 'T99A', count: 1 }]);
    assert.equal(checkpoint.lossEvents[0].epochAfter, 14);
    assert.deepEqual(checkpoint.timelineHistory.at(-1)[2][0].slice(9), [12, 4, 16, 3, 2],
      'SSE 紧凑时间线保留人民、军事、人口、建筑和商路');
    assert.deepEqual(checkpoint.historyCounts, undefined);
    assert.deepEqual(checkpoint.players[0].historyCounts.at(-1), [10, 12, 4, 16, 3, 2]);
    await lossReader.cancel();
    const playbackResponse = await fetch(`${base}/api/playback/frames?round=${roundId}`, {
      headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(playbackResponse.headers.get('content-encoding'), 'gzip');
    assert.deepEqual((await playbackResponse.json()).frames.map(frame => frame.sequence), [1, 2]);
    const playbackPage = await (await fetch(`${base}/api/playback/frames?round=${roundId}&limit=1`)).json();
    assert.deepEqual(playbackPage.frames.map(frame => frame.sequence), [1]);
    assert.equal(playbackPage.nextAfter, 1);
    const playbackNext = await (await fetch(`${base}/api/playback/frames?round=${roundId}&after=${playbackPage.nextAfter}`)).json();
    assert.deepEqual(playbackNext.frames.map(frame => frame.sequence), [2]);
    assert.equal(playbackNext.nextAfter, null);
    const resumedStream = await fetch(`${base}/api/stream?round=${roundId}&after=1`);
    const resumedReader = resumedStream.body.getReader();
    let resumedText = '';
    while (!resumedText.includes('event: telemetry')) {
      const { value, done } = await resumedReader.read();
      assert.equal(done, false);
      resumedText += new TextDecoder().decode(value);
    }
    assert.match(resumedText, /id: 2\nevent: telemetry/);
    await resumedReader.cancel();
    assert.equal((await fetch(`${base}/api/playback/frames?round=${'e'.repeat(64)}`)).status, 404);
    assert.equal((await ingest({ ...lossPacket, sequence: 3, gameSeconds: 14, phase: 'endgame' })).status, 202);
    let archived = false;
    for (let attempt = 0; attempt < 30 && !archived; attempt++) {
      await sleep(100);
      archived = (await (await fetch(`${base}/api/rounds`)).json()).rounds
        .find(row => row.roundId === roundId)?.archived === true;
    }
    assert.equal(archived, true);
    const history = await (await fetch(`${base}/api/history`)).json();
    assert.equal(history.rounds[0].roundId, roundId);
    const replayResponse = await fetch(`${base}/api/replay/frames?round=${roundId}`, {
      headers: { 'Accept-Encoding': 'br' } });
    assert.equal(replayResponse.headers.get('content-encoding'), 'br');
    assert.deepEqual((await replayResponse.json()).frames.map(frame => frame.sequence), [1, 2, 3]);
    const browserArchive = await fetch(`${base}/api/replay/frames?round=${roundId}&encoding=br`);
    assert.equal(browserArchive.headers.get('content-encoding'), null);
    assert.equal(browserArchive.headers.get('x-archive-encoding'), 'brotli');
    const browserArchiveBody = JSON.parse(brotliDecompressSync(Buffer.from(await browserArchive.arrayBuffer())));
    assert.deepEqual(browserArchiveBody.frames.map(frame => frame.sequence), [1, 2, 3]);
    const browserGzipArchive = await fetch(`${base}/api/replay/frames?round=${roundId}&encoding=gzip`);
    assert.equal(browserGzipArchive.headers.get('content-encoding'), null);
    assert.equal(browserGzipArchive.headers.get('x-archive-encoding'), 'gzip');
    const browserGzipBody = JSON.parse(gunzipSync(Buffer.from(await browserGzipArchive.arrayBuffer())));
    assert.deepEqual(browserGzipBody.frames.map(frame => frame.sequence), [1, 2, 3]);
    assert.equal((await fetch(`${base}/api/replay/frames?round=${roundId}&encoding=wrong`)).status, 400);
    const gzipReplay = await fetch(`${base}/api/replay/frames?round=${roundId}`, {
      headers: { 'Accept-Encoding': 'gzip' } });
    assert.equal(gzipReplay.headers.get('content-encoding'), 'gzip');
    assert.deepEqual((await gzipReplay.json()).frames.map(frame => frame.sequence), [1, 2, 3]);
    const plainReplay = await fetch(`${base}/api/replay/frames?round=${roundId}`, {
      headers: { 'Accept-Encoding': 'identity' } });
    assert.equal(plainReplay.headers.get('content-encoding'), null);
    assert.equal((await plainReplay.json()).frames.length, 3);
    assert.equal((await fetch(`${base}/api/replay/frames?round=${'e'.repeat(64)}`)).status, 404);
    assert.match((await fetch(`${base}/?mode=live&round=${roundId}`)).url, /replay=1/);
  } finally {
    await stop();
    await rm(work, { recursive: true, force: true });
  }
});
