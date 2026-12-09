import { randomBytes, randomInt } from 'node:crypto';

const ID = /^[a-f0-9]{64}$/;
const CANDIDATE = /^[a-f0-9]{32}$/;
const LEASE_MS = 12_000;
const CANDIDATE_TTL_MS = 12_000;

export class ReporterElection {
  constructor({ now = () => Date.now(), choose = (count) => randomInt(count), windowMs = 5_000 } = {}) {
    this.now = now;
    this.choose = choose;
    this.windowMs = windowMs;
    this.groups = new Map();
  }

  group(matchId, rosterHash) {
    if (!ID.test(matchId) || !ID.test(rosterHash)) throw new Error('Invalid election identity');
    let group = this.groups.get(matchId);
    if (!group) {
      group = { rosterHash, openedAt: this.now(), lastActivity: this.now(), candidates: new Map(), challenges: new Map(), leaderId: null, term: 0, leaseId: null, leaseUntil: 0, electedAt: 0, lastIngestAt: 0 };
      this.groups.set(matchId, group);
    }
    if (group.rosterHash !== rosterHash) throw new Error('Conflicting match roster');
    return group;
  }

  challenge(matchId, rosterHash, candidateId) {
    if (!CANDIDATE.test(candidateId)) throw new Error('Invalid candidate identity');
    const group = this.group(matchId, rosterHash);
    group.lastActivity = this.now();
    const nonce = randomBytes(16).toString('hex');
    group.challenges.set(candidateId, { nonce, issuedAt: this.now() });
    return { nonce };
  }

  join({ matchId, rosterHash, candidateId, nonce }, nextSequence = 1) {
    if (!CANDIDATE.test(candidateId) || typeof nonce !== 'string') throw new Error('Invalid candidate challenge');
    const group = this.group(matchId, rosterHash);
    const challenge = group.challenges.get(candidateId);
    group.challenges.delete(candidateId);
    const now = this.now();
    group.lastActivity = now;
    if (!challenge || challenge.nonce !== nonce || now - challenge.issuedAt > 5_000) throw new Error('Expired or incorrect challenge');
    const rtt = Math.max(1, now - challenge.issuedAt);
    const previous = group.candidates.get(candidateId);
    const missed = previous && now - previous.lastSeen > 6_000 ? Math.min(3, Math.floor((now - previous.lastSeen) / 6_000)) : 0;
    const ema = previous ? previous.ema * 0.7 + rtt * 0.3 : rtt;
    const jitter = previous ? previous.jitter * 0.7 + Math.abs(rtt - previous.rtt) * 0.3 : 0;
    const candidate = { lastSeen: now, rtt, ema, jitter, missed: Math.min(3, Math.max(0, (previous?.missed || 0) - 1) + missed), failedUntil: previous?.failedUntil || 0, samples: (previous?.samples || 0) + 1 };
    candidate.score = candidate.ema + candidate.jitter * 2 + candidate.missed * 100;
    group.candidates.set(candidateId, candidate);
    for (const [id, value] of group.candidates) if (now - value.lastSeen >= CANDIDATE_TTL_MS) group.candidates.delete(id);

    if (group.leaderId && (now >= group.leaseUntil || now - (group.lastIngestAt || group.electedAt) > 8_000)) {
      if (now < group.leaseUntil) {
        const failed = group.candidates.get(group.leaderId);
        if (failed) failed.failedUntil = now + 15_000;
      }
      group.leaderId = null;
      group.leaseId = null;
    }
    if (group.leaderId && now - group.electedAt >= 20_000) {
      const leader = group.candidates.get(group.leaderId);
      const better = [...group.candidates.entries()].filter(([id, value]) => id !== group.leaderId &&
        value.samples >= 3 && value.failedUntil <= now && value.score * 2 + 30 < (leader?.score ?? Infinity));
      if (better.length) {
        if (leader) leader.failedUntil = now + 15_000;
        group.leaderId = null;
        group.leaseId = null;
      }
    }
    if (!group.leaderId && now - group.openedAt >= this.windowMs) {
      const ranked = [...group.candidates].filter(([, value]) => value.failedUntil <= now).sort((a, b) => a[1].score - b[1].score);
      if (ranked.length) {
        const best = ranked[0][1].score;
        const finalists = ranked.filter(([, value]) => value.score <= best * 1.25 + 10);
        group.leaderId = finalists[this.choose(finalists.length)][0];
        group.term += 1;
        group.leaseId = randomBytes(16).toString('hex');
        group.leaseUntil = now + LEASE_MS;
        group.electedAt = now;
        group.lastIngestAt = 0;
      }
    }
    if (group.leaderId === candidateId) group.leaseUntil = now + LEASE_MS;
    return { role: group.leaderId === candidateId ? 'reporter' : 'standby',
      term: group.term, leaseId: group.leaderId === candidateId ? group.leaseId : null,
      leaseUntil: group.leaderId === candidateId ? new Date(group.leaseUntil).toISOString() : null,
      nextSequence, candidateCount: group.candidates.size, measuredRttMs: rtt };
  }

  authorized(matchId, candidateId, term, leaseId) {
    const group = this.groups.get(matchId);
    return Boolean(group && group.leaderId === candidateId && group.term === term && group.leaseId === leaseId && this.now() < group.leaseUntil);
  }

  recordIngest(matchId) {
    const group = this.groups.get(matchId);
    if (group) group.lastIngestAt = this.now();
  }

  status(matchId) {
    const group = this.groups.get(matchId);
    return group ? { candidateCount: group.candidates.size, term: group.term, leaderActive: Boolean(group.leaderId && this.now() < group.leaseUntil) } : null;
  }

  idle(matchId, milliseconds) {
    const group = this.groups.get(matchId);
    return Boolean(group && this.now() - group.lastActivity > milliseconds);
  }

  close(matchId) { this.groups.delete(matchId); }
}
