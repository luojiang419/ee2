import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrotliDecompress, createGzip, gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import ticketModule from './live-ticket.cjs';
import { IsolatedTelemetryStore } from './isolated-store.mjs';
import { normalize } from './telemetry-schema.mjs';

const { verifyLiveTicket } = ticketModule;
const directory = path.dirname(fileURLToPath(import.meta.url));
const secret = process.env.EE2X_LIVE_SIGNING_KEY;
if (!/^[a-f0-9]{64}$/i.test(secret || '')) throw new Error('Live signing key is unavailable');
const dbPath = process.env.EE2X_LIVE_DB_PATH;
if (!dbPath) throw new Error('EE2X_LIVE_DB_PATH is required');
const port = Number(process.env.EE2X_LIVE_PORT || 4012);
const host = process.env.EE2X_LIVE_HOST || '127.0.0.1';
const delayMs = Number(process.env.EE2X_LIVE_DELAY_MS || 60_000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
const store = new IsolatedTelemetryStore(dbPath, { delayMs });
const subscribers = new Map();
const ID = /^[a-f0-9]{64}$/;
const maxBody = 256 * 1024;

function json(response, code, body) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

async function bodyJson(request) {
  let length = 0;
  const chunks = [];
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBody) throw Object.assign(new Error('Payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  const encoding = request.headers['content-encoding'] || 'identity';
  if (!['identity', 'gzip'].includes(encoding)) throw Object.assign(new Error('Unsupported encoding'), { status: 415 });
  let raw = Buffer.concat(chunks);
  if (encoding === 'gzip') {
    try { raw = gunzipSync(raw, { maxOutputLength: maxBody }); }
    catch { throw Object.assign(new Error('Invalid or oversized gzip'), { status: 413 }); }
  }
  if (raw.length > maxBody) throw Object.assign(new Error('Payload too large'), { status: 413 });
  try { return JSON.parse(raw.toString('utf8')); }
  catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

function identity(request) {
  const value = request.headers.authorization?.replace(/^Bearer\s+/i, '') || '';
  return verifyLiveTicket(value, secret);
}

function timelineEntry(packet) {
  return [packet.sequence, packet.gameSeconds,
    packet.players.filter(player => !player.isObserver).map(player => [player.slot, player.team, player.score,
      player.statistics?.militaryScore ?? null, player.statistics?.economyScore ?? null,
      player.collected, player.deadUnits, player.territoriesClaimed, player.spent,
      player.statistics?.civilianCount ?? null, player.statistics?.militaryCount ?? null,
      player.statistics?.populationCount ?? null, player.statistics?.buildingCount ?? null,
      player.statistics?.tradeRouteCount ?? null])];
}

function lossEventsFromPackets(packets) {
  const baselines = new Map();
  const events = [];
  for (const packet of packets) {
    for (const player of packet.players) {
      if (player.isObserver) continue;
      const previous = baselines.get(player.slot);
      const epoch = Number.isInteger(player.statistics?.currentEpochRaw) ? player.statistics.currentEpochRaw : null;
      const currentTypes = Array.isArray(player.unitTypes)
        ? new Map(player.unitTypes.map(({ type, lost }) => [type, lost])) : null;
      if (previous) {
        const losses = previous.types && currentTypes
          ? [...currentTypes].map(([type, lost]) => ({ type, count: lost - (previous.types.get(type) || 0) }))
            .filter(({ count }) => Number.isInteger(count) && count > 0)
          : [];
        if (losses.length) events.push({ slot: player.slot, fromSeconds: previous.typeSeconds,
          seconds: packet.gameSeconds, epochBefore: previous.typeEpoch, epochAfter: epoch,
          losses, source: 'native_unit_type_counters' });
        else if (!previous.types && player.deadUnits > previous.deadUnits) {
          events.push({ slot: player.slot, fromSeconds: previous.seconds, seconds: packet.gameSeconds,
            count: player.deadUnits - previous.deadUnits, source: 'aggregate' });
        }
      }
      baselines.set(player.slot, { deadUnits: player.deadUnits, seconds: packet.gameSeconds,
        types: currentTypes || previous?.types || null,
        typeSeconds: currentTypes ? packet.gameSeconds : previous?.typeSeconds ?? packet.gameSeconds,
        typeEpoch: currentTypes ? epoch : previous?.typeEpoch ?? epoch });
    }
  }
  return events.slice(-200);
}

function emit(roundId, message) {
  const listeners = subscribers.get(roundId);
  if (!listeners) return;
  for (const response of listeners) {
    if (response.destroyed || response.writableLength > 128 * 1024) {
      listeners.delete(response);
      response.destroy();
    } else response.write(message);
  }
  if (!listeners.size) subscribers.delete(roundId);
}

function closeRoundStream(roundId) {
  const listeners = subscribers.get(roundId);
  if (!listeners) return;
  const message = `event: closed\ndata: ${JSON.stringify({ roundId })}\n\n`;
  for (const response of listeners) { if (!response.destroyed) response.end(message); }
  subscribers.delete(roundId);
}

const queuedArchives = new Set();
let archiveTail = Promise.resolve();
function queueArchive(roundId) {
  if (queuedArchives.has(roundId)) return;
  queuedArchives.add(roundId);
  archiveTail = archiveTail.then(async () => {
    try {
      if (await store.archivePublicRound(roundId)) { closeRoundStream(roundId); store.reclaimSpace(); }
    } catch (error) { console.error(`History archive ${roundId}: ${error.message}`); }
    finally { queuedArchives.delete(roundId); }
  });
}

function release() {
  const completed = new Set();
  for (let batch = 0; batch < 10; batch++) {
    const rows = store.releaseDue(Date.now(), 100);
    for (const { roundId, packet, publishedAt } of rows) {
      emit(roundId, `id: ${packet.sequence}\nevent: telemetry\ndata: ${JSON.stringify({ ...packet, publishedAt })}\n\n`);
      if (packet.phase === 'endgame') completed.add(roundId);
    }
    if (rows.length < 100) break;
  }
  for (const roundId of completed) queueArchive(roundId);
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    if (request.method === 'GET' && url.pathname === '/health') return json(response, 200, { healthy: true });
    if (request.method === 'POST' && url.pathname === '/api/ingest') {
      const claim = identity(request);
      if (!claim) return json(response, 401, { error: 'Unauthorized' });
      const incoming = await bodyJson(request);
      const packet = normalize(incoming);
      if (packet.matchId !== claim.roundId || packet.executableHash !== claim.exeHash ||
          !packet.players.some(player => player.slot === claim.localSlot &&
            player.name.normalize('NFKC') === claim.gameName.normalize('NFKC'))) {
        return json(response, 403, { error: 'Telemetry does not match authorized identity' });
      }
      let ack;
      try { ack = store.ingest(packet); }
      catch (error) { return json(response, error.message === 'Private buffer full' ? 429 : 409, { error: error.message }); }
      release();
      return json(response, ack.duplicate ? 200 : 202, { accepted: true, ...ack });
    }
    if (request.method === 'POST' && url.pathname === '/api/close') {
      const claim = identity(request);
      if (!claim) return json(response, 401, { error: 'Unauthorized' });
      store.closeRound(claim.roundId);
      return json(response, 202, { closing: true, roundId: claim.roundId });
    }
    if (request.method === 'GET' && url.pathname === '/api/next-sequence') {
      const claim = identity(request);
      if (!claim) return json(response, 401, { error: 'Unauthorized' });
      return json(response, 200, store.nextSequence(claim.roundId));
    }
    if (request.method === 'GET' && url.pathname === '/api/rounds') {
      release();
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 20;
      const status = url.searchParams.get('status') || 'all';
      if (!Number.isInteger(limit) || limit < 1 || limit > 50 || !['all','updating','stale','ended'].includes(status))
        return json(response, 400, { error: 'Invalid directory query' });
      let cursor = null;
      if (url.searchParams.has('cursor')) {
        try { cursor = JSON.parse(Buffer.from(url.searchParams.get('cursor'), 'base64url').toString()); }
        catch { return json(response, 400, { error: 'Invalid cursor' }); }
        if (!Number.isSafeInteger(cursor?.publishedAtMs) || cursor.publishedAtMs < 0 || !ID.test(cursor?.roundId || ''))
          return json(response, 400, { error: 'Invalid cursor' });
      }
      const now = Date.now();
      const visible = [];
      let scan = cursor;
      while (visible.length <= limit) {
        const batch = store.publicRounds(50, scan, now);
        visible.push(...batch.filter(row =>
          (row.status !== 'ended' || now - row.publishedAtMs <= 86_400_000) &&
          (status === 'all' || row.status === status)));
        if (batch.length < 50) break;
        const last = batch.at(-1);
        scan = { publishedAtMs: last.publishedAtMs, roundId: last.roundId };
      }
      const rounds = visible.slice(0, limit).map(({ publishedAtMs, ...row }) =>
        ({ ...row, publishedAt: row.latestPublishedAt }));
      const next = visible.length > limit ? visible[limit - 1] : null;
      const body = { rounds, counts: store.publicRoundCounts(now), nextCursor: next ? Buffer.from(JSON.stringify({
        publishedAtMs: next.publishedAtMs, roundId: next.roundId })).toString('base64url') : null };
      const payload = JSON.stringify(body);
      const etag = `"${createHash('sha256').update(payload).digest('hex')}"`;
      if (request.headers['if-none-match'] === etag) { response.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return response.end(); }
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag });
      return response.end(payload);
    }
    if (request.method === 'GET' && url.pathname === '/api/history') {
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 12;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return json(response, 400, { error: 'Invalid history limit' });
      let cursor = null;
      if (url.searchParams.has('cursor')) {
        try { cursor = JSON.parse(Buffer.from(url.searchParams.get('cursor'), 'base64url').toString()); }
        catch { return json(response, 400, { error: 'Invalid history cursor' }); }
        if (!Number.isSafeInteger(cursor?.publishedAtMs) || cursor.publishedAtMs < 0 || !ID.test(cursor?.roundId || ''))
          return json(response, 400, { error: 'Invalid history cursor' });
      }
      const found = store.historyArchives(limit + 1, cursor);
      const rounds = found.slice(0, limit).map(({ publishedAtMs, ...row }) => row);
      const next = found.length > limit ? found[limit - 1] : null;
      const payload = JSON.stringify({ rounds, nextCursor: next ? Buffer.from(JSON.stringify({
        publishedAtMs: next.publishedAtMs, roundId: next.roundId })).toString('base64url') : null });
      const etag = `"${createHash('sha256').update(payload).digest('hex')}"`;
      if (request.headers['if-none-match'] === etag) { response.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return response.end(); }
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag });
      return response.end(payload);
    }
    const requested = url.searchParams.get('round');
    if (requested && !ID.test(requested)) return json(response, 400, { error: 'Invalid round' });
    const roundId = requested;
    if (request.method === 'GET' && url.pathname === '/api/playback/frames') {
      release();
      if (!roundId || !store.hasPublicRound(roundId)) return json(response, 404, { error: 'Round is not public' });
      const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : 0;
      const limit = url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : 180;
      if (!Number.isSafeInteger(after) || after < 0 || !Number.isInteger(limit) || limit < 1 || limit > 180) {
        return json(response, 400, { error: 'Invalid playback query' });
      }
      const frames = store.publicState(roundId, after, limit);
      const publishedSequence = store.latestPublicState(roundId, 1).at(-1)?.sequence || 0;
      const lastSequence = frames.at(-1)?.sequence || after;
      const nextAfter = lastSequence < publishedSequence ? lastSequence : null;
      const payload = JSON.stringify({ schemaVersion: 'ee2x-public-window-v1', roundId,
        publishedSequence, nextAfter, frames });
      if (/(?:^|,)\s*gzip(?:\s*;|\s*,|\s*$)/i.test(request.headers['accept-encoding'] || '')) {
        const compressed = gzipSync(payload, { level: 6 });
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
          'Content-Encoding': 'gzip', 'Content-Length': compressed.length,
          'Cache-Control': 'no-store', Vary: 'Accept-Encoding' });
        return response.end(compressed);
      }
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store', Vary: 'Accept-Encoding' });
      return response.end(payload);
    }
    if (request.method === 'GET' && url.pathname === '/api/replay/frames') {
      let archive = roundId ? store.historyArchive(roundId) : null;
      if (!archive) return json(response, 404, { error: 'Replay is not public' });
      const archiveEncoding = url.searchParams.get('encoding');
      if (archiveEncoding && !['br', 'gzip'].includes(archiveEncoding))
        return json(response, 400, { error: 'Invalid archive encoding' });
      const etag = `"${archive.sha256}"`;
      if (request.headers['if-none-match'] === etag) { response.writeHead(304, { ETag: etag,
        'Cache-Control': 'public, max-age=86400', Vary: 'Accept-Encoding' }); return response.end(); }
      if (archiveEncoding === 'br') {
        response.writeHead(200, { 'Content-Type': 'application/octet-stream',
          'Content-Length': archive.compressedBytes, 'X-Archive-Encoding': 'brotli',
          'Cache-Control': 'public, max-age=86400', ETag: etag });
        return response.end(archive.compressed);
      }
      if (archiveEncoding === 'gzip') {
        archive = await store.ensureGzipArchive(roundId);
        response.writeHead(200, { 'Content-Type': 'application/octet-stream',
          'Content-Length': archive.gzipBytes, 'X-Archive-Encoding': 'gzip',
          'Cache-Control': 'public, max-age=86400', ETag: etag });
        return response.end(archive.gzip);
      }
      const compressed = /(?:^|,)\s*br(?:\s*;|\s*,|\s*$)/i.test(request.headers['accept-encoding'] || '');
      if (compressed) {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': 'br',
          'Content-Length': archive.compressedBytes, 'Cache-Control': 'public, max-age=86400',
          Vary: 'Accept-Encoding', ETag: etag });
        return response.end(archive.compressed);
      }
      const gzip = /(?:^|,)\s*gzip(?:\s*;|\s*,|\s*$)/i.test(request.headers['accept-encoding'] || '');
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8',
        ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
        'Cache-Control': 'public, max-age=86400', Vary: 'Accept-Encoding', ETag: etag });
      const streams = [Readable.from([archive.compressed]), createBrotliDecompress()];
      if (gzip) streams.push(createGzip({ level: 6 }));
      streams.push(response);
      await pipeline(streams);
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/state') {
      release();
      if (!roundId || !store.hasPublicRound(roundId)) return json(response, 404, { error: 'Round is not public' });
      const publicRows = store.latestPublicState(roundId, 1);
      const latest = publicRows.at(-1) || null;
      const status = latest?.phase === 'endgame' ? 'ended' : latest &&
        Date.now() - Date.parse(latest.publishedAt) <= 20_000 ? 'updating' : 'stale';
      return json(response, 200, { roundId, delayMs, publishedSequence: latest?.sequence || 0,
        latestPublishedAt: latest?.publishedAt || null, phase: latest?.phase || null,
        status, archived: store.hasHistoryArchive(roundId),
        ...(url.searchParams.get('summary') === '1' ? {} : { latest }) });
    }
    if (request.method === 'GET' && url.pathname === '/api/stream') {
      release();
      if (!roundId || !store.hasPublicRound(roundId)) return json(response, 404, { error: 'Round is not public' });
      const after = url.searchParams.has('after') ? Number(url.searchParams.get('after')) : 0;
      if (!Number.isSafeInteger(after) || after < 0) return json(response, 400, { error: 'Invalid stream cursor' });
      response.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      response.write(': connected\n\n');
      if (roundId) {
        const publicRows = store.latestPublicState(roundId, 180);
        const latest = publicRows.at(-1);
        if (after > 0) {
          const missed = store.publicState(roundId, after, 180);
          if (latest && missed.length && missed.at(-1).sequence < latest.sequence) {
            response.write(`id: ${latest.sequence}\nevent: checkpoint\ndata: ${JSON.stringify({
              ...latest, timelineHistory: publicRows.map(timelineEntry),
              lossEvents: lossEventsFromPackets(publicRows) })}\n\n`);
          } else for (const packet of missed) response.write(`id: ${packet.sequence}\nevent: telemetry\ndata: ${JSON.stringify(packet)}\n\n`);
        } else if (latest) response.write(`id: ${latest.sequence}\nevent: checkpoint\ndata: ${JSON.stringify({
          ...latest, timelineHistory: publicRows.map(timelineEntry),
          lossEvents: lossEventsFromPackets(publicRows) })}\n\n`);
        if (store.hasHistoryArchive(roundId)) {
          response.write(`event: closed\ndata: ${JSON.stringify({ roundId })}\n\n`);
          return response.end();
        }
        const listeners = subscribers.get(roundId) || new Set();
        listeners.add(response);
        subscribers.set(roundId, listeners);
        response.on('close', () => { listeners.delete(response); if (!listeners.size) subscribers.delete(roundId); });
      }
      return;
    }
    if (request.method === 'GET' && url.pathname === '/api/unit-names') {
      const content = await readFile(path.join(directory, 'unit-names.zh-CN.json'));
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
      return response.end(content);
    }
    if (request.method === 'GET' && ['/assets/lobby-hero.png', '/assets/sandbox-surface.png'].includes(url.pathname)) {
      const content = await readFile(path.join(directory, 'assets', path.basename(url.pathname)));
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return response.end(content);
    }
    if (request.method === 'GET' && url.pathname === '/') {
      const mode = url.searchParams.get('mode');
      if (mode === 'live' && requested && !url.searchParams.has('replay') && store.hasHistoryArchive(requested)) {
        url.searchParams.set('replay', '1');
        url.searchParams.set('source', 'history');
        response.writeHead(302, { Location: `${url.pathname}${url.search}`, 'Cache-Control': 'no-store' });
        return response.end();
      }
      const filename = mode === 'demo' || mode === 'live' && requested ? 'index.html' : 'lobby.html';
      const content = await readFile(path.join(directory, filename));
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      return response.end(content);
    }
    return json(response, 404, { error: 'Not found' });
  } catch (error) {
    if (!response.headersSent) json(response, error.status || 400, { error: error.message });
    else response.destroy();
  }
});

let lastArchiveSweep = 0;
const timer = setInterval(() => {
  release();
  if (Date.now() - lastArchiveSweep > 60_000) {
    lastArchiveSweep = Date.now();
    for (const roundId of store.publicEndgamesToArchive(1)) queueArchive(roundId);
  }
  for (const [roundId] of subscribers) emit(roundId, ': heartbeat\n\n');
}, 1000);
server.listen(port, host, () => console.log(`Isolated live service listening on ${host}:${port}`));
function stop() {
  clearInterval(timer);
  for (const listeners of subscribers.values()) for (const response of listeners) response.destroy();
  server.close(async () => { await archiveTail; store.close(); });
}
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
