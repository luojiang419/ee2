const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { DatabaseSync } = require('node:sqlite');
class Adapter {
  constructor() { this.native = new DatabaseSync(':memory:'); }
  all(sql, params, cb) { try { cb(null, this.native.prepare(sql).all(...params)); } catch(e) { cb(e); } }
  get(sql, params, cb) { try { cb(null, this.native.prepare(sql).get(...params)); } catch(e) { cb(e); } }
}
const original = Module._load;
Module._load = function(name, ...args) {
  if (name === 'sqlite3') return { verbose: () => ({}) };
  return original.call(this, name, ...args);
};
const { findEquivalentProbeMatch, probeRosterSignature, probeRoomId, verifiedHistoricalSlot } = require('../identity-routes');
Module._load = original;

test('同局终局相差数秒、迟到七分钟按真实槽位租约去重，后续局及冲突不合并', async () => {
  const db = new Adapter();
  db.native.exec(`CREATE TABLE probe_matches(match_fingerprint,observed_at,duration_seconds,raw_payload,verification_status);
    CREATE TABLE probe_match_participants(match_fingerprint,lease_id,slot);
    CREATE TABLE live_match_streams(lease_id,round_id);
    CREATE TABLE game_identity_leases(lease_id,local_slot);`);
  const body = { leaseId: 'round-one-player-two', localSlot: 2,
    initialParticipants: [{ slot: 1, name: '甲', teamId: 0 }, { slot: 2, name: '乙', teamId: 1 }],
    matchEvidence: { room: { rooms: [{ id: '1234567890ABCDEF' }] } } };
  const now = Date.now();
  db.native.prepare('INSERT INTO probe_matches VALUES(?,?,?,?,?)').run('main',new Date(now).toISOString(),3321.564,JSON.stringify(body),'scored');
  db.native.exec(`INSERT INTO probe_match_participants VALUES('main','round-one-player-two',2);
    INSERT INTO live_match_streams VALUES('round-one-player-two','native-round');
    INSERT INTO game_identity_leases VALUES('round-one-player-two',2);`);
  const find = (data, delay, duration) => findEquivalentProbeMatch(db,data,new Date(now+delay),duration,probeRosterSignature(data),probeRoomId(data));
  try {
    assert.equal(await find(body, 8000, 3326.894), 'main');
    assert.equal(await find(body, 440000, 3326.894), 'main');
    assert.equal(await find({ ...body, matchEvidence: null },440000,3326.894),'main');
    assert.equal(await find({ ...body,leaseId:'next-round' },440000,3326.894),null);
    assert.equal(await find({ ...body,localSlot:1 },440000,3326.894),null);
    assert.equal(await find({ ...body,matchEvidence:{room:{rooms:[{id:'FEDCBA0987654321'}]}} },8000,3326.894),null);
    assert.equal(await find(body,3326894,3326.894),null);
    assert.equal(await find(body,8000,3360),null);
    db.native.exec("UPDATE probe_matches SET verification_status='duplicate_match'");
    assert.equal(await find(body,8000,3326.894),null);
  } finally { db.native.close(); }
});

test('旧局改名只接受当时已确认且本人已提交的同槽位租约', async () => {
  const db=new Adapter();
  db.native.exec(`CREATE TABLE game_identity_leases(lease_id,user_id,local_slot,normalized_game_name,game_exe_hash,status,confirmed_at,expires_at);
    CREATE TABLE probe_match_submissions(lease_id,submitted_by_user_id,local_slot);`);
  const time=new Date(Date.now()-172800000).toISOString();
  db.native.prepare('INSERT INTO game_identity_leases VALUES(?,?,?,?,?,?,?,?)').run('old',1,2,'old-name','verified-hash','confirmed',new Date(Date.parse(time)-10000).toISOString(),new Date(Date.parse(time)+10000).toISOString());
  db.native.exec("INSERT INTO probe_match_submissions VALUES('old',1,2)");
  const item={match:{lease_id:'old',user_id:1},player:{slot:2,normalizedGameName:'old-name'}};
  try {
    assert.equal(await verifiedHistoricalSlot(db,item,time),true);
    assert.equal(await verifiedHistoricalSlot(db,item,new Date().toISOString()),false);
    assert.equal(await verifiedHistoricalSlot(db,{...item,match:{...item.match,user_id:2}},time),false);
    assert.equal(await verifiedHistoricalSlot(db,{...item,player:{...item.player,slot:1}},time),false);
    assert.equal(await verifiedHistoricalSlot(db,{...item,player:{...item.player,normalizedGameName:'new-name'}},time),false);
    db.native.exec('DELETE FROM probe_match_submissions');
    assert.equal(await verifiedHistoricalSlot(db,item,time),false);
  } finally {db.native.close();}
});
