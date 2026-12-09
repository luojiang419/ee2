"""激活已验证的最小生产补丁；备份源码/一致数据库，失败回滚源码，绝不回灌数据库。"""
from pathlib import Path
import hashlib, shutil, sqlite3, subprocess, time, json, urllib.request, urllib.error, os

admin=Path('/opt/ee2x/ee2x_user-admin');stage=Path('/opt/ee2x/voice/deployment')
baseline={'server.js':'71f2cecdb8f79e81891c1cb5df9ae0f5f919a98ec45e62192a217c0aecd14689','identity-routes.js':'647d823452ac50cc7e495ae4649393356ac93c3d0d3d14c9b1ce740470bbae8f'}
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
qa=json.loads((stage/'candidate-validation.json').read_text())
assert len(qa['checks'])>=7 and all(c['passed'] for c in qa['checks']),'候选隔离验证未通过'
for n,h in baseline.items():assert digest(admin/n)==h,'生产基线改变，停止'
for n,h in qa['candidateHashes'].items():assert digest(stage/n)==h,'候选验证后被修改，停止'
for n in qa['candidateHashes']:subprocess.run(['node','--check',str(stage/n)],check=True)
backup=Path('/opt/ee2x/backup')/('team-voice-'+str(int(time.time())));backup.mkdir(mode=0o700)
names=['server.js','identity-routes.js','voice.cjs']
exists={n:(admin/n).exists() for n in names}
for n in names:
 if exists[n]:shutil.copy2(admin/n,backup/n)
drop=Path('/etc/systemd/system/ee2x-user-admin.service.d/team-voice.conf')
drop_exists=drop.exists()
if drop_exists:shutil.copy2(drop,backup/'team-voice.conf')
with sqlite3.connect('file:'+str(admin/'users.db')+'?mode=ro',uri=True) as source,sqlite3.connect(backup/'users.db') as target:
 source.backup(target);assert target.execute('PRAGMA integrity_check').fetchone()[0]=='ok'
manifest={'backup':str(backup),'sourceExisted':exists,'dropinExisted':drop_exists,'baseline':baseline,'candidate':qa['candidateHashes']}
(backup/'manifest.json').write_text(json.dumps(manifest,indent=2))
def command(*args):return subprocess.run(args,check=True,capture_output=True,text=True).stdout
def status(path,post=False):
 req=urllib.request.Request('http://127.0.0.1:3001'+path,data=b'{}' if post else None,headers={'Content-Type':'application/json'})
 try:r=urllib.request.urlopen(req,timeout=8)
 except urllib.error.HTTPError as error:r=error
 r.read();return r.status
activated=False
try:
 for n in names:
  temp=admin/(n+'.voice-next');shutil.copy2(stage/n,temp);os.replace(temp,admin/n)
 drop.parent.mkdir(parents=True,exist_ok=True);drop.write_text('[Service]\nEnvironmentFile=/etc/ee2x-voice.env\n')
 command('systemctl','daemon-reload');command('systemctl','restart','ee2x-user-admin.service')
 for _ in range(30):
  try:
   if status('/api/voice/session',True)==401:break
  except (OSError,urllib.error.URLError):pass
  time.sleep(.3)
 assert command('systemctl','is-active','ee2x-user-admin.service').strip()=='active'
 assert status('/api/voice/session',True)==401
 assert status('/api/live-match/sessions')==200
 assert all(digest(admin/n)==qa['candidateHashes'][n] for n in names)
 with sqlite3.connect('file:'+str(admin/'users.db')+'?mode=ro',uri=True) as db:assert db.execute('PRAGMA quick_check').fetchone()[0]=='ok'
 activated=True
except BaseException:
 for n in names:
  if exists[n]:shutil.copy2(backup/n,admin/n)
  elif (admin/n).exists():(admin/n).unlink()
 if drop_exists:shutil.copy2(backup/'team-voice.conf',drop)
 elif drop.exists():drop.unlink()
 command('systemctl','daemon-reload');command('systemctl','restart','ee2x-user-admin.service')
 raise
finally:
 result={**manifest,'activated':activated,'databaseRestored':False,'restartedExistingServiceOnly':True}
 (stage/'activation-result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
