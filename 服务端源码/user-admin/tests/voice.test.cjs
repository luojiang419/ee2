const test = require('node:test');
const assert = require('node:assert/strict');
const { registerVoice, teamCandidates, PROTOCOL, LEASE_MS } = require('../voice.cjs');
const START = Date.parse('2026-11-08T00:00:00Z');
const player = (id, teamId = '0', patch = {}) => ({ accountId:id, teamId, identityStatus:'confirmed', ...patch });
const match = (players, patch = {}) => ({ sessionKey:'a'.repeat(64), receivedAt:new Date(START).toISOString(), players, ...patch });
function fixture(extraEnv = {}) {
  const routes = new Map(), removed = [], tokens = [], participants = new Map();
  let users = Array.from({length:20}, (_,i)=>({id:i+1, username:`玩家${i+1}`,token:`token${i+1}`}));
  let sessions = [], time = START, broken = false;
  class AccessToken {
    constructor(key,secret,options) { this.options=options; }
    addGrant(grant) { this.grant=grant; }
    async toJwt() { tokens.push(this); return 'isolated-jwt'; }
  }
  class RoomServiceClient {
    async listRooms() { return [...participants.keys()].map(name=>({name})); }
    async removeParticipant(room,id) { if(broken) throw Error('SFU unavailable'); removed.push([room,id]); participants.set(room,(participants.get(room)||[]).filter(p=>p.identity!==id)); }
    async listParticipants(room) { return participants.get(room)||[]; }
  }
  const fresh = u => ({last_seen:new Date(time).toISOString(),...u});
  const service=registerVoice({post:(url,handler)=>routes.set(url,handler)}, {
    getQuery:async(_, [token])=>{const u=users.find(u=>u.token===token);return u&&fresh(u);},
    allQuery:async()=>users.map(fresh), listLiveSessions:async()=>sessions,
    env:{EE2X_VOICE_URL:'ws://127.0.0.1:7880',EE2X_VOICE_API_KEY:'key',EE2X_VOICE_API_SECRET:'secret',...extraEnv},
    sdk:{AccessToken,RoomServiceClient,TrackSource:{MICROPHONE:2}}, now:()=>time
  });
  const request=async(id=1,body={action:'list'},headers={})=>{
    const res={code:200,set(){return this;},status(n){this.code=n;return this;},json(body){this.body=body;return this;}};
    await routes.get('/api/voice/session')({headers:{authorization:`Bearer token${id}`,...headers},body:{protocol:PROTOCOL,...body}},res);return res;
  };
  const create=async(id=1,visibility='invite')=>(await request(id,{action:'create',name:`房间${id}`,visibility})).body;
  const authorize=(id,membership)=>request(id,{action:'authorize',...membership});
  return {service,request,create,authorize,removed,tokens,participants,setSessions:s=>sessions=s,setUsers:u=>users=u,
    setTime:t=>time=t,setBroken:b=>broken=b};
}
function run(name, fn) { test(name, async()=>{const f=fixture();try{await fn(f);}finally{f.service.close();}}); }

