"""从本机原始舰模生成第14纪元专用起降定位点，不修改原模型。"""
from pathlib import Path

import struct
folder=Path('zips/graphics/Graphics/tao/graphics_140')
models={}
def deck(stem):
 b=(Path('Empire Earth II')/(Path('zips/graphics_132') if stem.startswith('ND14') else folder)/(stem+'.nifcache')).read_bytes()
 for j,(key,y) in enumerate([(b'tag_birth_01',-9),(b'tag_birth_02',-40),(b'tag_birth_exit',40)],1):
  a=b.index(key)
  assert b.count(key)==1 and struct.unpack_from('<I',b,a-4)[0]==len(key)
  v=b'tag_runway_'+str(j).encode()
  b=b[:a-4]+struct.pack('<I',len(v))+v+b[a+len(key):]
  p=a+len(v)+14
  b=b[:p]+struct.pack('<fff',0,y,9)+b[p+12:]
 name='Deck14_'+stem
 models[folder/(name+'.nifcache')]=b
 return name

for stem in ['Type075_china', 'ND14_Chlxgj01', 'ND14_Chlxgj02', 'moskva']:
 deck(stem)
if __name__=='__main__':
 for k,b in models.items():
  dest=Path('Empire Earth II')/k
  if dest.exists() and dest.read_bytes()!=b:
   raise FileExistsError(dest)
  if not dest.exists(): dest.write_bytes(b)
  print(dest)
