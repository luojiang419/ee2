const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const Module=require('node:module');
const {DatabaseSync}=require('node:sqlite');
class Adapter {
  constructor(file){this.native=new DatabaseSync(file);}
  configure(){}
  get(s,p,cb){try{cb(null,this.native.prepare(s).get(...p));}catch(e){cb(e);}}
  all(s,p,cb){try{cb(null,this.native.prepare(s).all(...p));}catch(e){cb(e);}}
  run(s,p,cb){try{const r=this.native.prepare(s).run(...p);cb.call({lastID:Number(r.lastInsertRowid),changes:Number(r.changes)},null);}catch(e){cb(e);}}
  exec(s,cb){try{this.native.exec(s);cb(null);}catch(e){cb(e);}}
  close(){this.native.close();}
}
const original=Module._load;
Module._load=function(name,...args){return name==='sqlite3'?{verbose:()=>({Database:Adapter})}:original.call(this,name,...args);};
const {registerIdentityRoutes}=require('../identity-routes');
Module._load=original;
const hash='E2AC4FEF6D85FFEED39751E0CB39F1B2CDFD10159B63C37C7A550092CD5A3D9D';
const validation='controller_vtable_method_slot_player_array_cache_id_name_double_read';

for(const scenario of ['winner_missing','loser_missing_known','loser_missing_unknown','stale_false']) {
test(`真实接口提前退出结算：${scenario}`,async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ee2x-early-exit-'));
  const dbPath=path.join(dir,'users.db');
  const seed=new DatabaseSync(dbPath);
  seed.exec("CREATE TABLE users(id INTEGER PRIMARY KEY,username TEXT,token TEXT,avatar TEXT,register_time TEXT,name_aliases TEXT DEFAULT '[]',combat_power INTEGER DEFAULT 100,rank_tier TEXT DEFAULT '',rank_wins INTEGER DEFAULT 0,rank_losses INTEGER DEFAULT 0,battle_history TEXT DEFAULT '[]');");
  for(let id=1;id<=3;id++)seed.prepare('INSERT INTO users(id,username,token) VALUES(?,?,?)').run(id,'账号'+id,'token-'+id);
  seed.close();
  const routes=new Map();
  const app={get:(k,v)=>routes.set(k,v),post:(k,v)=>routes.set(k,v),all:(k,v)=>routes.set(k,v)};
  const service=registerIdentityRoutes(app,{dbPath,historyPath:path.join(dir,'history.json'),tiersPath:path.join(dir,'tiers.json')});
  const request=async(route,id,body={},params={})=>{
    let status=200,result;
    const req={body,params,get:key=>key==='authorization'?'Bearer token-'+id:''};
    const res={headersSent:false,status(v){status=v;return this;},set(){return this;},json(v){result=v;this.headersSent=true;return this;}};
    await routes.get(route)(req,res);assert.equal(status,200,JSON.stringify(result));return result;
  };
  try{
    await service.ready;
    const names=['甲','乙','丙'];const leases=[];
    for(let id=1;id<=3;id++){
      leases[id]=await request('/api/identity/lease',id,{deviceId:'device-early-exit-'+id,launchNonce:'nonce-early-exit-long-'+id,exeHash:hash,gamePid:100+id});
      await request('/api/identity/lease/:leaseId/local-player',id,{gameName:names[id-1],localSlot:id,gamePid:100+id,gameExeHash:hash,validation},{leaseId:leases[id].leaseId});
    }
    const winnerMissing=scenario==='winner_missing';
    const roster=names.map((name,i)=>({slot:i+1,name,teamId:String(i===0||winnerMissing&&i===1?0:1),isObserver:false,isComputer:false}));
    for(let id=1;id<=3;id++)await request('/api/live-match/heartbeat',id,{
      leaseId:leases[id].leaseId,sequence:1,gameSeconds:500,identityProtocol:2,players:roster,
      localSlot:id,localGameName:names[id-1],localGamePid:100+id,gameExeHash:hash,localIdentityValidation:validation
    });
    const observedAt=new Date(Date.now()+10000).toISOString();
    const player=(id,defeated)=>({playerId:id,gameName:names[id-1],teamId:roster[id-1].teamId,defeated,stats:{totalScore:100+id}});
    const body=(id,players)=>({probeSchemaVersion:3,exeHash:hash,durationSeconds:600,observedAt,
      leaseId:leases[id].leaseId,localSlot:id,localGameName:names[id-1],localGamePid:100+id,
      gameExeHash:hash,localIdentityValidation:validation,initialParticipants:roster,players});
    let previous;
    if(scenario==='loser_missing_known'||scenario==='stale_false'){
      previous=await request('/api/matches/probe',2,{
        ...body(2,[player(1,false),player(2,true),player(3,false)]),durationSeconds:590,
        observedAt:new Date(Date.parse(observedAt)-10000).toISOString()
      });
      assert.equal(previous.verificationStatus,'awaiting_final_result');
    }
    await request('/api/identity/lease/:leaseId/close',2,{}, {leaseId:leases[2].leaseId});
    const endPlayers=scenario==='stale_false'?[player(1,false),player(2,false),player(3,true)]:[player(1,false),player(3,true)];
    let result=await request('/api/matches/probe',1,body(1,endPlayers));
    if(scenario==='loser_missing_unknown'){
      assert.equal(result.verificationStatus,'awaiting_final_result','未知缺席不能冒充战败');
      assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM rating_transactions').get().n,0);
      result=await request('/api/matches/probe',1,body(1,[player(1,false),player(2,true),player(3,true)]));
    }
    assert.equal(result.verificationStatus,'scored');
    if(previous)assert.equal(result.matchFingerprint,previous.matchFingerprint);
    const ledger=service.db.native.prepare('SELECT user_id,result,points_change FROM rating_transactions ORDER BY user_id').all();
    assert.deepEqual(ledger.map(x=>[x.user_id,x.result,x.points_change]),[[1,'win',30],[2,winnerMissing?'win':'lose',winnerMissing?30:-30],[3,'lose',-30]]);
    const gone=service.db.native.prepare('SELECT * FROM probe_match_participants WHERE match_fingerprint=? AND slot=2').get(result.matchFingerprint);
    assert.equal(gone.resolved_user_id,2);
    if(scenario==='loser_missing_known'){
      assert.equal(gone.presence_status,'left_before_endgame');assert.equal(gone.defeated,1);
      assert.equal(JSON.parse(gone.stats_json).totalScore,102,'缺行不能清空已采集统计');
    }
    if(winnerMissing)assert.equal(gone.presence_status,'left_before_endgame');
    const history=JSON.parse(fs.readFileSync(path.join(dir,'history.json'),'utf8'));
    assert.equal(history.matches.length,1);
    assert.equal(history.matches[0].duration,'00:10:00','公共战报使用真正终局时长');
    assert.equal(service.db.native.prepare('SELECT duration_seconds FROM probe_matches WHERE match_fingerprint=?').get(result.matchFingerprint).duration_seconds,600);
    const before=service.db.native.prepare('SELECT combat_power,rank_wins,rank_losses,battle_history FROM users ORDER BY id').all();
    await request('/api/matches/probe',1,body(1,endPlayers));
    assert.equal(service.db.native.prepare('SELECT COUNT(*) n FROM rating_transactions').get().n,3);
    assert.deepEqual(service.db.native.prepare('SELECT combat_power,rank_wins,rank_losses,battle_history FROM users ORDER BY id').all(),before);
  }finally{service.db.close();fs.rmSync(dir,{recursive:true,force:true});}
});
}
