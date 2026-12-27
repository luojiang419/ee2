from pathlib import Path
import hashlib
import json
from PIL import Image

root=Path(__file__).resolve().parent.parent
workspace=root.parents[2]
evidence=workspace/'临时验收/20261025-海军预设绑定修复'
report=json.loads((evidence/'resource-verification.json').read_text(encoding='utf-8'))
checks=[]
for row in report['models']:
    binding=row['binding']
    with Image.open(workspace/'Empire Earth II'/binding['iconSource']) as original:
        x,y,w,h=binding['sprite']['crop']
        expected=original.convert('RGBA').crop((x,y,x+w,y+h))
    with Image.open(evidence/(row['id']+'-original-icon.png')) as actual:
        actual=actual.convert('RGBA')
        assert actual.size==expected.size and actual.tobytes()==expected.tobytes()
    checks.append({'id':row['id'],'size':expected.size,'source':binding['iconSource'],
                   'sprite':binding['sprite'],'pixelsMatch':True,'rgbaSha256':hashlib.sha256(expected.tobytes()).hexdigest()})
(evidence/'icon-pixel-verification.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(checks,ensure_ascii=False))
