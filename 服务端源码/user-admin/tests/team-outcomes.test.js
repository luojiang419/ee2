const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === 'sqlite3') return { verbose: () => ({}) };
  return originalLoad.call(this, request, parent, isMain);
};
const { resolveTeamOutcomes } = require('../identity-routes');
Module._load = originalLoad;

function player(teamId, defeated = false, initialTeamId = teamId) {
  return { player: { teamId, initialTeamId, defeated, isObserver: false } };
}

test('三支队伍可由无歧义终局状态推导胜负', () => {
  const outcome = resolveTeamOutcomes([
    player('A', false), player('A', false),
    player('B', true), player('B', true),
    player('C', true), player('C', true)
  ], [], 'inferred_defeated');
  assert.equal(outcome.winningTeamId, 'A');
  assert.equal(outcome.outcomes.get('A'), 'victory');
  assert.equal(outcome.outcomes.get('B'), 'defeat');
  assert.equal(outcome.outcomes.get('C'), 'defeat');
});

test('胜方队友提前认输，其他队全部战败时仍按整队胜利结算', () => {
  const active = [player('A', true), player('A', false), player('B', true), player('B', true)];
  assert.equal(resolveTeamOutcomes(active, [], 'unresolved').winningTeamId, 'A');
  const outcome = resolveTeamOutcomes(active, [
    { teamId: 'A', outcome: 'victory' }, { teamId: 'B', outcome: 'defeat' }
  ], 'endgame_ui');
  assert.equal(outcome.outcomes.get('A'), 'victory');
});

test('双方仍有存活成员、全员战败或缺席状态未知时不推断胜利', () => {
  for (const active of [
    [player('A', true), player('A'), player('B', true), player('B')],
    [player('A'), player('B', true), player('B')],
    [player('A', true), player('B', true)],
    [{ player: { ...player('A').player, presenceStatus: 'left_before_endgame' } }, player('B', true)]
  ]) assert.equal(resolveTeamOutcomes(active, [], 'unresolved').error, 'unresolved_team_outcome');
});

test('非官方的平局或中止值会被拒绝，不进入结算', () => {
  const active = [player('A'), player('B'), player('C')];
  const draw = resolveTeamOutcomes(active, [
    { teamId: 'A', outcome: 'draw' }, { teamId: 'B', outcome: 'draw' }, { teamId: 'C', outcome: 'draw' }
  ], 'endgame_ui');
  assert.equal(draw.error, 'invalid_final_outcomes');
  const aborted = resolveTeamOutcomes(active, [
    { teamId: 'A', outcome: 'aborted' }, { teamId: 'B', outcome: 'aborted' }, { teamId: 'C', outcome: 'aborted' }
  ], 'endgame_ui');
  assert.equal(aborted.error, 'invalid_final_outcomes');
});

test('胜队缺席队友不阻塞胜利，败队缺席须有已经采集的战败证据', () => {
  const missing = (team, defeated=false) => ({player:{...player(team,defeated).player,presenceStatus:'left_before_endgame'}});
  const win=resolveTeamOutcomes([player('A'),missing('A'),player('B',true)],[],'unresolved');
  assert.equal(win.winningTeamId,'A');
  assert.equal(win.outcomes.get('A'),'victory');
  assert.equal(resolveTeamOutcomes([player('A'),missing('B'),player('B',true)],[],'unresolved').error,'unresolved_team_outcome');
  assert.equal(resolveTeamOutcomes([player('A'),missing('B',true),player('B',true)],[],'unresolved').winningTeamId,'A');
});
