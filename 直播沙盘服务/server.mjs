import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createGzip, gunzipSync, constants as zlibConstants } from 'node:zlib';
import { ReporterElection } from './election.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
let unitNames = null;
try { unitNames = JSON.parse(await readFile(path.join(directory, 'unit-names.zh-CN.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const token = process.env.EE2X_LIVE_TOKEN;
if (!token || token.length < 24) throw new Error('EE2X_LIVE_TOKEN must contain at least 24 characters');
const delayMs = Number(process.env.EE2X_LIVE_DELAY_MS ?? 60_000);
if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 300_000) throw new Error('Invalid EE2X_LIVE_DELAY_MS');
const port = Number(process.env.EE2X_LIVE_PORT ?? 4010);
const host = process.env.EE2X_LIVE_HOST || '127.0.0.1';
const archiveDirectory = process.env.EE2X_LIVE_ARCHIVE_DIR || null;
const maxBody = 256 * 1024;
const resourceNames = ['Food', 'Wood', 'Stone', 'Gold', 'Tin', 'Iron', 'Saltpeter', 'Oil', 'Uranium'];
const statisticKeys = ['gameScore', 'militaryScore', 'economyScore', 'imperialScore', 'totalScore',
  'goldFromTrade', 'techResourceCollected', 'techResourceStolen', 'territoriesConquered',
  'regionPowerUsed', 'veteranUpgradesBought', 'eliteUpgradesBought', 'mouseClicks', 'hotkeysPressed',
  'flagsEarned', 'flagPossessionSeconds', 'flagTechsResearched', 'militaryCrownSeconds',
  'economyCrownSeconds', 'imperialCrownSeconds', 'unitsProduced', 'unitsKilled', 'killedCost',
  'lostCost', 'unitsConverted', 'numHeroes', 'numArmiesFormed', 'numVassals', 'landTradeUnits',
  'seaTradeUnits', 'lastTradeTime', 'alliancesMade', 'alliancesBroken', 'warplansSent',
  'warplansReceived', 'tributeGiven', 'tributeReceived', 'researchedTechs',
  'startingMilitaryTechs', 'startingEconomyTechs', 'startingImperialTechs', 'epochEntries',
  'crownPossessionSeconds', 'timeSpentInFullmap', 'gameTimeLost', 'gameTimeResigned', 'fealtySwornAt',
  'civilianCount', 'militaryCount', 'populationCount', 'buildingCount', 'tradeRouteCount',
  'currentEpochRaw', 'populationUsed', 'unitTributeGiven', 'unitTributeReceived',
  'resourceTributeGiven', 'resourceTributeReceived'];
const maxPending = Math.ceil((delayMs / 1000 + 30) * 2.5);
const archiveSuffix = process.env.EE2X_LIVE_ARCHIVE_SUFFIX || '';
if (archiveSuffix && !/^[a-zA-Z0-9-]{1,32}$/.test(archiveSuffix)) throw new Error('Invalid archive suffix');
const subscribers = new Set();
const electionWindowMs = Number(process.env.EE2X_LIVE_ELECTION_WINDOW_MS ?? 5_000);
if (!Number.isInteger(electionWindowMs) || electionWindowMs < 100 || electionWindowMs > 30_000) throw new Error('Invalid election window');
const election = new ReporterElection({ windowMs: electionWindowMs });
let electionMatchId = null;
let match = null;
let pending = [];
let released = [];
let publicTimeline = [];
let publishedSequence = 0;
let closing = false;
let publicLatest = null;
const publicUnits = new Map();
const lossBaselines = new Map();
let publicLossEvents = [];

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function authorized(request) {
  const supplied = request.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
  const left = Buffer.from(supplied);
  const right = Buffer.from(token);
  return left.length === right.length && timingSafeEqual(left, right);
}

async function readBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBody) throw Object.assign(new Error('Payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  const encoding = request.headers['content-encoding'] || 'identity';
  if (encoding !== 'identity' && encoding !== 'gzip') throw Object.assign(new Error('Unsupported content encoding'), { status: 415 });
  let bytes = Buffer.concat(chunks);
  if (encoding === 'gzip') {
    try { bytes = gunzipSync(bytes, { maxOutputLength: maxBody }); }
    catch (error) { throw Object.assign(new Error('Invalid or oversized gzip payload'), { status: error.code === 'ERR_BUFFER_TOO_LARGE' ? 413 : 400 }); }
  }
  if (bytes.length > maxBody) throw Object.assign(new Error('Payload too large'), { status: 413 });
  try { return JSON.parse(bytes.toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function validNumber(value, minimum = 0) {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum;
}

function normalize(packet) {
  if (packet?.schemaVersion !== 1 || typeof packet.matchId !== 'string' || !/^[a-f0-9]{64}$/.test(packet.matchId)) throw new Error('Invalid match identity');
  if (!Number.isSafeInteger(packet.sequence) || packet.sequence < 1 || !validNumber(packet.gameSeconds)) throw new Error('Invalid sequence or game time');
  if (!/^[A-F0-9]{64}$/.test(packet.executableHash || '') || !['playing', 'endgame'].includes(packet.phase)) throw new Error('Invalid source');
  if ((packet.mapWidth !== undefined || packet.mapHeight !== undefined) &&
      (!Number.isInteger(packet.mapWidth) || !Number.isInteger(packet.mapHeight) ||
       packet.mapWidth < 1 || packet.mapWidth > 4096 || packet.mapHeight < 1 || packet.mapHeight > 4096)) {
    throw new Error('Invalid map dimensions');
  }
  if (!Array.isArray(packet.players) || packet.players.length < 2 || packet.players.length > 10) throw new Error('Invalid players');
  const slots = new Set();
  const players = packet.players.map((player) => {
    if (!Number.isInteger(player.slot) || player.slot < 1 || player.slot > 10 || slots.has(player.slot)) throw new Error('Invalid player slot');
    slots.add(player.slot);
    if (typeof player.name !== 'string' || player.name.length > 80 || !Number.isInteger(player.team)) throw new Error('Invalid player identity');
    for (const value of [player.score, player.deadUnits, player.territoriesClaimed, player.collected, player.spent]) {
      if (!validNumber(value)) throw new Error('Invalid player statistics');
    }
    let resources = null;
    if (player.resources !== undefined) {
      if (!Array.isArray(player.resources) || player.resources.length !== resourceNames.length) throw new Error('Invalid resource detail');
      resources = player.resources.map((item, index) => {
        if (!item || item.name !== resourceNames[index] ||
            ![item.collected, item.spent, item.bought, item.sold].every((value) => validNumber(value)) ||
            (item.remaining !== undefined && item.remaining !== null && !validNumber(item.remaining))) {
          throw new Error('Invalid resource detail');
        }
        return { name: resourceNames[index], collected: item.collected, spent: item.spent,
          bought: item.bought, sold: item.sold, remaining: item.remaining ?? null };
      });
    }
    let statistics = null;
    if (player.statistics !== undefined) {
      if (!player.statistics || typeof player.statistics !== 'object' || Array.isArray(player.statistics)) throw new Error('Invalid extended statistics');
      statistics = {};
      for (const key of statisticKeys) {
        if (player.statistics[key] === undefined) continue;
        if (!validNumber(player.statistics[key]) &&
            !(player.statistics[key] === -1 && (key === 'lastTradeTime' || key === 'fealtySwornAt'))) {
          throw new Error('Invalid extended statistics');
        }
        statistics[key] = player.statistics[key];
      }
    }
    let unitTypes = null;
    if (player.unitTypes !== undefined) {
      if (!Array.isArray(player.unitTypes) || player.unitTypes.length > 128) throw new Error('Invalid unit type statistics');
      unitTypes = player.unitTypes.map((item) => {
        if (!item || typeof item.type !== 'string' || item.type.length < 1 || item.type.length > 80 ||
            ![item.produced, item.lost, item.killedCost, item.lostCost].every((value) => validNumber(value)) ||
            (item.killed !== undefined && !validNumber(item.killed)) ||
            (item.converted !== undefined && !validNumber(item.converted))) {
          throw new Error('Invalid unit type statistics');
        }
        return { type: item.type, produced: item.produced, lost: item.lost,
          killed: validNumber(item.killed) ? item.killed : null,
          converted: validNumber(item.converted) ? item.converted : null,
          killedCost: item.killedCost, lostCost: item.lostCost };
      });
    }
    let historyCounts = null;
    if (player.historyCounts !== undefined) {
      if (!Array.isArray(player.historyCounts) || player.historyCounts.length < 2 || player.historyCounts.length > 96) {
        throw new Error('Invalid native count history');
      }
      let previousTime = -1;
      historyCounts = player.historyCounts.map((row) => {
        if (!Array.isArray(row) || row.length !== 6 || !row.every((value) => validNumber(value)) ||
            row[0] < previousTime || row[0] > packet.gameSeconds + 10 ||
            !row.slice(1).every((value) => Number.isInteger(value) && value <= 100000) ||
            row[3] !== row[1] + row[2]) throw new Error('Invalid native count history');
        previousTime = row[0];
        return row;
      });
    }
    return { slot: player.slot, name: player.name, team: player.team, isObserver: player.isObserver === true,
      civilizationRaw: Number.isInteger(player.civilizationRaw) ? player.civilizationRaw : null,
      score: player.score, deadUnits: player.deadUnits, territoriesClaimed: player.territoriesClaimed,
      collected: player.collected, spent: player.spent, defeated: player.defeated === true,
      resources, statistics, unitTypes, historyCounts };
  });
  if (!players.some((player) => !player.isObserver)) throw new Error('No competitors');
  const units = [];
  if (packet.units !== undefined) {
    if (!Array.isArray(packet.units) || packet.units.length > 120) throw new Error('Invalid units');
    const ids = new Set();
    for (const unit of packet.units) {
      if (!Number.isSafeInteger(unit.id) || unit.id < 0 || ids.has(unit.id) || !slots.has(unit.ownerSlot) ||
          !validNumber(unit.x, -10000) || !validNumber(unit.y, -10000) || Math.abs(unit.x) > 10000 || Math.abs(unit.y) > 10000 ||
          typeof unit.type !== 'string' || unit.type.length > 80) throw new Error('Invalid unit');
      ids.add(unit.id);
      if (unit.health !== null && unit.health !== undefined && (!validNumber(unit.health) || unit.health > 1)) throw new Error('Invalid unit health');
      units.push({ id: unit.id, ownerSlot: unit.ownerSlot, type: unit.type, x: unit.x, y: unit.y,
        health: unit.health ?? null });
    }
  }
  return { schemaVersion: 1, matchId: packet.matchId, sequence: packet.sequence, gameSeconds: packet.gameSeconds,
    phase: packet.phase, executableHash: packet.executableHash, players, units,
    mapWidth: packet.mapWidth ?? null, mapHeight: packet.mapHeight ?? null,
    unitCoverage: units.length ? 'partial' : 'none' };
}

function compactTimelineHistory() {
  // Keep checkpoint size bounded as the number of participants grows.
  const playerCount = publicTimeline.at(-1)?.[2]?.length || 2;
  const limit = Math.min(600, Math.max(120, Math.floor(1200 / Math.max(2, playerCount))));
  if (publicTimeline.length <= limit) return publicTimeline;
  const step = Math.ceil((publicTimeline.length - 1) / (limit - 1));
  const points = [];
  for (let index = 0; index < publicTimeline.length - 1; index += step) points.push(publicTimeline[index]);
  points.push(publicTimeline.at(-1));
  return points;
}

function timelineEntry(packet) {
  return [packet.sequence, packet.gameSeconds,
    packet.players.filter((player) => !player.isObserver).map((player) => [player.slot, player.team, player.score,
      player.statistics?.militaryScore ?? null, player.statistics?.economyScore ?? null,
      player.collected, player.deadUnits, player.territoriesClaimed, player.spent])];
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
      if (losses.length) publicLossEvents.push({ slot: player.slot, fromSeconds: previous.typeSeconds,
        seconds: packet.gameSeconds, epochBefore: previous.typeEpoch, epochAfter: epoch,
        losses, source: 'native_unit_type_counters' });
      else if (!previous.types && player.deadUnits > previous.deadUnits) {
        publicLossEvents.push({ slot: player.slot, fromSeconds: previous.seconds,
          seconds: packet.gameSeconds, count: player.deadUnits - previous.deadUnits, source: 'aggregate' });
      }
    }
    lossBaselines.set(player.slot, { deadUnits: player.deadUnits, seconds: packet.gameSeconds,
      types: currentTypes || previous?.types || null,
      typeSeconds: currentTypes ? packet.gameSeconds : previous?.typeSeconds ?? packet.gameSeconds,
      typeEpoch: currentTypes ? epoch : previous?.typeEpoch ?? epoch });
  }
  if (publicLossEvents.length > 200) publicLossEvents = publicLossEvents.slice(-200);
}

function dropSubscriber(subscriber) {
  subscribers.delete(subscriber);
  subscriber.gzip?.destroy();
  subscriber.response.destroy();
}

function sendSubscriber(subscriber, payload) {
  if (subscriber.response.destroyed || subscriber.response.writableLength > 128 * 1024 ||
      subscriber.stream.writableLength > 128 * 1024) {
    dropSubscriber(subscriber);
    return;
  }
  // write(false) means Node buffered a full chunk; it does not mean the client failed.
  // A normal 120-unit checkpoint can exceed the stream high-water mark.
  subscriber.stream.write(payload);
  subscriber.gzip?.flush(zlibConstants.Z_SYNC_FLUSH);
  if (subscriber.response.writableLength > 128 * 1024 || subscriber.stream.writableLength > 128 * 1024) {
    dropSubscriber(subscriber);
  }
}

function broadcast(payload) {
  for (const subscriber of subscribers) sendSubscriber(subscriber, payload);
}

function emit(packet) {
  broadcast(`id: ${packet.sequence}\nevent: telemetry\ndata: ${JSON.stringify(packet)}\n\n`);
}

function publish(now = Date.now()) {
  while (pending.length && pending[0].receivedAtMs + delayMs <= now) {
    const entry = pending.shift();
    const packet = { ...entry.packet, publishedAt: new Date(now).toISOString() };
    publishedSequence = packet.sequence;
    for (const unit of packet.units) {
      const old = publicUnits.get(unit.id);
      publicUnits.set(unit.id, { ...unit, confirmed: (old?.observations || 0) >= 1,
        observations: Math.min(2, (old?.observations || 0) + 1), lastSeenGameSeconds: packet.gameSeconds });
    }
    for (const [id, unit] of publicUnits) {
      if (packet.gameSeconds - unit.lastSeenGameSeconds > 90) publicUnits.delete(id);
    }
    publicLatest = { ...packet, units: [...publicUnits.values()].map(({ observations, ...unit }) => unit) };
    released.push(packet);
    while (released.length > 180) released.shift();
    publicTimeline.push(timelineEntry(packet));
    while (publicTimeline.length > 3600) publicTimeline.shift();
    collectLossEvents(packet);
    emit(packet);
  }
  if (closing && pending.length === 0 && match) {
    const payload = `event: closed\ndata: ${JSON.stringify({ matchId: match.id })}\n\n`;
    broadcast(payload);
    election.close(match.id);
    electionMatchId = null;
    match = null;
    closing = false;
  }
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    if (request.method === 'GET' && url.pathname === '/api/election/challenge') {
      if (!authorized(request)) return json(response, 401, { error: 'Unauthorized' });
      const matchId = url.searchParams.get('matchId');
      if (closing || (match && match.id !== matchId) || (electionMatchId && electionMatchId !== matchId)) {
        return json(response, 409, { error: 'Another match is active' });
      }
      const challenge = election.challenge(matchId, url.searchParams.get('rosterHash'), url.searchParams.get('candidateId'));
      electionMatchId = matchId;
      return json(response, 200, challenge);
    }
    if (request.method === 'POST' && url.pathname === '/api/election/join') {
      if (!authorized(request)) return json(response, 401, { error: 'Unauthorized' });
      const body = await readBody(request);
      if (closing || (match && match.id !== body.matchId) || electionMatchId !== body.matchId) {
        return json(response, 409, { error: 'Another match is active' });
      }
      return json(response, 200, election.join(body, (match?.sequence || 0) + 1));
    }
    if (request.method === 'POST' && url.pathname === '/api/ingest') {
      if (!authorized(request)) return json(response, 401, { error: 'Unauthorized' });
      const body = await readBody(request);
      const packet = normalize(body);
      if (!election.authorized(packet.matchId, body.candidateId, body.electionTerm, body.leaseId)) {
        return json(response, 403, { error: 'Reporter lease is missing or expired' });
      }
      if (closing) return json(response, 409, { error: 'Match is closing' });
      if (match && match.id !== packet.matchId) return json(response, 409, { error: 'Another match is active' });
      if (!match) {
        if (packet.sequence !== 1) return json(response, 409, { error: 'First sequence must be 1' });
        match = { id: packet.matchId, sequence: 0, lastGameSeconds: -1, receivedAt: null };
        pending = [];
        released = [];
        publicTimeline = [];
        publishedSequence = 0;
        publicLatest = null;
        publicUnits.clear();
        lossBaselines.clear();
        publicLossEvents = [];
      }
      if (packet.sequence <= match.sequence) return json(response, 200, { accepted: true, duplicate: true, sequence: match.sequence });
      if (packet.sequence !== match.sequence + 1 || packet.gameSeconds < match.lastGameSeconds) return json(response, 409, { error: 'Out-of-order telemetry' });
      if (pending.length >= maxPending) return json(response, 429, { error: 'Private delay buffer is full' });
      const receivedAtMs = Date.now();
      if (archiveDirectory) {
        await mkdir(archiveDirectory, { recursive: true });
        await appendFile(path.join(archiveDirectory, `${packet.matchId}${archiveSuffix ? `-${archiveSuffix}` : ''}.jsonl`),
          `${JSON.stringify({ receivedAt: new Date(receivedAtMs).toISOString(), packet })}\n`, 'utf8');
      }
      pending.push({ receivedAtMs, packet });
      match.sequence = packet.sequence;
      match.lastGameSeconds = packet.gameSeconds;
      match.receivedAt = new Date(receivedAtMs).toISOString();
      election.recordIngest(packet.matchId);
      publish(receivedAtMs);
      return json(response, 202, { accepted: true, sequence: packet.sequence });
    }
    if (request.method === 'POST' && url.pathname === '/api/close') {
      if (!authorized(request)) return json(response, 401, { error: 'Unauthorized' });
      const body = await readBody(request);
      if (!match || body.matchId !== match.id) return json(response, 409, { error: 'Match mismatch' });
      if (!election.authorized(body.matchId, body.candidateId, body.electionTerm, body.leaseId)) {
        return json(response, 403, { error: 'Reporter lease is missing or expired' });
      }
      closing = true;
      publish();
      return json(response, 202, { closing: true });
    }
    if (request.method === 'GET' && url.pathname === '/api/state') {
      publish();
      if (url.searchParams.get('summary') === '1') {
        return json(response, 200, { delayMs, publishedSequence,
          latestPublishedAt: publicLatest?.publishedAt || null,
          phase: publicLatest?.phase || null });
      }
      if (!authorized(request)) return json(response, 401, { error: 'Unauthorized' });
      return json(response, 200, { delayMs, active: Boolean(match), closing, latest: publicLatest,
        publishedSequence, latestReceivedAt: match?.receivedAt || null, bufferedCount: pending.length,
        reporter: election.status(match?.id || electionMatchId) });
    }
    if (request.method === 'GET' && url.pathname === '/api/unit-names') {
      if (!unitNames) return json(response, 404, { error: 'Unit names unavailable' });
      return json(response, 200, unitNames);
    }
    if (request.method === 'GET' && url.pathname === '/api/stream') {
      publish();
      const encoding = String(request.headers['accept-encoding'] || '');
      const acceptsGzip = /\bgzip\b/i.test(encoding) && !/\bgzip\s*;\s*q=0(?:\.0+)?(?:,|$)/i.test(encoding);
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store',
        Connection: 'keep-alive', 'X-Accel-Buffering': 'no', Vary: 'Accept-Encoding',
        ...(acceptsGzip ? { 'Content-Encoding': 'gzip' } : {}) });
      const gzip = acceptsGzip ? createGzip({ level: 1, windowBits: 14, memLevel: 7 }) : null;
      const subscriber = { response, gzip, stream: gzip || response };
      if (gzip) { gzip.on('error', () => dropSubscriber(subscriber)); gzip.pipe(response); }
      response.on('close', () => { subscribers.delete(subscriber); gzip?.destroy(); });
      sendSubscriber(subscriber, ': connected\n\n');
      const lastId = Number(request.headers['last-event-id'] || url.searchParams.get('after') || 0);
      const replay = released.filter((item) => item.sequence > lastId);
      const replayBytes = replay.reduce((size, item) => size + Buffer.byteLength(JSON.stringify(item)) + 48, 0);
      if (!Number.isSafeInteger(lastId) || lastId <= 0 || lastId > publishedSequence ||
          (released.length && lastId < released[0].sequence - 1) || replay.length > 8 || replayBytes > 64 * 1024) {
        if (publicLatest) sendSubscriber(subscriber, `id: ${publicLatest.sequence}\nevent: checkpoint\ndata: ${JSON.stringify({ ...publicLatest, timelineHistory: compactTimelineHistory(), lossEvents: publicLossEvents })}\n\n`);
      } else {
        for (const packet of replay) {
          if (response.destroyed) break;
          sendSubscriber(subscriber, `id: ${packet.sequence}\nevent: telemetry\ndata: ${JSON.stringify(packet)}\n\n`);
        }
      }
      if (!response.destroyed) subscribers.add(subscriber);
      return;
    }
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/DOC/战况直播沙盘UI原型.html')) {
      const html = await readFile(path.join(directory, 'index.html'));
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return response.end(html);
    }
    return json(response, 404, { error: 'Not found' });
  } catch (error) {
    return json(response, error.status || 400, { error: error.message });
  }
});

let lastHeartbeat = 0;
const timer = setInterval(() => {
  if (!match && electionMatchId && election.idle(electionMatchId, 30_000)) {
    election.close(electionMatchId);
    electionMatchId = null;
  }
  if (match && !closing && match.receivedAt && Date.now() - Date.parse(match.receivedAt) > 30_000 &&
      !election.status(match.id)?.leaderActive) closing = true;
  publish();
  if (Date.now() - lastHeartbeat >= 15_000) {
    broadcast(': heartbeat\n\n');
    lastHeartbeat = Date.now();
  }
}, 1000);
server.on('close', () => clearInterval(timer));
server.listen(port, host, () => console.log(`EE2X telemetry live service: http://${host}:${port}/`));
