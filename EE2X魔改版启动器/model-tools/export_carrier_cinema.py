import os
"""只读导出航母CG原资产；新增舰艇/预警机，不修改原游戏文件。"""
import importlib.util
import json
import argparse
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from game_resources import GameResources, ROOT, GAME
from model_cache_support import atomic_json


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', choices=['type055a', 'type054a', 'j15', 'fujian', 'kj2000', 'support'])
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location('carrier_converter', Path(__file__).resolve().parent / 'convert-game-models.py')
    converter = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(converter)
    converter.OUT = ROOT / 'public/carrier-cinema'
    converter.OUT.mkdir(parents=True, exist_ok=True)
    resources = GameResources()
    index = {key: [GAME / item['file']] for key, item in resources.items.items() if 'file' in item}
    reports = []
    for model_id, source, name, kind, size in [
        ('type055a', 'Ch055A.nifcache', '055A导弹驱逐舰', 'naval', 6.45),
        ('type054a', 'China054A.nifcache', '054A导弹护卫舰', 'naval', 4.8),
        ('j15', 'J15_y.nifcache', '歼15舰载战斗机', 'aircraft', .81),
        ('fujian', 'ChinaType003.nifcache', '福建舰航空母舰', 'naval', 11.5),
        ('kj2000', 'KJ2000.nifcache', '空警2000岸基协同预警机', 'aircraft', 1.66),
        ('support', 'SupportShip.nifcache', '补给舰（游戏原型号）', 'naval', 7.7),
    ]:
        if args.model and model_id != args.model:
            continue
        reports.append(converter.convert(model_id, source, name, kind, size, index, resources=resources))
    manifest = converter.OUT / 'manifest.json'
    if args.model and manifest.exists():
        previous = json.loads(manifest.read_text(encoding='utf-8')).get('models', [])
        reports = [r for r in previous if r['id'] != args.model] + reports
    atomic_json(manifest, {
        'sourceRoot': str(GAME), 'models': reports,
        'scaleBasis': '山东舰11.3、福建舰11.5展示长度；护航舰与舰载机采用相对外形比例，不是精确工程尺寸。',
        'motion': '起降、编队、尾流和镜头为展示脚本，不冒充原游戏KF或飞行动力学。',
    })


if __name__ == '__main__':
    main()
