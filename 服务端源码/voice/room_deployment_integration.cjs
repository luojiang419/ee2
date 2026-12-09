// 只操作隔离users.db，媒体控制为替身，JWT使用生产同版SDK真实签发。
const fs=require('node:fs'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const express=require('express'),sqlite3=require('sqlite3');
const stage=process.argv[2];
const sdk=require('/opt/ee2x/voice/node_modules/livekit-server-sdk');
const {registerVoice}=require(stage+'/voice.cjs');
const pid=execFileSync('systemctl',['show','--property=MainPID','--value','ee2x-user-admin.service'],{encoding:'utf8'}).trim();
const entries=fs.readFileSync('/proc/'+pid+'/environ').toString().split('\0').filter(x=>x.startsWith('EE2X_VOICE_'));
const env=Object.fromEntries(entries.map(x=>{const i=x.indexOf('=');return [x.slice(0,i),x.slice(i+1)];}));
assert(env.EE2X_VOICE_API_KEY&&env.EE2X_VOICE_API_SECRET&&env.EE2X_VOICE_URL);
assert.equal(env.EE2X_VOICE_REQUIRED_TRANSPORT,'pinned-v1');
const db=new sqlite3.Database('users.db');
const getQuery=(sql,args=[])=>new Promise((ok,no)=>db.get(sql,args,(e,v)=>e?no(e):ok(v)));
const allQuery=(sql,args=[])=>new Promise((ok,no)=>db.all(sql,args,(e,v)=>e?no(e):ok(v)));
const run=(sql,args=[])=>new Promise((ok,no)=>db.run(sql,args,e=>e?no(e):ok()));
const checks=[];const check=(name,value)=>{checks.push({name,passed:Boolean(value)});assert(value,name);};
(async()=>{
 const users=await allQuery('select id from users order by id limit 3');assert.equal(users.length,3);
 const tokens=users.map(()=>crypto.randomBytes(32).toString('hex'));
 await run('update users set is_online=0');
 for(let i=0;i<3;i++)await run('update users set username=?,token=?,is_online=1,last_seen=? where id=?',['voice-isolated-'+tokens[i].slice(0,10),tokens[i],new Date().toISOString(),users[i].id]);
 class IsolatedRoomServiceClient{async listRooms(){return [];}async removeParticipant(){}async listParticipants(){return [];}}
 const app=express();app.use(express.json());
 const service=registerVoice(app,{getQuery,allQuery,listLiveSessions:async()=>[{sessionKey:'a'.repeat(64),receivedAt:new Date().toISOString(),players:users.map((u,i)=>({accountId:u.id,teamId:i<2?'0':'1',identityStatus:'confirmed',isObserver:false,isComputer:false}))}],env,sdk:{...sdk,RoomServiceClient:IsolatedRoomServiceClient}});
 const server=app.listen(0,'127.0.0.1');await new Promise(ok=>server.once('listening',ok));
 async function request(index,body={},transport=true,protocol=true){
  const data=JSON.stringify({...protocol?{protocol:'rooms-v2'}:{},...body});
  return new Promise((ok,no)=>{const headers={'Content-Type':'application/json','Content-Length':Buffer.byteLength(data)};
   if(index>=0)headers.Authorization='Bearer '+tokens[index];if(transport)headers['X-EE2X-Voice-Transport']='pinned-v1';
   const req=http.request({host:'127.0.0.1',port:server.address().port,path:'/api/voice/session',method:'POST',headers},res=>{let value='';res.on('data',x=>value+=x);res.on('end',()=>ok({status:res.statusCode,body:JSON.parse(value)}));});req.on('error',no);req.end(data);
  });
 }
 try{
  check('未登录拒绝', (await request(-1)).status===401);
  check('旧传输拒绝',(await request(0,{},false)).status===426);
  check('旧自动选台协议拒绝',(await request(0,{},true,false)).status===426);
  const list=await request(0,{action:'list'});check('大厅协议与空房间列表正常',list.status===200&&list.body.protocol==='rooms-v2'&&!list.body.rooms.length);
  const first=(await request(0,{action:'create',name:'隔离公开房间',visibility:'public'})).body;
  const grant=await request(0,{action:'authorize',...first});check('真实SDK签发房间JWT',grant.status===200&&grant.body.token.split('.').length===3);
  const payload=JSON.parse(Buffer.from(grant.body.token.split('.')[1],'base64url'));
  check('凭据只授权指定媒体房间',payload.video.room==='ee2x-room-'+first.roomId&&payload.video.canPublishData===false&&payload.video.canPublishSources.includes('microphone'));
  check('伪造成员不能授权',(await request(1,{action:'authorize',...first})).status===409);
  const password='isolated-room-2026';const target=(await request(2,{action:'create',name:'隔离密码房间',visibility:'password',password})).body;
  check('错误密码拒绝',(await request(0,{action:'join',roomId:target.roomId,password:'incorrect'})).status===403);
  check('错误密码保留原房间',(await request(0,{action:'list'})).body.current.roomId===first.roomId);
  const joined=await request(0,{action:'join',roomId:target.roomId,password});check('正确密码主动切房',joined.status===200);
  check('旧房间授权失效',(await request(0,{action:'authorize',...first})).status===409);
  await request(0,{action:'leave',...first});check('迟到退出不影响新房间',(await request(0,{action:'authorize',...joined.body})).status===200);
  const snapshot=(await request(0,{action:'list'})).body;check('不暴露密码与哈希',!JSON.stringify(snapshot).includes(password)&&snapshot.rooms.every(room=>!Object.hasOwn(room,'password')));
  await request(2,{action:'invite',...target,userId:users[1].id});check('邀请不绕过密码',(await request(1,{action:'join',roomId:target.roomId})).status===403);
  const second=(await request(1,{action:'join',roomId:target.roomId,password})).body;
  check('非房主不能移出成员',(await request(1,{action:'kick',...second,userId:users[0].id})).status===403);
  check('房主可以移出成员',(await request(2,{action:'kick',...target,userId:users[1].id})).status===200);
  check('被移出成员不能续签',(await request(1,{action:'authorize',...second})).status===409);
  await request(0,{action:'leave',...joined.body});await request(2,{action:'leave',...target});check('最后离开回收房间',!(await request(0,{action:'list'})).body.rooms.length);
  console.log(JSON.stringify({checks}));
 }finally{service.close();await new Promise(ok=>server.close(ok));await new Promise(ok=>db.close(ok));}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
