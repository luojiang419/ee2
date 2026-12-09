const assert = require('node:assert/strict');
const test = require('node:test');
const { createMatch, aggregate } = require('../player-profiles');

test('growth uses observed post-match fields and leaves unavailable kills empty', () => {
  const match = createMatch({
    match_fingerprint: 'abc',
    observed_at: '2026-09-17T00:00:00Z',
    duration_seconds: 1800,
    ranking_mode: 'ranked_pvp',
    verification_status: 'scored',
    team_id: '1',
    winning_team_id: '1',
    game_name: 'Player',
    team_id: '1',
    participants: [{ slot: 1, gameName: 'Player', teamId: '1', isComputer: false }, { slot: 2, gameName: 'Computer 2', teamId: '2', isComputer: true }],
    stats_json: JSON.stringify({
      statsSchemaVersion: 'playerstats-2',
      militaryScore: 75,
      economyScore: 62,
      imperialScore: 81,
      detailedStats: {
        mouseClicks: 2400,
        hotkeysPressed: 600,
        goldFromTrade: 900,
        collected: [3000, 2000],
        spent: [2000, 1000],
        totalDeadUnits: 12,
        territoriesConquered: 3,
        techResourceCollected: 600
      }
    })
  });
  assert.equal(match.values.effectiveApm, 100);
  assert.equal(match.values.goldFromTradePerMinute, 30);
  assert.equal(match.values.resourcesCollected, 5000);
  assert.equal(match.values.deadUnits, 12);
  assert.equal(match.values.kills, null);
  assert.equal(match.participants[1].isComputer, true);
  const growth = aggregate([match]);
  assert.equal(growth.games, 1);
  assert.equal(growth.wins, 1);
  assert.equal(growth.xp, 160);
  assert.equal(growth.title, '成长见习者');
});

test('missing values do not become zero scores', () => {
  const match = createMatch({
    match_fingerprint: 'empty',
    observed_at: '2026-09-17T00:00:00Z',
    duration_seconds: 1200,
    ranking_mode: 'unranked_ai',
    verification_status: 'recorded_unranked_ai',
    team_id: '2',
    winning_team_id: '1',
    game_name: 'Player',
    stats_json: '{}'
  });
  const growth = aggregate([match]);
  assert.equal(growth.coverage, 0);
  assert.equal(growth.composite, null);
  assert.equal(match.values.goldFromTrade, null);
});
