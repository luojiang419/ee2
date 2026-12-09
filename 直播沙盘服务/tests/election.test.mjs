import test from 'node:test';
import assert from 'node:assert/strict';
import { ReporterElection } from '../election.mjs';

test('random selection is limited to similarly good links and stale reporter is fenced out', () => {
  let now = 0;
  const election = new ReporterElection({ now: () => now, choose: (count) => count - 1, windowMs: 5_000 });
  const matchId = 'a'.repeat(64), rosterHash = 'b'.repeat(64);
  const ids = ['1'.repeat(32), '2'.repeat(32), '3'.repeat(32)];
  const join = (id, latency) => {
    const { nonce } = election.challenge(matchId, rosterHash, id);
    now += latency;
    return election.join({ matchId, rosterHash, candidateId: id, nonce });
  };
  assert.equal(join(ids[0], 30).role, 'standby');
  now += 100;
  assert.equal(join(ids[1], 33).role, 'standby');
  now += 100;
  assert.equal(join(ids[2], 230).role, 'standby');
  now = 5_100;
  const first = join(ids[0], 30);
  assert.equal(first.role, 'standby');
  const selected = join(ids[1], 33);
  assert.equal(selected.role, 'reporter', 'random choice among good candidates');
  assert.equal(election.authorized(matchId, ids[1], selected.term, selected.leaseId), true);
  assert.equal(election.authorized(matchId, ids[2], selected.term, selected.leaseId), false);
  election.recordIngest(matchId);
  now += 9_000;
  const replacement = join(ids[0], 30);
  assert.equal(replacement.role, 'reporter', 'failed reporter is replaced');
  assert.equal(replacement.term, selected.term + 1);
  assert.equal(election.authorized(matchId, ids[1], selected.term, selected.leaseId), false, 'old lease is fenced');
  assert.throws(() => election.join({ matchId, rosterHash: 'c'.repeat(64), candidateId: ids[0], nonce: 'x' }), /Conflicting match roster/);
});

test('sustained large quality advantage replaces a healthy but poor reporter', () => {
  let now = 0;
  const election = new ReporterElection({ now: () => now, choose: () => 0, windowMs: 100 });
  const matchId = 'd'.repeat(64), rosterHash = 'e'.repeat(64), slow = '4'.repeat(32), fast = '5'.repeat(32);
  const join = (id, latency) => {
    const { nonce } = election.challenge(matchId, rosterHash, id);
    now += latency;
    return election.join({ matchId, rosterHash, candidateId: id, nonce });
  };
  join(slow, 100);
  now = 200;
  const first = join(slow, 100);
  assert.equal(first.role, 'reporter');
  election.recordIngest(matchId);
  now = 5_000; join(fast, 10);
  now = 9_000; join(slow, 100); election.recordIngest(matchId);
  now = 10_000; join(fast, 10);
  now = 15_000; join(slow, 100); election.recordIngest(matchId);
  now = 19_000; join(slow, 100); election.recordIngest(matchId);
  now = 20_500;
  const replacement = join(fast, 10);
  assert.equal(replacement.role, 'reporter');
  assert.equal(replacement.term, first.term + 1);
  assert.equal(election.authorized(matchId, slow, first.term, first.leaseId), false);
});