run('浏览大厅不授权，不存在自动公共频道；旧协议明确拒绝',async f=>{
  assert.equal((await f.request(99)).code,401);
  assert.deepEqual((await f.request()).body.rooms,[]);
  assert.equal((await f.authorize(1,{})).code,409);
  assert.equal((await f.request(1,{protocol:undefined,room:'enemy',team:'0'})).code,426);
  assert.equal(f.tokens.length,0);
});
run('主动建房与单房间授权，仅允许麦克风；状态误判完全不改房间',async f=>{
  const m=await f.create();const first=await f.authorize(1,m);
  assert.equal(first.body.room,`ee2x-room-${m.roomId}`);assert.equal(first.body.kind,'room');
  assert.equal(f.tokens[0].options.ttl,10);assert.deepEqual(f.tokens[0].grant.canPublishSources,[2]);
  assert.equal(f.tokens[0].grant.canPublishData,false);assert.equal(f.tokens[0].grant.canUpdateOwnMetadata,false);
  f.setUsers([{id:1,username:'玩家1',token:'token1',launcher_status:'游戏中'}]);
  f.setSessions([match([player(1,'3')])]);
  await f.service.sweep();assert.equal((await f.authorize(1,m)).body.room,first.body.room);
});
run('私密房间必须被邀请并主动接受；伪造ID、凭据、目标和操作均拒绝',async f=>{
  const m=await f.create();
  assert.equal((await f.request(2,{action:'join',roomId:m.roomId})).code,403);
  assert.equal((await f.authorize(2,m)).code,409);
  assert.equal((await f.request(1,{action:'invite',...m,userId:2})).body.invited,1);
  assert.equal(f.service.active.has(2),false,'邀请不强制连接或采集');
  assert.equal((await f.request(2)).body.invitations.length,1);
  const joined=await f.request(2,{action:'join',roomId:m.roomId});assert.equal(joined.code,200);
  assert.notEqual(joined.body.membershipId,m.membershipId);
  assert.equal((await f.authorize(2,joined.body)).body.room,(await f.authorize(1,m)).body.room);
  assert.equal((await f.request(1,{action:'invite',...m,userId:999})).code,400);
  assert.equal((await f.request(1,{action:'anything'})).code,400);
  assert.equal((await f.request(1,{action:'join',roomId:'missing'})).code,404);
});
run('切房先撤销；迟到退出与旧凭据不影响新房间，媒体身份每次加入更换',async f=>{
  const a=await f.create(1,'public'), b=await f.create(2,'public');
  const oldIdentity=f.service.active.get(1).identity;
  const next=await f.request(1,{action:'join',roomId:b.roomId});assert.equal(next.code,200);
  assert.deepEqual(f.removed[0],[`ee2x-room-${a.roomId}`,oldIdentity]);
  assert.notEqual(f.service.active.get(1).identity,oldIdentity);
  assert.equal((await f.authorize(1,a)).code,409);
  await f.request(1,{action:'leave',...a});
  assert.equal((await f.authorize(1,next.body)).code,200);
  assert.equal(f.service.rooms.has(a.roomId),false);
});
run('SFU撤销失败不能切到新房间或续签，恢复后巡检继续撤销',async f=>{
  const a=await f.create(1,'public'), b=await f.create(2,'public');
  f.setBroken(true);
  assert.equal((await f.request(1,{action:'join',roomId:b.roomId})).code,503);
  assert.equal(f.service.active.get(1).roomId,a.roomId);
  assert.equal((await f.authorize(1,a)).code,409);
  f.setBroken(false);await f.service.sweep();assert.equal(f.service.active.has(1),false);
});
run('心跳过期、注销和重放旧媒体凭据会清理，其他应用的房间不受影响',async f=>{
  const a=await f.create();const e=f.service.active.get(1);
  f.setTime(START+LEASE_MS);await f.service.sweep();assert.equal(f.service.active.size,0);
  f.participants.set(e.room,[{identity:e.identity}]);
  f.participants.set('unrelated-app',[{identity:'untouched'}]);
  f.participants.set('ee2x-lobby',[{identity:'legacy'}]);
  await f.service.sweep();assert.equal(f.participants.get(e.room).length,0);
  assert.equal(f.participants.get('ee2x-lobby').length,0);assert.equal(f.participants.get('unrelated-app').length,1);
  const b=await f.create();await f.authorize(1,b);f.setUsers([]);await f.service.sweep();assert.equal(f.service.active.size,0);
  assert.equal((await f.authorize(1,a)).code,401);
});
run('房主离开自动转交；非房主不能踢人，被移出成员不能续签',async f=>{
  const a=await f.create(1,'public');const b=(await f.request(2,{action:'join',roomId:a.roomId})).body;
  assert.equal((await f.request(2,{action:'kick',...b,userId:1})).code,403);
  await f.request(1,{action:'leave',...a});assert.equal(f.service.rooms.get(a.roomId).ownerId,2);
  const c=(await f.request(3,{action:'join',roomId:a.roomId})).body;
  assert.equal((await f.request(2,{action:'kick',...b,userId:3})).code,200);
  assert.equal((await f.authorize(3,c)).code,409);
  await f.request(2,{action:'leave',...b});assert.equal(f.service.rooms.size,0);
});
run('房间容量在并发加入时保持16人上限',async f=>{
  const a=await f.create(1,'public');
  const results=await Promise.all(Array.from({length:19},(_,i)=>f.request(i+2,{action:'join',roomId:a.roomId})));
  assert.equal(results.filter(r=>r.code===200).length,15);assert.equal(f.service.rooms.get(a.roomId).members.size,16);
});
run('邀请重复幂等、可拒绝、两分钟过期，私密房间不能绕过',async f=>{
  const a=await f.create();
  assert.equal((await f.request(1,{action:'invite',...a,userId:2})).body.invited,1);
  assert.equal((await f.request(1,{action:'invite',...a,userId:2})).body.invited,0);
  await f.request(2,{action:'decline',roomId:a.roomId});assert.equal((await f.request(2)).body.invitations.length,0);
  await f.request(1,{action:'invite',...a,userId:2});
  f.setTime(START+120_001);
  assert.equal((await f.request(2,{action:'join',roomId:a.roomId})).code,403);
});
run('队伍批量邀请只用可信近期账号，不邀请对手、AI、观战或冲突身份',async f=>{
  const a=await f.create();f.setSessions([match([player(1),player(2),player(3,'1'),player(4,'0',{isObserver:true}),player(5,'0',{isComputer:true}),player(6,'0',{identityStatus:'conflict'})])]);
  assert.deepEqual((await f.request()).body.teammates.map(u=>u.id),[2]);
  assert.equal((await f.request(1,{action:'invite-team',...a,team:'1',userId:3})).body.invited,1);
  assert.equal((await f.request(3)).body.invitations.length,0);
  f.setSessions([match([player(1),player(7)],{receivedAt:new Date(START-16000).toISOString()})]);
  assert.deepEqual((await f.request()).body.teammates,[]);
});
run('过期在线用户、无效名称和房间类型均拒绝',async f=>{
  assert.equal((await f.request(1,{action:'create',name:' ',visibility:'invite'})).code,400);
  assert.equal((await f.request(1,{action:'create',name:'a'.repeat(31),visibility:'invite'})).code,400);
  assert.equal((await f.request(1,{action:'create',name:'room',visibility:'unknown'})).code,400);
  f.setUsers([{id:1,username:'玩家1',token:'token1',last_seen:new Date(START-46000).toISOString()}]);
  assert.equal((await f.request(1,{action:'create',name:'room',visibility:'invite'})).code,409);
});
test('安全传输头仍强制；缺配置明确503',async()=>{
  for(const env of [{EE2X_VOICE_REQUIRED_TRANSPORT:'pinned-v1'},{EE2X_VOICE_URL:''}]){
    const f=fixture(env);try{assert.equal((await f.request()).code,env.EE2X_VOICE_URL===''?503:426);}finally{f.service.close();}
  }
});
test('队伍冲突、多局、观战及FFA不能混成队友候选',()=>{
  const u={id:1};
  assert.deepEqual(teamCandidates(u,[match([player(1),player(2)])],START),[2]);
  for(const sessions of [[match([player(1,'0',{isObserver:true}),player(2)])],[match([player(1),player(2)]),match([player(1)],{sessionKey:'b'.repeat(64)})],[match([player(1),player(2,'1'),player(3,'2')])],[match([player(1),player(2),player(2)])]]) assert.deepEqual(teamCandidates(u,sessions,START),[]);
});

