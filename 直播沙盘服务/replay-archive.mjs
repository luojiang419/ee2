import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const directory = path.dirname(fileURLToPath(import.meta.url));
let unitNames = null;
try { unitNames = JSON.parse(await readFile(path.join(directory, 'unit-names.zh-CN.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const archive = process.argv[2];
const port = Number(process.argv[3] || 4012);
const speed = Number(process.argv[4] || 1);
const startAt = process.argv[5] || 'beginning';
if (!archive || !Number.isInteger(port) || port < 1024 || port > 65535 ||
    !Number.isFinite(speed) || speed <= 0 || speed > 16 || !['beginning', 'end'].includes(startAt)) {
  throw new Error('Usage: node replay-archive.mjs <archive.jsonl|directory> [port] [speed: 1..16] [beginning|end]');
}

const sources = (await stat(archive)).isDirectory()
  ? (await readdir(archive)).filter((name) => /^[a-f0-9]{64}(?:-[a-zA-Z0-9-]+)?\.jsonl$/.test(name))
    .map((name) => path.join(archive, name))
  : [archive];
const records = (await Promise.all(sources.map(async (source) =>
  (await readFile(source, 'utf8')).trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)))))
  .flat().sort((left, right) => Date.parse(left.receivedAt) - Date.parse(right.receivedAt));
if (!records.length || records.some(({ receivedAt, packet }) =>
  !Number.isFinite(Date.parse(receivedAt)) || !packet ||
  packet.matchId !== records[0].packet.matchId)) {
  throw new Error('Archive is empty or contains mixed matches');
}
let lastGameSeconds = -1;
let lastPhase = null;
const replayRecords = records.filter(({ packet }) => {
  if (packet.gameSeconds < lastGameSeconds) return false;
  if (packet.gameSeconds === lastGameSeconds &&
      !(packet.phase === 'endgame' && lastPhase !== 'endgame')) return false;
  lastGameSeconds = packet.gameSeconds;
  lastPhase = packet.phase;
  return true;
}).map((record, index) => ({ ...record, packet: { ...record.packet, sequence: index + 1 } }));
if (!replayRecords.length) throw new Error('No monotonic samples in archive');
const roundId = replayRecords[0].packet.matchId;
let replayFramesGzip = null;

let position = 0;
let generation = 0;
let replayTimer = null;
let latest = null;
const timeline = [];
const units = new Map();
const lossBaselines = new Map();
const lossEvents = [];
const subscribers = new Set();
const event = (name, packet) => `id: ${packet.sequence}\nevent: ${name}\ndata: ${JSON.stringify(packet)}\n\n`;
function writeAll(value) {
  for (const response of subscribers) {
    if (response.destroyed || response.writableLength > 128 * 1024) {
      subscribers.delete(response);
      response.destroy();
    } else response.write(value);
  }
}
function history() {
  if (timeline.length <= 600) return timeline;
  const step = Math.ceil((timeline.length - 1) / 599);
  const result = [];
  for (let index = 0; index < timeline.length - 1; index += step) result.push(timeline[index]);
  result.push(timeline.at(-1));
  return result;
}
function collectLossEvents(packet) {
  for (const player of packet.players) {
    if (player.isObserver) continue;
    const previous = lossBaselines.get(player.slot);
    const epoch = Number.isInteger(player.statistics?.currentEpochRaw) ? player.statistics.currentEpochRaw : null;
    const currentTypes = Array.isArray(player.unitTypes)
      ? new Map(player.unitTypes.map(({ type, lost }) => [type, lost])) : null;
    if (previous) {
      const losses = previous.types && currentTypes
        ? [...currentTypes].map(([type, lost]) => ({ type, count: lost - (previous.types.get(type) || 0) }))
          .filter(({ count }) => Number.isInteger(count) && count > 0)
        : [];
      if (losses.length) lossEvents.push({ slot: player.slot, fromSeconds: previous.typeSeconds,
        seconds: packet.gameSeconds, epochBefore: previous.typeEpoch, epochAfter: epoch,
        losses, source: 'native_unit_type_counters' });
      else if (!previous.types && player.deadUnits > previous.deadUnits) {
        lossEvents.push({ slot: player.slot, fromSeconds: previous.seconds,
          seconds: packet.gameSeconds, count: player.deadUnits - previous.deadUnits, source: 'aggregate' });
      }
    }
    lossBaselines.set(player.slot, { deadUnits: player.deadUnits, seconds: packet.gameSeconds,
      types: currentTypes || previous?.types || null,
      typeSeconds: currentTypes ? packet.gameSeconds : previous?.typeSeconds ?? packet.gameSeconds,
      typeEpoch: currentTypes ? epoch : previous?.typeEpoch ?? epoch });
  }
}
function applyRecord({ packet }) {
  const published = { ...packet, publishedAt: new Date().toISOString() };
  collectLossEvents(packet);
  for (const unit of packet.units || []) {
    const old = units.get(unit.id);
    units.set(unit.id, { ...unit, confirmed: (old?.observations || 0) >= 1,
      observations: Math.min(2, (old?.observations || 0) + 1), lastSeenGameSeconds: packet.gameSeconds });
  }
  for (const [id, unit] of units) if (packet.gameSeconds - unit.lastSeenGameSeconds > 90) units.delete(id);
  latest = { ...published, units: [...units.values()].map(({ observations, ...unit }) => unit) };
  timeline.push([packet.sequence, packet.gameSeconds, packet.players.filter((player) => !player.isObserver)
    .map((player) => [player.slot, player.team, player.score, player.statistics?.militaryScore ?? null,
      player.statistics?.economyScore ?? null, player.collected, player.deadUnits,
      player.territoriesClaimed, player.spent])]);
  return published;
}
function advance(run = generation) {
  if (run !== generation) return;
  const published = applyRecord(replayRecords[position]);
  const packet = replayRecords[position].packet;
  writeAll(event('telemetry', published));
  position += 1;
  if (position === replayRecords.length) {
    writeAll(`event: closed\ndata: ${JSON.stringify({ matchId: packet.matchId })}\n\n`);
    return;
  }
  const gap = Date.parse(replayRecords[position].receivedAt) - Date.parse(replayRecords[position - 1].receivedAt);
  replayTimer = setTimeout(() => advance(run), Math.max(0, gap / speed));
}
function restart() {
  generation += 1;
  clearTimeout(replayTimer);
  position = 0;
  latest = null;
  timeline.length = 0;
  units.clear();
  lossBaselines.clear();
  lossEvents.length = 0;
  writeAll('event: reset\ndata: {}\n\n');
  replayTimer = setTimeout(() => advance(generation), 100);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  if (request.method === 'GET' && url.pathname === '/') {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(await readFile(path.join(directory, 'index.html')));
  } else if (request.method === 'POST' && url.pathname === '/api/replay/restart') {
    restart();
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ restarted: true, roundId }));
  } else if (request.method === 'GET' && url.pathname === '/api/replay/frames' && url.searchParams.get('round') === roundId) {
    replayFramesGzip ??= gzipSync(Buffer.from(JSON.stringify({ roundId, frames: replayRecords.map(({ packet, receivedAt }) =>
      ({ ...packet, publishedAt: receivedAt })) })));
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'gzip',
      'Content-Length': replayFramesGzip.length, 'Cache-Control': 'no-store' });
    response.end(replayFramesGzip);
  } else if (request.method === 'GET' && url.pathname === '/api/state' && url.searchParams.get('summary') === '1' && url.searchParams.get('round') === roundId) {
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify({ delayMs: 0, publishedSequence: latest?.sequence || 0,
      latestPublishedAt: latest?.publishedAt || null, phase: latest?.phase || null }));
  } else if (request.method === 'GET' && url.pathname === '/api/unit-names') {
    if (!unitNames) { response.writeHead(404); return response.end(); }
    response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(unitNames));
  } else if (request.method === 'GET' && ['/assets/lobby-hero.png', '/assets/sandbox-surface.png'].includes(url.pathname)) {
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    response.end(await readFile(path.join(directory, 'assets', path.basename(url.pathname))));
  } else if (request.method === 'GET' && url.pathname === '/api/stream' && url.searchParams.get('round') === roundId) {
    response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store', Connection: 'keep-alive' });
    response.write(': connected\n\n');
    if (latest) response.write(event('checkpoint', { ...latest, timelineHistory: history(), lossEvents }));
    if (position === replayRecords.length) response.write(`event: closed\ndata: ${JSON.stringify({ matchId: latest.matchId })}\n\n`);
    else subscribers.add(response);
    response.on('close', () => subscribers.delete(response));
  } else {
    response.writeHead(404);
    response.end();
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(`Archived match replay: http://127.0.0.1:${port}/?mode=live&round=${roundId}&replay=1 (${replayRecords.length} packets from ${sources.length} segment(s), ${speed}x, ${startAt})`);
  if (startAt === 'end') {
    for (const record of replayRecords) applyRecord(record);
    position = replayRecords.length;
  } else advance();
});
