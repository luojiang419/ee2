"""服务器隔离验收：生产数据库一致副本；随机loopback端口；媒体控制使用显式替身。"""
from pathlib import Path
import sqlite3, shutil, os, subprocess, time, json, urllib.request, urllib.error, secrets, hashlib

base=Path('/opt/ee2x/voice/deployment')
admin=Path('/opt/ee2x/ee2x_user-admin')
qa=base/('qa-'+secrets.token_hex(6));qa.mkdir(mode=0o700)
app=qa/'admin';app.mkdir();(qa/'voice').symlink_to('/opt/ee2x/voice',target_is_directory=True)
for p in admin.iterdir():
 if p.is_file() and p.suffix in ['.js','.cjs','.html','.json']:shutil.copy2(p,app/p.name)
(app/'node_modules').symlink_to(admin/'node_modules',target_is_directory=True)
for name in ['server.js','identity-routes.js','voice.cjs']:shutil.copy2(base/name,app/name)
with sqlite3.connect('file:'+str(admin/'users.db')+'?mode=ro',uri=True) as source,sqlite3.connect(app/'users.db') as target:source.backup(target)
token=secrets.token_hex(32)
with sqlite3.connect(app/'users.db') as db:
 ident=db.execute('SELECT id FROM users LIMIT 1').fetchone()[0]
 db.execute("UPDATE users SET token='',launcher_status='离线'")
 db.execute("UPDATE users SET token=?, launcher_status='大厅', last_seen=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?",(token,ident))
 assert db.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
server=(app/'server.js').read_text()
for old,new in [("apiServer.listen(PORT, () => {","apiServer.listen(0, '127.0.0.1', () => { require('fs').writeFileSync('qa-api-port.txt',String(apiServer.address().port));"),("adminServer.listen(3002, () => {","adminServer.listen(0, '127.0.0.1', () => { require('fs').writeFileSync('qa-admin-port.txt',String(adminServer.address().port));")]:
 assert server.count(old)==1;server=server.replace(old,new,1)
(app/'server.js').write_text(server)
# 仅隔离进程的媒体控制替身，防止QA的sweeper触碰正式房间；签发使用真实SDK。
voice=(app/'voice.cjs').read_text()+"""
const realRegisterVoice=module.exports.registerVoice;
module.exports.registerVoice=(app,options)=>{
 const sdk=require('../voice/node_modules/livekit-server-sdk');
 class IsolatedRoomServiceClient {async listRooms(){return [];} async removeParticipant(){} }
 return realRegisterVoice(app,{...options,sdk:{...sdk,RoomServiceClient:IsolatedRoomServiceClient}});
};
"""
(app/'voice.cjs').write_text(voice)
env=os.environ.copy()
for line in Path('/etc/ee2x-voice.env').read_text().splitlines():
 if '=' in line:
  k,v=line.split('=',1);env[k]=v.strip('"')
env.update(EE2X_USER_DB_PATH=str(app/'users.db'),EE2X_DIAGNOSTIC_DB_PATH=str(app/'diagnostic-events.db'))
log=(qa/'process.log').open('w');child=subprocess.Popen(['node','server.js'],cwd=app,env=env,stdout=log,stderr=log)
checks=[]
def check(name,value):
 checks.append({'name':name,'passed':bool(value)})
 if not value:raise RuntimeError(name)
def request(path,headers=None,body=None):
 req=urllib.request.Request(url+path,data=None if body is None else json.dumps(body).encode(),headers=headers or {})
 try:r=urllib.request.urlopen(req,timeout=8)
 except urllib.error.HTTPError as error:r=error
 data=r.read();return r.status,json.loads(data) if data else None
try:
 for _ in range(100):
  if child.poll() is not None:raise RuntimeError('候选账号进程提前退出，检查服务器私有QA日志')
  if (app/'qa-api-port.txt').exists() and (app/'qa-admin-port.txt').exists():break
  time.sleep(.1)
 port=int((app/'qa-api-port.txt').read_text());url=f'http://127.0.0.1:{port}'
 check('候选使用系统分配独立端口',port not in [80,443,8443,3001,3002,9444,7880,7881])
 status,sessions=request('/api/live-match/sessions');check('现有对局查询保持可用',status==200 and isinstance(sessions,(dict,list)))
 headers={'Content-Type':'application/json'}
 check('未认证401',request('/api/voice/session',headers,{})[0]==401)
 headers['Authorization']='Bearer '+token
 check('旧传输426',request('/api/voice/session',headers,{})[0]==426)
 headers['X-EE2X-Voice-Transport']='pinned-v1'
 status,result=request('/api/voice/session',headers,{})
 check('新协议授权真实SDK签发大厅凭据',status==200 and result.get('room')=='ee2x-lobby' and result.get('url')=='wss://115.231.35.105:9444' and result.get('token','').count('.')==2)
 with sqlite3.connect(app/'users.db') as db:db.execute("UPDATE users SET launcher_status='游戏中' WHERE id=?",(ident,))
 check('游戏状态无可信队伍时拒绝大厅',request('/api/voice/session',headers,{})[0]==409)
 check('主动退出正常',request('/api/voice/session',headers,{'leave':True})[0]==200)
finally:
 child.terminate()
 try:child.wait(timeout=10)
 except subprocess.TimeoutExpired:child.kill();child.wait()
 log.close()
 result={'checks':checks,'isolatedDatabase':True,'mediaControlMock':True,'qaDirectory':str(qa),'candidateHashes':{n:hashlib.sha256((base/n).read_bytes()).hexdigest() for n in ['server.js','identity-routes.js','voice.cjs']}}
 (base/'candidate-validation.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
 print(json.dumps(result,ensure_ascii=False))
