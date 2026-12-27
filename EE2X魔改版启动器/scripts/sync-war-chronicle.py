"""把已确认设计同步为独立加载播放器；正式构建仅使用已生成的本地资源。"""
from pathlib import Path
import hashlib,json
ROOT=Path(__file__).resolve().parent.parent
SOURCE=ROOT.parents[2]/'演示项目/武备库烽火长卷加载预览'
svg=(SOURCE/'烽火长卷.svg').read_text(encoding='utf-8')
digest=hashlib.sha256(svg.encode()).hexdigest()
html=(ROOT/'scripts/war-chronicle-player.template.html').read_text(encoding='utf-8').replace('{{SCROLL_SVG}}',svg).replace('{{FOCUS_CAMERA_JS}}',(SOURCE/'focus-camera.js').read_text(encoding='utf-8')).replace('{{DESIGN_SHA}}',digest)
assert '{{' not in html
out=ROOT/'public/loading';out.mkdir(parents=True,exist_ok=True)
(out/'war-chronicle.html').write_text(html,encoding='utf-8')
(ROOT/'src/loading/design-source.json').write_text(json.dumps({'design':'V7 自然左侧退场','sha256':digest,'playerSha256':hashlib.sha256(html.encode()).hexdigest(),'duration':128,'fps':50,'epochs':15},ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps({'bytes':len(html.encode()),'designSha256':digest},ensure_ascii=False))
