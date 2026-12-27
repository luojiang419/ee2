from pathlib import Path
import os,json,hashlib,secrets,ctypes as c,ctypes.wintypes as w,zipfile,sys
q=Path("C:/qa")
a=Path(os.environ['APPDATA'])/'com.ee2x.modlauncher'
assert (q/'ca.cer').exists() and os.environ['USERNAME'].lower()=='administrator'
a.mkdir(exist_ok=True)
def save(p,x): p.write_text(json.dumps(x,ensure_ascii=False,separators=(',',':')),encoding='utf8')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text(encoding='utf-8-sig'))
if 'init' in sys.argv:
 (q/'EmptyGame').mkdir(exist_ok=True)
 save(a/'config.json',dict(gameDir=r'C:\qa\EmptyGame',setupCompleted=True,setupPendingAuth=False,preferredResolution='1280x800',backgroundBlur=7.0,autoConnect=False,closeAction='minimize',userServerUrl='http://127.0.0.1:3001',liveSandboxAutoStart=False,liveFormalLaunchMigrated=True,optionalPluginsMigrated=True,recordingAutoRecord=False,recordingPluginEnabled=False))
 save(a/'user.json',dict(username='ModLab',userId=2012,avatar='',token=secrets.token_hex(),sessionId=secrets.token_hex(),loginTime='2026-12-26T00:00:00Z'))
 class Cred(c.Structure):
  _fields_=list(zip('flags type target comment time size blob persist count attrs alias username'.split(),[w.DWORD,w.DWORD,w.LPWSTR,w.LPWSTR,w.FILETIME,w.DWORD,c.c_void_p,w.DWORD,w.DWORD,c.c_void_p,w.LPWSTR,w.LPWSTR]))
 pw=secrets.token_hex(18)
 (q/'lab-only').write_text(pw)
 b=json.dumps(dict(username='ModLab',password=pw,autoLogin=True)).encode()
 buf=c.create_string_buffer(b)
 cred=Cred(type=1,target='EE2X-Yuanhang-Launcher/AutoLogin/'+hashlib.sha256(str(a).lower().encode()).hexdigest(),size=len(b),blob=c.addressof(buf),persist=2,username='ModLab')
 if not c.windll.advapi32.CredWriteW(c.byref(cred),0):raise c.WinError()
 for id in ('models','sandbox','recording'):
  m=read(q/'plugin-manifest.json')[id]
  z=q/Path(m['remotePath']).name
  assert sha(z)==m['sha256']
  d=a/'plugins'/id/m['version']
  zipfile.ZipFile(z).extractall(d)
  for f in m['files']:assert sha(d/f['path'])==f['sha256'],f['path']
  save(d/'installed.json',dict(version=m['version'],sha256=m['sha256']))
hashes={str(p.relative_to(a)):sha(p) for p in (a/'plugins').rglob('*') if p.is_file()}
if 'init' in sys.argv:save(q/'before.json',hashes)
orig=read(q/'before.json')
print(len(orig),len(hashes),sum(hashes.get(k)!=v for k,v in orig.items()))
config=read(a/'config.json')
print({k:config.get(k) for k in ('preferredResolution','backgroundBlur','closeAction','autoConnect','userServerUrl','setupCompleted','gameDir')})
print({k:read(a/'user.json').get(k) for k in ('username','userId')})
