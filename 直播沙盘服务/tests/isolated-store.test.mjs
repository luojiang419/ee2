import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IsolatedTelemetryStore } from '../isolated-store.mjs';

test('大归档在 64 MB JavaScript 堆限制下流式封存', () => {
  const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'large-archive-low-heap.mjs');
  const result = spawnSync(process.execPath, ['--max-old-space-size=64', fixture], {
    encoding: 'utf8', timeout: 60_000
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test('单端多局耐久封存，重启后不提前公开且重放幂等', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ee2x-isolated-'));
  const filename = path.join(directory, 'frames.sqlite');
  const roundA = 'a'.repeat(64);
  const roundB = 'b'.repeat(64);
  const frame = (matchId, sequence, gameSeconds) => ({ matchId, sequence, gameSeconds, phase: 'playing',
    players: [{ slot: 1, name: '甲', team: 0 }, { slot: 2, name: '乙', team: 1 }] });
  let store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
  try {
    const first = frame(roundA, 1, 10);
    const second = frame(roundA, 2, 12);
    const other = frame(roundB, 1, 1);
    const ack = store.ingest(first, 100_000);
    assert.match(ack.payloadHash, /^[a-f0-9]{64}$/);
    assert.equal(store.ingest(second, 102_000).duplicate, false);
    assert.equal(store.ingest(other, 103_000).duplicate, false);
    assert.deepEqual(store.publicState(roundA), []);
    store.close();

    store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
    assert.equal(store.ingest(first, 150_000).duplicate, true);
    assert.throws(() => store.ingest({ ...first, phase: 'endgame' }, 150_000), /Conflicting replay/);
    assert.throws(() => store.ingest({ ...second, sequence: 3,
      players: [{ slot: 1, name: '甲', team: 0 }, { slot: 2, name: '丙', team: 1 }] }, 150_000), /Conflicting round roster/);
    assert.throws(() => store.ingest(frame(roundA, 4, 14), 150_000), /Out-of-order/);
    assert.deepEqual(store.releaseDue(159_999), []);
    assert.deepEqual(store.publicState(roundB), []);
    assert.deepEqual(store.releaseDue(160_000).map(row => [row.roundId, row.packet.sequence]), [[roundA, 1]]);
    assert.deepEqual(store.publicState(roundA).map(row => row.sequence), [1]);
    assert.deepEqual(store.publicState(roundB), []);
    store.close();

    store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
    assert.deepEqual(store.releaseDue(163_000).map(row => [row.roundId, row.packet.sequence]),
      [[roundA, 2], [roundB, 1]]);
    assert.deepEqual(store.releaseDue(200_000), []);
    assert.deepEqual(store.publicState(roundA).map(row => row.sequence), [1, 2]);
    assert.deepEqual(store.publicState(roundB).map(row => row.sequence), [1]);
    assert.equal(store.closeRound(roundA), true);
    assert.throws(() => store.ingest(frame(roundA, 3, 14)), /Round already closed/);
    assert.equal(store.ingest(first).duplicate, true, '已关闭对局的相同包仍可幂等确认');
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('公开目录仅由已释放包生成，按视角隔离并保留终局摘要', () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ee2x-directory-'));
  const filename = path.join(directory, 'frames.sqlite');
  const ids = ['a'.repeat(64), 'b'.repeat(64), 'c'.repeat(64)];
  let store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
  try {
    const frame = (id, phase, names) => ({ matchId: id, sequence: 1, gameSeconds: 87,
      phase, players: names.map((name, i) => ({ slot: i + 1, name, team: i, isObserver: i === 2 })) });
    ids.forEach((id, i) => store.ingest(frame(id, i === 1 ? 'endgame' : 'playing',
      [`玩家${i}`, `对手${i}`, `观众${i}`]), 100_000 + i * 1000));
    assert.deepEqual(store.publicRounds(), []);
    store.releaseDue(160_000);
    assert.deepEqual(store.publicRounds().map(row => row.roundId), [ids[0]]);
    assert.equal(store.publicRounds()[0].observerCount, 1);
    assert.equal(store.hasPublicRound(ids[2]), false);
    store.releaseDue(162_000);
    assert.deepEqual(store.publicRounds().map(row => row.roundId), [ids[2], ids[1], ids[0]]);
    assert.equal(store.publicRounds()[1].status, 'ended');
    store.close();
    store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
    assert.deepEqual(store.publicRounds().map(row => row.roundId), [ids[2], ids[1], ids[0]]);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('终局压缩归档只包含已公开包，重启后可完整回放且不重复入库', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'ee2x-history-'));
  const filename = path.join(directory, 'frames.sqlite');
  const id = 'd'.repeat(64);
  const frame = (sequence, phase) => ({ matchId: id, sequence, gameSeconds: 20,
    phase, players: [{ slot: 1, name: '甲', team: 0 }, { slot: 2, name: '乙', team: 1 }] });
  let store = new IsolatedTelemetryStore(filename, { delayMs: 60_000 });
  try {
    store.ingest(frame(1, 'playing'), 100_000);
    store.ingest(frame(2, 'endgame'), 102_000);
    store.releaseDue(160_000);
    assert.equal(await store.archivePublicRound(id), false, '终局仍在封存期时不可归档');
    assert.equal(store.historyArchives().length, 0);
    assert.equal(store.db.prepare('SELECT COUNT(*) n FROM frames WHERE round_id=?').get(id).n, 2);
    store.releaseDue(162_000);
    assert.equal(await store.archivePublicRound(id), true);
    const archive = store.historyArchive(id);
    assert.ok(archive.compressedBytes < archive.rawBytes);
    assert.ok(archive.gzipBytes < archive.rawBytes);
    assert.deepEqual(store.archivedFrames(id).map(packet => packet.sequence), [1, 2]);
    store.db.prepare('UPDATE history_archives SET gzip_bytes=NULL, payload_gzip=NULL WHERE round_id=?').run(id);
    const backfilled = await store.ensureGzipArchive(id);
    assert.ok(backfilled.gzipBytes > 0, '旧归档首次访问时生成并缓存 gzip');
    store.db.prepare(`UPDATE history_archives SET payload_br=?, gzip_bytes=NULL, payload_gzip=NULL
      WHERE round_id=?`).run(Buffer.from('broken'), id);
    await assert.rejects(() => store.ensureGzipArchive(id), '损坏的旧归档不能生成兼容缓存');
    store.db.prepare(`UPDATE history_archives SET payload_br=?, gzip_bytes=?, payload_gzip=?
      WHERE round_id=?`).run(archive.compressed, backfilled.gzipBytes, backfilled.gzip, id);
    assert.equal(store.db.prepare('SELECT COUNT(*) n FROM frames WHERE round_id=?').get(id).n, 0);
    assert.equal(await store.archivePublicRound(id), false, '重复归档保持原记录');
    const secondId = 'e'.repeat(64);
    store.ingest({ ...frame(1, 'endgame'), matchId: secondId }, 200_000);
    store.releaseDue(260_000);
    assert.equal(await store.archivePublicRound(secondId), true);
    const newest = store.historyArchives(1)[0];
    assert.equal(newest.roundId, secondId);
    assert.equal(store.historyArchives(1, { publishedAtMs: newest.publishedAtMs,
      roundId: newest.roundId })[0].roundId, id, '较早归档仍可分页发现');
    store.close();
    store = new IsolatedTelemetryStore(filename);
    assert.equal(store.historyArchives().length, 2);
    assert.equal(store.latestPublicState(id, 1)[0].phase, 'endgame');
    assert.equal(store.publicRounds(1)[0].archived, true);
  } finally {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