run('旧版迟到退出不能撤销新版房间的有效成员',async f=>{
  const m=await f.create();
  assert.equal((await f.request(1,{protocol:undefined,leave:true})).code,200);
  assert.equal((await f.authorize(1,m)).code,200);
});
run('被踢成员的历史邀请不能绕过私密房间访问',async f=>{
  const m=await f.create();
  await f.request(1,{action:'invite',...m,userId:2});
  const b=(await f.request(2,{action:'join',roomId:m.roomId})).body;
  f.service.invitations.set(`${m.roomId}:2`,{roomId:m.roomId,userId:2,from:'玩家1',expiresAt:START+10000});
  assert.equal((await f.request(1,{action:'kick',...m,userId:2})).code,200);
  assert.equal((await f.authorize(2,b)).code,409);
  assert.equal((await f.request(2,{action:'join',roomId:m.roomId})).code,403);
});

run('密码房间校验长度，随机盐哈希不进入大厅快照',async f=>{
  for(const password of ['', 'abc', 'a'.repeat(65)]) assert.equal((await f.request(1,{action:'create',name:'密码房',visibility:'password',password})).code,400);
  const secret='room-test-password';
  const a=(await f.request(1,{action:'create',name:'密码房1',visibility:'password',password:secret})).body;
  const b=(await f.request(2,{action:'create',name:'密码房2',visibility:'password',password:secret})).body;
  assert.notDeepEqual(f.service.rooms.get(a.roomId).password.hash,f.service.rooms.get(b.roomId).password.hash);
  const snapshot=(await f.request(3)).body;
  assert.equal(snapshot.rooms[0].visibility,'password');
  assert.equal(JSON.stringify(snapshot).includes(secret),false);
  assert.equal(Object.hasOwn(snapshot.rooms[0],'password'),false);
});
run('错误或缺失密码不切房，正确密码才替换旧成员凭据',async f=>{
  const old=await f.create(1,'public');
  const target=(await f.request(2,{action:'create',name:'密码房',visibility:'password',password:'room-test-pass'})).body;
  for(const password of [undefined,'wrong-pass']){
    const response=await f.request(1,{action:'join',roomId:target.roomId,password});
    assert.equal(response.code,403);assert.equal(f.service.active.get(1).roomId,old.roomId);
  }
  const joined=await f.request(1,{action:'join',roomId:target.roomId,password:'room-test-pass'});
  assert.equal(joined.code,200);assert.equal(f.service.active.get(1).roomId,target.roomId);
  assert.equal((await f.authorize(1,old)).code,409);
  assert.equal((await f.request(1,{action:'join',roomId:target.roomId})).code,200,'有效成员幂等加入不重复索取密码');
});
run('邀请不绕过密码验证，五次错误后短暂限制重试',async f=>{
  const m=(await f.request(1,{action:'create',name:'密码房',visibility:'password',password:'room-test-pass'})).body;
  await f.request(1,{action:'invite',...m,userId:2});
  for(let i=0;i<5;i++)assert.equal((await f.request(2,{action:'join',roomId:m.roomId,password:'wrong-pass'})).code,403);
  assert.equal((await f.request(2,{action:'join',roomId:m.roomId,password:'room-test-pass'})).code,429);
  f.setTime(START+30001);
  assert.equal((await f.request(2,{action:'join',roomId:m.roomId,password:'room-test-pass'})).code,200);
});
