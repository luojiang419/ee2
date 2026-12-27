import json,hashlib,pathlib
base=pathlib.Path('staging/multi')
d=json.loads((base/'launcher/文件校验.json').read_text(encoding='utf8'))
assert d['version']=='2.0.15'
for f in d['files']:
 p=base/'launcher'/f['path']
 assert p.stat().st_size==f['bytes'] and hashlib.file_digest(p.open('rb'),'sha256').hexdigest()==f['sha256']
print('launcher',d['version'],len(d['files']))
m=json.loads((base/'library/manifest.json').read_text(encoding='utf8'))
b=json.loads(pathlib.Path("installer/baselines.json").read_text(encoding='utf8'))
for id,files in m.items():
 assert id in b
 keys=[k for k in files if k.lower().endswith('.nifcache')]
 assert len(keys)>=2727
 for k in keys:
  part='common' if m['mod'].get(k)==m['yuanhang'].get(k) else id
  p=base/'library'/part/k
  assert hashlib.sha256(p.read_bytes()).hexdigest()==files[k],k
 print(id,b[id],len(files),len(keys))
