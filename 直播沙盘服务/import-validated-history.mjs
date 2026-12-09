import { readFile } from 'node:fs/promises';
import { IsolatedTelemetryStore } from './isolated-store.mjs';

const source = process.argv[2];
const database = process.argv[3];
if (!source || !database) throw new Error('Usage: node import-validated-history.mjs <validated-replay.jsonl> <history.sqlite>');
const lines = (await readFile(source, 'utf8')).trim().split('\n').filter(Boolean);
const rows = lines.map(line => JSON.parse(line));
const roundId = rows[0]?.packet?.matchId;
if (!/^[a-f0-9]{64}$/.test(roundId || '') || rows.length < 2 ||
    rows.at(-1).packet.phase !== 'endgame' || rows.some((row, index) =>
      row.packet?.matchId !== roundId || row.packet.sequence !== index + 1 ||
      !Number.isFinite(Date.parse(row.receivedAt)) ||
      Date.parse(row.receivedAt) + 60_000 > Date.now() ||
      (index > 0 && row.packet.gameSeconds < rows[index - 1].packet.gameSeconds))) {
  throw new Error('Archive is not a completed, expired, single-round validated replay');
}

const store = new IsolatedTelemetryStore(database);
try {
  if (store.historyArchive(roundId)) {
    console.log(`History already present: ${roundId}`);
    process.exitCode = 0;
  } else {
    for (let index = 0; index < rows.length; index++) {
      const row = rows[index];
      store.ingest(row.packet, Date.parse(row.receivedAt));
      if ((index + 1) % 100 === 0) store.releaseDue(Date.parse(row.receivedAt) + 60_000, 1000);
    }
    store.releaseDue(Date.parse(rows.at(-1).receivedAt) + 60_000, 1000);
    if (!await store.archivePublicRound(roundId)) throw new Error('Completed round did not become a public archive');
    const archive = store.historyArchive(roundId);
    console.log(JSON.stringify({ roundId, frames: archive.publishedSequence,
      rawBytes: archive.rawBytes, compressedBytes: archive.compressedBytes }));
    // Newly created databases use incremental auto-vacuum; this recovers pages freed by compaction.
    store.db.exec('PRAGMA incremental_vacuum; PRAGMA wal_checkpoint(TRUNCATE)');
  }
} finally {
  store.close();
}
