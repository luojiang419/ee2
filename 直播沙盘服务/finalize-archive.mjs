import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const directory = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !(await stat(directory)).isDirectory()) {
  throw new Error('Usage: node finalize-archive.mjs <stopped-match-archive-directory>');
}
const names = (await readdir(directory)).filter((name) =>
  /^[a-f0-9]{64}(?:-[a-zA-Z0-9-]+)?\.jsonl$/.test(name)).sort();
if (!names.length) throw new Error('No telemetry segments found');
const sources = await Promise.all(names.map(async (name) => {
  const lines = (await readFile(path.join(directory, name), 'utf8')).trim().split('\n');
  const rows = lines.map((line) => JSON.parse(line));
  return { name, rows, first: rows[0], last: rows.at(-1) };
}));
const matchId = sources[0].first?.packet?.matchId;
if (!matchId || sources.some((source) => source.rows.some(({ receivedAt, packet }) =>
  packet?.matchId !== matchId || !Number.isFinite(Date.parse(receivedAt)) ||
  !Number.isFinite(packet.gameSeconds)))) throw new Error('Invalid or mixed telemetry segments');
const raw = sources.flatMap(({ name, rows }) => rows.map((row) => ({ ...row,
  sourceSegment: name, sourceSequence: row.packet.sequence })))
  .sort((left, right) => Date.parse(left.receivedAt) - Date.parse(right.receivedAt));
let previousSeconds = -1;
let previousPhase = null;
const accepted = [];
for (const row of raw) {
  if (row.packet.gameSeconds < previousSeconds) continue;
  if (row.packet.gameSeconds === previousSeconds &&
      !(row.packet.phase === 'endgame' && previousPhase !== 'endgame')) continue;
  previousSeconds = row.packet.gameSeconds;
  previousPhase = row.packet.phase;
  accepted.push({ ...row, packet: { ...row.packet, sequence: accepted.length + 1 } });
}
if (accepted.at(-1)?.packet.phase !== 'endgame') throw new Error('Final endgame sample is missing');
const replayFile = 'validated-replay.jsonl';
await writeFile(path.join(directory, replayFile), accepted.map((row) => JSON.stringify(row)).join('\n') + '\n');

let maxGap = 0;
for (let index = 1; index < accepted.length; index++) {
  maxGap = Math.max(maxGap, accepted[index].packet.gameSeconds - accepted[index - 1].packet.gameSeconds);
}
async function listFiles(root, prefix = '') {
  const result = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) result.push(...await listFiles(path.join(root, entry.name), relative));
    else if (entry.isFile() && relative !== 'manifest.json') result.push(relative);
  }
  return result;
}
const files = [];
for (const relative of (await listFiles(directory)).sort()) {
  const bytes = await readFile(path.join(directory, relative));
  files.push({ path: relative.replaceAll('\\', '/'), bytes: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex').toUpperCase() });
}
const finalPacket = accepted.at(-1).packet;
const manifest = {
  schemaVersion: 'ee2x-live-archive-1', generatedAt: new Date().toISOString(), matchId,
  sourceSegments: sources.map(({ name, rows, first, last }) => ({ name, packets: rows.length,
    firstSequence: first.packet.sequence, lastSequence: last.packet.sequence,
    firstGameSeconds: first.packet.gameSeconds, lastGameSeconds: last.packet.gameSeconds,
    lastPhase: last.packet.phase })),
  rawPacketCount: raw.length, replayPacketCount: accepted.length,
  skippedOverlapOrFrozenPackets: raw.length - accepted.length,
  firstGameSeconds: accepted[0].packet.gameSeconds,
  finalGameSeconds: finalPacket.gameSeconds, finalPhase: finalPacket.phase,
  finalPlayers: finalPacket.players.map(({ slot, name, team, isObserver }) => ({ slot, name, team, isObserver })),
  maxReplayGapGameSeconds: Math.round(maxGap * 1000) / 1000,
  files
};
await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ matchId, rawPackets: raw.length, replayPackets: accepted.length,
  finalGameSeconds: finalPacket.gameSeconds, maxGap: manifest.maxReplayGapGameSeconds,
  files: files.length, manifest: path.join(directory, 'manifest.json') }));
