"""独立语音房间升级：隔离验证、基线保护、源码/一致数据库备份及失败回滚。"""
from pathlib import Path
import argparse, hashlib, json, os, shutil, sqlite3, stat, subprocess, time, urllib.request, urllib.error

ADMIN=Path('/opt/ee2x/ee2x_user-admin')
NAMES=['server.js','voice.cjs','voice-rooms.cjs']
def digest(p): return hashlib.sha256(p.read_bytes()).hexdigest() if p.exists() else None
def save(p,value): p.write_text(json.dumps(value,ensure_ascii=False,indent=2));p.chmod(0o600)
def copy_db(source,target):
 with sqlite3.connect('file:'+str(source)+'?mode=ro',uri=True) as src,sqlite3.connect(target) as dst:
  src.backup(dst);assert dst.execute('pragma quick_check').fetchone()[0]=='ok'
def command(*args): return subprocess.run(args,check=True,capture_output=True,text=True).stdout.strip()
def check_sources(stage,manifest):
 for name,value in manifest['baseline'].items(): assert digest(ADMIN/name)==value,'生产基线变化，拒绝覆盖: '+name
 for name,value in manifest['candidate'].items():
  assert digest(stage/name)==value,'候选变化: '+name
  command('node','--check',str(stage/name))
def status(path):
 req=urllib.request.Request('http://127.0.0.1:3001'+path,data=b'{}' if path.endswith('/session') else None,headers={'Content-Type':'application/json'})
 try: response=urllib.request.urlopen(req,timeout=4)
 except urllib.error.HTTPError as e: response=e
 response.read();return response.status

def verify(stage,manifest):
 check_sources(stage,manifest)
 # 单元回归使用媒体替身；隔离SQLite副本和随机loopback端口验证真实SDK授权。
 unit=subprocess.run(['node','--test',str(stage/'tests/voice.test.cjs')],capture_output=True,text=True)
 (stage/'unit-private.log').write_text(unit.stdout+unit.stderr);assert unit.returncode==0,'单元检查失败，查看私有日志'
 qa=stage/'isolated';qa.mkdir(mode=0o700,exist_ok=False)
 copy_db(ADMIN/'users.db',qa/'users.db')
 (qa/'node_modules').symlink_to(ADMIN/'node_modules',target_is_directory=True)
 shutil.copy2(stage/'integration.cjs',qa/'integration.cjs')
 result=subprocess.run(['node',str(qa/'integration.cjs'),str(stage)],cwd=qa,capture_output=True,text=True,timeout=45)
 (stage/'integration-private.log').write_text(result.stdout+result.stderr)
 assert result.returncode==0,'集成检查失败，查看私有日志'
 data=json.loads(result.stdout);assert data['checks'] and all(x['passed'] for x in data['checks'])
 result={'passed':True,'unitPassed':True,'checks':data['checks'],'databaseCopyOnly':True,'mediaControlMock':True,'candidate':manifest['candidate']}
 save(stage/'validation.json',result);print(json.dumps(result,ensure_ascii=False))

def activate(stage,manifest):
 qa=json.loads((stage/'validation.json').read_text());assert qa['passed'] and qa['unitPassed'] and qa['candidate']==manifest['candidate']
 check_sources(stage,manifest)
 backup=Path('/opt/ee2x/backup')/('voice-rooms-'+time.strftime('%Y%m%d-%H%M%S'));backup.mkdir(mode=0o700)
 existed={name:(ADMIN/name).exists() for name in NAMES}
 for name in NAMES:
  if existed[name]:shutil.copy2(ADMIN/name,backup/name)
 copy_db(ADMIN/'users.db',backup/'users.db')
 save(backup/'manifest.json',{'baseline':manifest['baseline'],'candidate':manifest['candidate'],'existed':existed})
 activated=False
 try:
  check_sources(stage,manifest)
  for name in NAMES:
   template=(ADMIN/name) if (ADMIN/name).exists() else (ADMIN/'voice.cjs')
   metadata=template.stat();tmp=ADMIN/(name+'.rooms-next');shutil.copy2(stage/name,tmp)
   tmp.chmod(stat.S_IMODE(metadata.st_mode));os.chown(tmp,metadata.st_uid,metadata.st_gid);os.replace(tmp,ADMIN/name)
  command('systemctl','restart','ee2x-user-admin.service')
  for _ in range(40):
   try:
    if status('/api/voice/session')==401 and status('/api/live-match/sessions')==200:break
   except (OSError,urllib.error.URLError):pass
   time.sleep(.5)
  assert command('systemctl','is-active','ee2x-user-admin.service')=='active'
  assert status('/api/voice/session')==401 and status('/api/live-match/sessions')==200
  assert all(digest(ADMIN/name)==manifest['candidate'][name] for name in NAMES)
  with sqlite3.connect('file:'+str(ADMIN/'users.db')+'?mode=ro',uri=True) as db:
   assert db.execute('pragma quick_check').fetchone()[0]=='ok';users=db.execute('select count(*) from users').fetchone()[0]
  activated=True
 except BaseException:
  for name in NAMES:
   if existed[name]:shutil.copy2(backup/name,ADMIN/name)
   elif (ADMIN/name).exists():(ADMIN/name).unlink()
  command('systemctl','restart','ee2x-user-admin.service')
  raise
 finally:
  result={'activated':activated,'backup':str(backup),'databaseRestored':False,'sourceRollbackOnFailure':not activated,'candidate':manifest['candidate']}
  if activated:result.update(users=users,databaseQuickCheck='ok',existingApiStatus=200,voiceUnauthenticatedStatus=401)
  save(stage/'activation.json',result);print(json.dumps(result,ensure_ascii=False))

if __name__=='__main__':
 parser=argparse.ArgumentParser();parser.add_argument('phase',choices=['verify','activate']);parser.add_argument('stage');args=parser.parse_args()
 stage=Path(args.stage).resolve();assert stage.parent==Path('/opt/ee2x/voice/deployment')
 manifest=json.loads((stage/'manifest.json').read_text());globals()[args.phase](stage,manifest)
