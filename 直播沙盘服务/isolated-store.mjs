import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { brotliDecompressSync, createBrotliCompress, createBrotliDecompress, createGzip, createGunzip,
  constants as zlibConstants } from 'node:zlib';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const ID = /^[a-f0-9]{64}$/;

async function collectPipeline(source, ...transforms) {
  const chunks = [];
  await pipeline(source, ...transforms, new Writable({
    write(chunk, _encoding, callback) { chunks.push(Buffer.from(chunk)); callback(); }
  }));
  return Buffer.concat(chunks);
}

export class IsolatedTelemetryStore {
  constructor(filename, { delayMs = 60_000, maxPendingPerRound = 300 } = {}) {
    if (!Number.isInteger(delayMs) || delayMs < 0 || delayMs > 300_000) throw new Error('Invalid delay');
    this.delayMs = delayMs;
    this.maxPendingPerRound = maxPendingPerRound;
    this.db = new DatabaseSync(filename);
    this.db.exec(`PRAGMA auto_vacuum=INCREMENTAL; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS rounds (
        round_id TEXT PRIMARY KEY,
        roster_hash TEXT,
        last_sequence INTEGER NOT NULL,
        last_game_seconds REAL NOT NULL,
        closed_at_ms INTEGER,
        created_at_ms INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS frames (
        round_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        game_seconds REAL NOT NULL,
        payload_hash TEXT NOT NULL,
        packet_json TEXT NOT NULL,
        received_at_ms INTEGER NOT NULL,
        published_at_ms INTEGER,
        PRIMARY KEY(round_id, sequence),
        FOREIGN KEY(round_id) REFERENCES rounds(round_id)
      );
      CREATE INDEX IF NOT EXISTS idx_frames_due ON frames(published_at_ms, received_at_ms);
      CREATE INDEX IF NOT EXISTS idx_frames_public ON frames(round_id, published_at_ms, sequence);`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS public_rounds (
      round_id TEXT PRIMARY KEY, published_sequence INTEGER NOT NULL,
      first_published_at_ms INTEGER NOT NULL, latest_published_at_ms INTEGER NOT NULL,
      phase TEXT NOT NULL, game_seconds REAL NOT NULL, players_json TEXT NOT NULL,
      participant_count INTEGER NOT NULL, observer_count INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_public_rounds_latest ON public_rounds(latest_published_at_ms DESC, round_id DESC);`);
    this.db.exec(`CREATE TABLE IF NOT EXISTS history_archives (
      round_id TEXT PRIMARY KEY REFERENCES rounds(round_id),
      published_sequence INTEGER NOT NULL,
      archived_at_ms INTEGER NOT NULL,
      latest_published_at_ms INTEGER NOT NULL,
      raw_bytes INTEGER NOT NULL,
      compressed_bytes INTEGER NOT NULL,
      payload_sha256 TEXT NOT NULL,
      last_packet_json TEXT NOT NULL,
      payload_br BLOB NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_history_archives_latest ON history_archives(latest_published_at_ms DESC);`);
    const archiveColumns = new Set(this.db.prepare('PRAGMA table_info(history_archives)').all().map(row => row.name));
    if (!archiveColumns.has('gzip_bytes')) this.db.exec('ALTER TABLE history_archives ADD COLUMN gzip_bytes INTEGER');
    if (!archiveColumns.has('payload_gzip')) this.db.exec('ALTER TABLE history_archives ADD COLUMN payload_gzip BLOB');
    const columns = new Set(this.db.prepare('PRAGMA table_info(rounds)').all().map(row => row.name));
    if (!columns.has('roster_hash')) this.db.exec('ALTER TABLE rounds ADD COLUMN roster_hash TEXT');
    for (const round of this.db.prepare('SELECT round_id FROM rounds WHERE roster_hash IS NULL').all()) {
      const first = this.db.prepare('SELECT packet_json FROM frames WHERE round_id = ? ORDER BY sequence LIMIT 1').get(round.round_id);
      if (first) this.db.prepare('UPDATE rounds SET roster_hash = ? WHERE round_id = ?')
        .run(IsolatedTelemetryStore.rosterHash(JSON.parse(first.packet_json)), round.round_id);
    }
    // Upgrade old databases exclusively from released frames; private frames never enter the directory.
    const missing = this.db.prepare(`SELECT f.round_id, f.sequence, f.packet_json, f.published_at_ms
      FROM frames f JOIN (SELECT round_id, MAX(sequence) sequence FROM frames
        WHERE published_at_ms IS NOT NULL GROUP BY round_id) latest
        ON latest.round_id=f.round_id AND latest.sequence=f.sequence
      LEFT JOIN public_rounds p ON p.round_id=f.round_id WHERE p.round_id IS NULL`).all();
    for (const row of missing) {
      const first = this.db.prepare(`SELECT MIN(published_at_ms) AS at FROM frames
        WHERE round_id=? AND published_at_ms IS NOT NULL`).get(row.round_id).at;
      this.updatePublicRound(row.round_id, JSON.parse(row.packet_json), row.published_at_ms, first);
    }
  }

  updatePublicRound(roundId, packet, publishedAtMs, firstPublishedAtMs = publishedAtMs) {
    const players = packet.players.map(player => ({ name: player.name, team: player.team,
      isObserver: player.isObserver === true }));
    this.db.prepare(`INSERT INTO public_rounds VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(round_id) DO UPDATE SET published_sequence=excluded.published_sequence,
        latest_published_at_ms=excluded.latest_published_at_ms, phase=excluded.phase,
        game_seconds=excluded.game_seconds, players_json=excluded.players_json,
        participant_count=excluded.participant_count, observer_count=excluded.observer_count`)
      .run(roundId, packet.sequence, firstPublishedAtMs, publishedAtMs, packet.phase,
        packet.gameSeconds, JSON.stringify(players), players.filter(p => !p.isObserver).length,
        players.filter(p => p.isObserver).length);
  }

  static rosterHash(packet) {
    return createHash('sha256').update(JSON.stringify(packet.players.map(player => [
      player.slot, player.name.normalize('NFKC'), player.team, player.isObserver === true
    ]))).digest('hex');
  }

  ingest(packet, now = Date.now()) {
    if (!ID.test(packet?.matchId) || !Number.isSafeInteger(packet.sequence) || packet.sequence < 1 ||
        typeof packet.gameSeconds !== 'number' || !Number.isFinite(packet.gameSeconds) || packet.gameSeconds < 0 ||
        !Number.isSafeInteger(now) || now < 0) throw new Error('Invalid frame identity');
    const payload = JSON.stringify(packet);
    const payloadHash = createHash('sha256').update(payload).digest('hex');
    const rosterHash = IsolatedTelemetryStore.rosterHash(packet);
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      let round = db.prepare('SELECT * FROM rounds WHERE round_id = ?').get(packet.matchId);
      if (round && packet.sequence <= round.last_sequence) {
        const previous = db.prepare('SELECT payload_hash FROM frames WHERE round_id = ? AND sequence = ?')
          .get(packet.matchId, packet.sequence);
        if (!previous || previous.payload_hash !== payloadHash) throw new Error('Conflicting replay');
        db.exec('COMMIT');
        return { duplicate: true, sequence: packet.sequence, payloadHash };
      }
      if (round?.closed_at_ms != null) throw new Error('Round already closed');
      if (round && round.roster_hash !== rosterHash) throw new Error('Conflicting round roster');
      if (packet.sequence !== (round?.last_sequence ?? 0) + 1 ||
          packet.gameSeconds < (round?.last_game_seconds ?? 0)) throw new Error('Out-of-order frame');
      const pending = db.prepare('SELECT count(*) AS count FROM frames WHERE round_id = ? AND published_at_ms IS NULL')
        .get(packet.matchId).count;
      if (pending >= this.maxPendingPerRound) throw new Error('Private buffer full');
      if (!round) {
        db.prepare('INSERT INTO rounds(round_id, roster_hash, last_sequence, last_game_seconds, created_at_ms) VALUES(?, ?, 0, 0, ?)')
          .run(packet.matchId, rosterHash, now);
      }
      db.prepare(`INSERT INTO frames(round_id, sequence, game_seconds, payload_hash, packet_json, received_at_ms)
        VALUES(?, ?, ?, ?, ?, ?)`).run(packet.matchId, packet.sequence, packet.gameSeconds, payloadHash, payload, now);
      db.prepare('UPDATE rounds SET last_sequence = ?, last_game_seconds = ? WHERE round_id = ?')
        .run(packet.sequence, packet.gameSeconds, packet.matchId);
      db.exec('COMMIT');
      return { duplicate: false, sequence: packet.sequence, payloadHash };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  releaseDue(now = Date.now(), limit = 100) {
    if (!Number.isSafeInteger(now) || !Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error('Invalid release parameters');
    }
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const rows = db.prepare(`SELECT round_id, sequence, packet_json FROM frames
        WHERE published_at_ms IS NULL AND received_at_ms <= ? ORDER BY received_at_ms, round_id, sequence LIMIT ?`)
        .all(now - this.delayMs, limit);
      const mark = db.prepare('UPDATE frames SET published_at_ms = ? WHERE round_id = ? AND sequence = ? AND published_at_ms IS NULL');
      for (const row of rows) {
        mark.run(now, row.round_id, row.sequence);
        this.updatePublicRound(row.round_id, JSON.parse(row.packet_json), now);
      }
      db.exec('COMMIT');
      return rows.map(row => ({ roundId: row.round_id, packet: JSON.parse(row.packet_json), publishedAt: new Date(now).toISOString() }));
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  publicState(roundId, afterSequence = 0, limit = 180) {
    if (!ID.test(roundId) || !Number.isSafeInteger(afterSequence) || afterSequence < 0) throw new Error('Invalid round query');
    const rows = this.db.prepare(`SELECT sequence, packet_json, published_at_ms FROM frames
      WHERE round_id = ? AND published_at_ms IS NOT NULL AND sequence > ? ORDER BY sequence LIMIT ?`)
      .all(roundId, afterSequence, limit);
    if (!rows.length && this.hasHistoryArchive(roundId)) return this.archivedFrames(roundId)
      .filter(packet => packet.sequence > afterSequence).slice(0, limit);
    return rows.map(row => ({ ...JSON.parse(row.packet_json), publishedAt: new Date(row.published_at_ms).toISOString() }));
  }

  latestPublicState(roundId, limit = 180) {
    if (!ID.test(roundId) || !Number.isInteger(limit) || limit < 1 || limit > 1000) throw new Error('Invalid round query');
    const rows = this.db.prepare(`SELECT packet_json, published_at_ms FROM frames
      WHERE round_id = ? AND published_at_ms IS NOT NULL ORDER BY sequence DESC LIMIT ?`).all(roundId, limit);
    if (!rows.length) {
      const archive = this.db.prepare(`SELECT last_packet_json, latest_published_at_ms
        FROM history_archives WHERE round_id=?`).get(roundId);
      return archive ? [{ ...JSON.parse(archive.last_packet_json),
        publishedAt: new Date(archive.latest_published_at_ms).toISOString() }] : [];
    }
    return rows.reverse().map(row => ({ ...JSON.parse(row.packet_json),
      publishedAt: new Date(row.published_at_ms).toISOString() }));
  }

  publicRounds(limit = 50, cursor = null, now = Date.now()) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error('Invalid limit');
    const rows = this.db.prepare(`SELECT p.*, h.round_id AS archive_id FROM public_rounds p
      LEFT JOIN history_archives h ON h.round_id=p.round_id
      WHERE (? IS NULL OR p.latest_published_at_ms < ? OR
        (p.latest_published_at_ms = ? AND p.round_id < ?))
      ORDER BY p.latest_published_at_ms DESC, p.round_id DESC LIMIT ?`)
      .all(cursor?.publishedAtMs ?? null, cursor?.publishedAtMs ?? null,
        cursor?.publishedAtMs ?? null, cursor?.roundId ?? null, limit);
    return rows.map(row => ({ roundId: row.round_id, publishedSequence: row.published_sequence,
      publishedAtMs: row.latest_published_at_ms,
      firstPublishedAt: new Date(row.first_published_at_ms).toISOString(),
      latestPublishedAt: new Date(row.latest_published_at_ms).toISOString(),
      phase: row.phase, gameSeconds: row.game_seconds, players: JSON.parse(row.players_json),
      participantCount: row.participant_count, observerCount: row.observer_count,
      archived: row.archive_id != null,
      status: row.phase === 'endgame' ? 'ended' : now - row.latest_published_at_ms <= 20_000 ? 'updating' : 'stale' }));
  }

  hasHistoryArchive(roundId) {
    if (!ID.test(roundId)) throw new Error('Invalid round identity');
    return this.db.prepare('SELECT 1 FROM history_archives WHERE round_id=?').get(roundId) != null;
  }

  historyArchive(roundId) {
    if (!ID.test(roundId)) throw new Error('Invalid round identity');
    const row = this.db.prepare(`SELECT published_sequence, latest_published_at_ms, raw_bytes,
      compressed_bytes, payload_sha256, last_packet_json, payload_br, gzip_bytes, payload_gzip
      FROM history_archives WHERE round_id=?`).get(roundId);
    return row ? { publishedSequence: row.published_sequence, latestPublishedAtMs: row.latest_published_at_ms,
      rawBytes: row.raw_bytes, compressedBytes: row.compressed_bytes, sha256: row.payload_sha256,
      lastPacketJson: row.last_packet_json, compressed: row.payload_br,
      gzipBytes: row.gzip_bytes, gzip: row.payload_gzip } : null;
  }

  async ensureGzipArchive(roundId) {
    const archive = this.historyArchive(roundId);
    if (!archive) return null;
    if (archive.gzip && archive.gzipBytes === archive.gzip.length) return archive;
    const gzip = await collectPipeline(Readable.from([archive.compressed]),
      createBrotliDecompress(), createGzip({ level: 6 }));
    const hash = createHash('sha256');
    let rawBytes = 0;
    await pipeline(Readable.from([gzip]), createGunzip(), new Writable({
      write(chunk, _encoding, callback) { hash.update(chunk); rawBytes += chunk.length; callback(); }
    }));
    if (rawBytes !== archive.rawBytes || hash.digest('hex') !== archive.sha256)
      throw new Error('Gzip archive verification failed');
    this.db.prepare(`UPDATE history_archives SET gzip_bytes=?, payload_gzip=?
      WHERE round_id=? AND payload_gzip IS NULL`).run(gzip.length, gzip, roundId);
    return this.historyArchive(roundId);
  }

  archivedFrames(roundId) {
    const archive = this.historyArchive(roundId);
    if (!archive) return [];
    const raw = brotliDecompressSync(archive.compressed);
    if (createHash('sha256').update(raw).digest('hex') !== archive.sha256) throw new Error('Archive checksum mismatch');
    const body = JSON.parse(raw.toString('utf8'));
    if (body.schemaVersion !== 'ee2x-public-replay-v1' || body.roundId !== roundId ||
        body.frames.length !== archive.publishedSequence) throw new Error('Archive manifest mismatch');
    return body.frames;
  }

  historyArchives(limit = 12, cursor = null) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 51) throw new Error('Invalid history limit');
    return this.db.prepare(`SELECT p.round_id AS roundId, p.latest_published_at_ms AS publishedAtMs,
      p.game_seconds AS gameSeconds, p.players_json AS playersJson,
      p.participant_count AS participantCount, p.observer_count AS observerCount,
      h.published_sequence AS publishedSequence, h.compressed_bytes AS compressedBytes
      FROM history_archives h JOIN public_rounds p ON p.round_id=h.round_id
      WHERE p.phase='endgame' AND (? IS NULL OR p.latest_published_at_ms < ? OR
        (p.latest_published_at_ms = ? AND p.round_id < ?))
      ORDER BY p.latest_published_at_ms DESC, p.round_id DESC LIMIT ?`)
      .all(cursor?.publishedAtMs ?? null, cursor?.publishedAtMs ?? null,
        cursor?.publishedAtMs ?? null, cursor?.roundId ?? null, limit)
      .map(({ playersJson, publishedAtMs, ...row }) => ({ ...row, publishedAtMs,
        players: JSON.parse(playersJson),
        publishedAt: new Date(publishedAtMs).toISOString() }));
  }

  publicEndgamesToArchive(limit = 1) {
    return this.db.prepare(`SELECT p.round_id AS roundId FROM public_rounds p
      LEFT JOIN history_archives h ON h.round_id=p.round_id
      WHERE p.phase='endgame' AND h.round_id IS NULL
      ORDER BY p.latest_published_at_ms LIMIT ?`).all(limit).map(row => row.roundId);
  }

  async archivePublicRound(roundId, now = Date.now()) {
    if (!ID.test(roundId)) throw new Error('Invalid round identity');
    if (this.hasHistoryArchive(roundId)) return false;
    const summary = this.db.prepare(`SELECT p.phase, p.published_sequence, p.latest_published_at_ms,
      r.last_sequence FROM public_rounds p JOIN rounds r ON r.round_id=p.round_id
      WHERE p.round_id=?`).get(roundId);
    if (!summary || summary.phase !== 'endgame' || summary.published_sequence !== summary.last_sequence) return false;
    const sourceHash = createHash('sha256');
    let rawBytes = 0;
    let rowCount = 0;
    const addSourceChunk = chunk => {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      sourceHash.update(buffer);
      rawBytes += buffer.length;
      return buffer;
    };
    const db = this.db;
    async function* archiveSource() {
      yield addSourceChunk(`{"schemaVersion":"ee2x-public-replay-v1","roundId":${JSON.stringify(roundId)},"frames":[`);
      for (const row of db.prepare(`SELECT sequence, packet_json, published_at_ms FROM frames
        WHERE round_id=? ORDER BY sequence`).iterate(roundId)) {
        rowCount++;
        if (row.sequence !== rowCount || row.published_at_ms == null) throw new Error('Archive frame sequence mismatch');
        const packet = row.packet_json.trim();
        if (!packet.startsWith('{') || !packet.endsWith('}')) throw new Error('Archive packet is not an object');
        yield addSourceChunk(`${rowCount === 1 ? '' : ','}${packet.slice(0, -1)},"publishedAt":${JSON.stringify(
          new Date(row.published_at_ms).toISOString())}}`);
      }
      yield addSourceChunk(']}');
    }
    const compressed = await collectPipeline(Readable.from(archiveSource()), createBrotliCompress({
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 }
    }));
    if (rowCount !== summary.published_sequence) return false;
    const sha256 = sourceHash.digest('hex');
    const verificationHash = createHash('sha256');
    let verifiedBytes = 0;
    await pipeline(Readable.from([compressed]), createBrotliDecompress(), new Writable({
      write(chunk, _encoding, callback) { verificationHash.update(chunk); verifiedBytes += chunk.length; callback(); }
    }));
    if (verifiedBytes !== rawBytes || verificationHash.digest('hex') !== sha256)
      throw new Error('Archive verification failed');
    const gzip = await collectPipeline(Readable.from([compressed]),
      createBrotliDecompress(), createGzip({ level: 6 }));
    db.exec('BEGIN IMMEDIATE');
    try {
      const latest = db.prepare(`SELECT p.phase, p.published_sequence, r.last_sequence,
        (SELECT COUNT(*) FROM frames f WHERE f.round_id=p.round_id) AS frame_count,
        (SELECT COUNT(*) FROM frames f WHERE f.round_id=p.round_id AND f.published_at_ms IS NULL) AS private_count
        FROM public_rounds p JOIN rounds r ON r.round_id=p.round_id WHERE p.round_id=?`).get(roundId);
      if (!latest || latest.phase !== 'endgame' || latest.published_sequence !== summary.published_sequence ||
          latest.last_sequence !== summary.last_sequence || latest.frame_count !== rowCount || latest.private_count !== 0 ||
          db.prepare('SELECT 1 FROM history_archives WHERE round_id=?').get(roundId)) {
        db.exec('ROLLBACK');
        return false;
      }
      db.prepare(`INSERT INTO history_archives (round_id, published_sequence, archived_at_ms,
        latest_published_at_ms, raw_bytes, compressed_bytes, payload_sha256, last_packet_json,
        payload_br, gzip_bytes, payload_gzip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(roundId, summary.published_sequence, now, summary.latest_published_at_ms,
          rawBytes, compressed.length, sha256, db.prepare(`SELECT packet_json FROM frames
            WHERE round_id=? ORDER BY sequence DESC LIMIT 1`).get(roundId).packet_json,
          compressed, gzip.length, gzip);
      db.prepare('DELETE FROM frames WHERE round_id=? AND published_at_ms IS NOT NULL').run(roundId);
      db.prepare('UPDATE rounds SET closed_at_ms=COALESCE(closed_at_ms, ?) WHERE round_id=?').run(now, roundId);
      db.exec('COMMIT');
      return true;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  reclaimSpace() {
    if (this.db.prepare('PRAGMA auto_vacuum').get().auto_vacuum === 2) {
      this.db.exec('PRAGMA incremental_vacuum');
    }
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  hasPublicRound(roundId) {
    return this.db.prepare('SELECT 1 FROM public_rounds WHERE round_id=?').get(roundId) != null;
  }

  publicRoundCounts(now = Date.now()) {
    const row = this.db.prepare(`SELECT
      SUM(CASE WHEN phase != 'endgame' AND latest_published_at_ms >= ? THEN 1 ELSE 0 END) updating,
      SUM(CASE WHEN phase != 'endgame' AND latest_published_at_ms < ? THEN 1 ELSE 0 END) stale,
      SUM(CASE WHEN phase = 'endgame' AND latest_published_at_ms >= ? THEN 1 ELSE 0 END) ended
      FROM public_rounds`).get(now - 20_000, now - 20_000, now - 86_400_000);
    return { updating: row.updating || 0, stale: row.stale || 0, ended: row.ended || 0 };
  }

  nextSequence(roundId) {
    if (!ID.test(roundId)) throw new Error('Invalid round identity');
    const row = this.db.prepare('SELECT last_sequence, closed_at_ms FROM rounds WHERE round_id = ?').get(roundId);
    return { nextSequence: (row?.last_sequence ?? 0) + 1, closed: row?.closed_at_ms != null };
  }

  closeRound(roundId, now = Date.now()) {
    if (!ID.test(roundId)) throw new Error('Invalid round identity');
    return this.db.prepare('UPDATE rounds SET closed_at_ms = COALESCE(closed_at_ms, ?) WHERE round_id = ?')
      .run(now, roundId).changes > 0;
  }

  close() { this.db.close(); }
}
