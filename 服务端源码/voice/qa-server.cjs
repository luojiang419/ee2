// 仅用于本机集成验收：隔离玩家夹具，不连接生产用户库。
const express = require('express');
const { registerVoice } = require('../user-admin/voice.cjs');
const app = express(); app.use(express.json());
app.use((req,res,next)=>{res.set('Access-Control-Allow-Origin','http://127.0.0.1:1421');res.set('Access-Control-Allow-Headers','authorization,content-type');if(req.method==='OPTIONS')return res.sendStatus(204);next();});
let scenario = 'lobby';
let nativeControl = { sequence: 0 };
const users = Array.from({length:3},(_,i)=>({id:i+1,username:`测试玩家${i+1}`,token:`test-player-${i+1}`}));
app.post('/api/login',(req,res)=>res.json({success:true,token:users[0].token,user:{id:1,username:users[0].username,avatar:''},sessionId:'voice-local-qa-only'}));
function sessions() {
  if(scenario==='lobby'||scenario==='waiting') return [];
  return [{sessionKey:'a'.repeat(64),receivedAt:new Date().toISOString(),players:users.map(u=>({
    accountId:u.id,identityStatus:'confirmed',teamId:u.id===3?'1':'0',isObserver:false,isComputer:false
  }))}];
}
const service = registerVoice(app, {
  getQuery:async(_, [token])=>{const u=users.find(u=>u.token===token);return u&&{...u,
    launcher_status:scenario==='lobby'?'大厅':'游戏中',last_seen:new Date().toISOString()};},
  listLiveSessions:async()=>sessions(),
  env:{EE2X_VOICE_URL:process.env.EE2X_QA_VOICE_URL||'ws://127.0.0.1:7880',EE2X_VOICE_API_KEY:'devkey',EE2X_VOICE_API_SECRET:'secret'}
});
app.post('/qa/scenario',async(req,res)=>{scenario=req.body.scenario;await service.sweep();res.json({scenario});});
app.get('/qa/state',(_,res)=>res.json({scenario,active:service.active.size}));
app.get('/qa/native-control',(_,res)=>res.json(nativeControl));
app.post('/qa/native-control',(req,res)=>{nativeControl={...req.body,sequence:nativeControl.sequence+1};res.json(nativeControl);});
const server=app.listen(17883,'127.0.0.1',()=>console.log('隔离语音夹具 http://127.0.0.1:17883'));
process.on('SIGINT',()=>{service.close();server.close();process.exit();});
