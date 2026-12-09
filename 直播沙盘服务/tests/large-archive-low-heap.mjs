import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { IsolatedTelemetryStore } from '../isolated-store.mjs';

const directory = mkdtempSync(path.join(tmpdir(), 'ee2x-large-archive-'));
const id = 'f'.repeat(64);
const store = new IsolatedTelemetryStore(path.join(directory, 'frames.sqlite'), {
  delayMs: 0, maxPendingPerRound: 500
});
try {
  const padding = '遥测'.repeat(60_000);
  for (let sequence = 1; sequence <= 400; sequence++) {
    store.ingest({ matchId: id, sequence, gameSeconds: sequence * 3,
      phase: sequence === 400 ? 'endgame' : 'playing', padding,
      players: [{ slot: 1, name: '甲', team: 0 }, { slot: 2, name: '乙', team: 1 }] }, sequence);
  }
  while (store.releaseDue(Date.now(), 10).length) {}
  assert.equal(await store.archivePublicRound(id), true);
  const archive = store.historyArchive(id);
  assert.equal(archive.publishedSequence, 400);
  assert.ok(archive.rawBytes > 100 * 1024 * 1024);
  assert.ok(archive.compressedBytes < archive.rawBytes / 20);
  assert.ok(archive.gzipBytes < archive.rawBytes / 20);
} finally {
  store.close();
  rmSync(directory, { recursive: true, force: true });
}
