"""将已核验的游戏原图标保留在前端资源中；普通构建不读取游戏或运行Python转换。"""
from pathlib import Path
import argparse
import hashlib
import json
import shutil

ROOT = Path(__file__).resolve().parent.parent


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--source', type=Path, required=True)
    args = parser.parse_args()
    destination = ROOT / 'public/game-icons'
    destination.mkdir(parents=True, exist_ok=True)
    rows = []
    for source in sorted(args.source.glob('*.png')):
        raw = source.read_bytes()
        if raw[:8] != b'\x89PNG\r\n\x1a\n':
            raise ValueError('非PNG图标：' + source.name)
        shutil.copyfile(source, destination / source.name)
        rows.append({'file': source.name, 'bytes': len(raw), 'sha256': hashlib.sha256(raw).hexdigest()})
    assert {'preset-ticonderoga.png', 'preset-type055.png'} <= {r['file'] for r in rows}
    (ROOT / 'src/lib/bundled-model-icons.json').write_text(json.dumps([r['file'] for r in rows]), encoding='utf-8')
    (destination / 'manifest.json').write_text(json.dumps({'source': '游戏原图标；包含14时代两舰Sprite裁剪', 'files': rows}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'icons': len(rows), 'bytes': sum(r['bytes'] for r in rows)}))


if __name__ == '__main__':
    main()
