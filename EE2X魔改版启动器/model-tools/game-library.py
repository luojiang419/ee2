import os
"""只读扫描游戏模型/原图标；按用户选择转换到预览缓存。"""
from pathlib import Path
import argparse
import hashlib
import importlib.util
import json
import re
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from PIL import Image
from game_unit_names import GameUnitNames
from game_resources import GameResources, game_files
from naval_preset_bindings import resolve_naval_bindings

ROOT = Path(os.environ['EE2X_MODEL_CACHE']).resolve()
GAME = Path(os.environ['EE2X_GAME_ROOT']).resolve()
PUBLIC = ROOT / 'public'
CATALOG = PUBLIC / 'game-library' / 'catalog.json'
ALIASES = {
    'ticonderoga': ('', '提康德罗加（旧同名备用模型）', 'icon_unit_Ticonderoga.tga', '海军'),
    'ticonderogacruiser14': ('ticonderoga', '提康德罗加级 巡洋舰', 'icon_unit_TiconderogaCruiser14.tga', '海军'),
    'tu160': ('tu160', '图-160 战略轰炸机', 'icon_unit_Tu160.tga', '航空'),
    'leopard2a6': ('leopard2a6', '豹2A6 主战坦克', 'icon_unit_Leopard2A6.tga', '陆地'),
    'ch055': ('type055', '055型 导弹驱逐舰', 'icon_unit_055.tga', '海军'),
    'f22a': ('f22', 'F-22 猛禽', 'icon_unit_F22.tga', '航空'),
    'j20b': ('j20', '歼-20', 'icon_unit_J20.tga', '航空'),
    'f35b': ('f35', 'F-35B 闪电 II', 'icon_unit_F35B.tga', '航空'),
    'su57': ('su57', '苏-57', 'icon_unit_Su57.tga', '航空'),
    'hq9': ('hq9', '红旗-9 防空系统', 'icon_unit_hq9x.tga', '防空'),
    'shandong': ('shandong', '山东舰 航空母舰', 'icon_unit_ChinaCarrier.tga', '海军'),
    'china_t99a': ('game99a', '99A 主战坦克', 'icon_unit_China_T99A.tga', '陆地'),
    'x47': ('x47', 'X-47 无人机', 'icon_unit_X47.tga', '航空'),
    'j20s': ('', '歼-20S', 'icon_unit_J20S.tga', '航空'),
    'j20naval': ('', '歼-20 舰载型（游戏）', 'icon_unit_J20Naval.tga', '航空'),
    'liaoningcarrier': ('', '辽宁舰', 'icon_unit_liaoningCarrier.tga', '海军'),
    'kj2000': ('', '空警-2000', 'icon_unit_KJ2000.tga', '航空'),
}
MODEL_NAMES = {'airbus320': '空中客车A320客机'}


def background_category(names, resolved, fallback):
    """复用目录生成时已解析的单位继承，避免为添加背景解码整套武备库动作。"""
    chain, seen = [], set()
    for record in resolved['evidence']:
        unit = record.get('unit', '').lower()
        while unit in names.units and unit not in seen:
            seen.add(unit)
            chain.append(unit)
            unit = names.units[unit].get('parent', '').lower()
    value = ' '.join(chain)
    groups = [
        ('建筑', ['building','citycenter','fortress','airport','barrack','wonder']),
        ('防空', ['antiair','anti_air','airdefense','air_defense']),
        ('海军', ['naval','submarine']),
        ('航空', ['aircraft','helicopter','bomber','fighter','airsuperiority','air_transport']),
        ('海军', ['battleship','carrier','frigate','destroyer','ship']),
        ('陆地', ['tank','armor','armored','herc','infantry','human','soldier','mounted','cavalry','artillery','siege','mortar','cannon','citizen','civilian','medic','engineer','scout','transport']),
    ]
    return next((label for label, words in groups if any(word in value for word in words)), fallback)


def make_catalog():
    unit_names = GameUnitNames(GAME)
    resources = GameResources()
    bindings = resolve_naval_bindings(GAME, resources, unit_names)
    bound_models = {Path(value['modelKey']).stem.lower():(key,value) for key,value in bindings.items()}
    evidence = {}
    models = []
    files = {}
    for p in game_files():
        if not p.is_file():
            continue
        if p.suffix.lower() in ['.tga', '.dds']:
            files.setdefault(p.name.lower(), p)
        if p.suffix.lower() == '.nifcache':
            models.append(p)
    result = []
    icon_dir = PUBLIC / 'game-icons'
    icon_dir.mkdir(parents=True, exist_ok=True)
    for p in models:
        stem = p.stem
        # 特效/损毁碎片并非可独立装备；保留建筑、单位及其他完整外观。
        if re.search(r'^(fx_|expl|cliff)|damage|destroyed|flyingparts', stem, re.I):
            continue
        relative = p.relative_to(GAME).as_posix()
        key = hashlib.sha256(relative.lower().encode()).hexdigest()[:20]
        bound = bound_models.get(stem.lower())
        binding = bound[1] if bound else None
        alias = (bound[0], binding['name'], binding['sprite']['file'], '海军') if bound else ALIASES.get(stem.lower())
        model_id = alias[0] if alias and alias[0] else 'game-' + key
        name = alias[1] if alias else stem
        category = alias[3] if alias else '建筑' if re.search(r'^bld_|building|house|temple', stem, re.I) else '其他'
        candidates = [alias[2]] if alias else []
        candidates += ['icon_unit_' + stem + '.tga', 'icon_unit_' + stem + '.dds', 'icon_' + stem + '.tga']
        icon_source = next((files[n.lower()] for n in candidates if n.lower() in files), None)
        icon = ''
        if icon_source:
            try:
                with Image.open(icon_source) as im:
                    im.convert('RGBA').save(icon_dir / (key + '.png'))
                icon = '/game-icons/' + key + '.png'
            except Exception:
                icon_source = None
        if binding:
            image = resources.image(binding['sprite']['file'])
            x,y,width,height = binding['sprite']['crop']
            image.crop((x,y,x+width,y+height)).save(icon_dir / ('preset-' + model_id + '.png'))
            icon = '/game-icons/preset-' + model_id + '.png'
        resolved = unit_names.resolve(stem, binding['iconSource'] if binding else str(icon_source) if icon_source else '')
        status = 'game' if resolved else 'alias' if alias or stem.lower() in MODEL_NAMES else 'missing'
        if resolved:
            name = resolved['name']
            category = background_category(unit_names, resolved, category)
            records = []
            seen = set()
            for record in resolved['evidence']:
                if record['name'] not in seen:
                    records.append(record)
                    seen.add(record['name'])
            evidence[key] = {'model': relative, 'unitNames': resolved['unitNames'], 'sources': records}
        elif stem.lower() in MODEL_NAMES:
            name = MODEL_NAMES[stem.lower()]
        elif not alias:
            name = '未收录中文名称的模型'
        result.append({'id': key, 'modelId': model_id, 'name': name, 'code': stem,
                       'nameStatus': status, 'unitNames': resolved['unitNames'] if resolved else [],
                       'category': category, 'epoch': min((int(e['epoch']) for e in resolved['evidence'] if str(e.get('epoch','')).isdigit() and int(e['epoch']) > 0), default=14) if resolved else 14,
                       'source': relative, 'icon': icon, 'presetBinding': binding,
                       'iconSource': binding['iconSource'] if binding else icon_source.relative_to(GAME).as_posix() if icon_source else '',
                       'bytes': p.stat().st_size, 'builtin': bool(alias and alias[0])})
    result.sort(key=lambda row: (not row['builtin'], not bool(row['icon']), row['nameStatus'] == 'missing', row['code'].casefold()))
    CATALOG.parent.mkdir(parents=True, exist_ok=True)
    CATALOG.write_text(json.dumps({'backgroundCatalogVersion': 4, 'rootName': 'Empire Earth II', 'count': len(result),
                                  'iconCount': sum(bool(x['icon']) for x in result),
                                  'chineseNameCount': sum(x['nameStatus'] != 'missing' for x in result),
                                  'gameUnitNameCount': sum(x['nameStatus'] == 'game' for x in result), 'models': result},
                                 ensure_ascii=False, indent=2), encoding='utf-8')
    (CATALOG.parent / 'preset-bindings.json').write_text(json.dumps(bindings,ensure_ascii=False,indent=2),encoding='utf-8')
    (CATALOG.parent / 'unit-name-evidence.json').write_text(json.dumps({'databases': unit_names.sources, 'models': evidence}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'models': len(result), 'icons': sum(bool(x['icon']) for x in result), 'gameUnitNames': sum(x['nameStatus'] == 'game' for x in result), 'named': sum(x['nameStatus'] != 'missing' for x in result)}))


def import_model(key):
    rows = json.loads(CATALOG.read_text(encoding='utf-8'))['models']
    row = next((x for x in rows if x['id'] == key), None)
    if not row:
        raise ValueError('所选游戏模型不存在，请刷新目录')
    # 分类来自游戏单位定义；陆地兵种统一归入背景库陆地类别。
    armory_path = PUBLIC / 'armory/catalog.json'
    matches = [e for e in json.loads(armory_path.read_text(encoding='utf-8'))['entries']
               if e['model'].lower() == row['code'].lower()+'.nifcache' and e['category'] != '其他'] if armory_path.exists() else []
    epoch = min((e['epoch'] for e in matches if e['epoch']>0),default=row.get('epoch',14))
    if matches:
        category = matches[0]['category']
        row = {**row,'category':'陆地' if category in ['步兵','骑兵','装甲','火炮','支援'] else category}
    cache = PUBLIC / 'game-imports'
    cache.mkdir(exist_ok=True)
    metadata = cache / (key + '.json')
    if metadata.exists() and (PUBLIC / 'game-assets' / (row['modelId'] + '.glb') if row['builtin'] else cache / (key + '.glb')).exists():
        cached = json.loads(metadata.read_text(encoding='utf-8'))
        counts = re.findall(r'\d[\d,]*', cached.get('assetDetail', ''))
        detail = f"{counts[0]} 三角面 · {counts[1]} 个原网格" if len(counts) >= 2 else cached.get('assetDetail', '游戏原模型')
        cached.update(icon=row['icon'],assetDetail=detail, description='游戏原模型与原贴图。' + ('游戏未提供可匹配图标。' if not row['icon'] else ''), name=row['name'] if row['nameStatus'] != 'missing' else row['code'] + '（中文名未收录）', unitNames=row['unitNames'], nameStatus=row['nameStatus'], category=row['category'],epoch=epoch)
        if row.get('presetBinding'):
            binding=row['presetBinding']
            report=next(x for x in json.loads((PUBLIC/'game-assets/manifest.json').read_text(encoding='utf-8'))['models'] if x['id']==row['modelId'])
            cached.update(bindingRevision=binding['revision'],presetBinding=binding,epoch=14,icon=row['icon'],code=row['code'],kind='naval',provenance=row['source'],
                          assetDetail=f"{report['triangles']:,} 三角面 · {report['parts']} 个原网格",
                          description='第14时代升级定义对应的游戏原模型与原图标。')
        metadata.write_text(json.dumps(cached, ensure_ascii=False), encoding='utf-8')
        print(json.dumps(cached, ensure_ascii=False))
        return
    if row['builtin']:
        report = next(x for x in json.loads((PUBLIC / 'game-assets/manifest.json').read_text(encoding='utf-8'))['models'] if x['id'] == row['modelId'])
        url = '/game-assets/' + row['modelId'] + '.glb'
    else:
        spec = importlib.util.spec_from_file_location('game_converter', Path(__file__).resolve().parent / 'convert-game-models.py')
        converter = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(converter)
        converter.OUT = cache
        index = {}
        for p in game_files():
            if p.is_file() and p.suffix.lower() in ['.nifcache', '.tga', '.dds']:
                index.setdefault(p.name.lower(), []).append(p)
        # 使用扫描时确切路径，避免同名模型误选。
        chosen = (GAME / row['source']).resolve()
        if not chosen.is_relative_to(GAME.resolve()):
            raise ValueError('模型路径超出游戏目录')
        index[chosen.name.lower()] = [chosen]
        kind = 'aircraft' if row['category'] == '航空' else 'rigid'
        report = converter.convert(key, chosen.name, row['name'], kind, 9.6, index)
        url = '/__game-assets/assets/' + key + '.glb'
    result = {'id': row['modelId'], 'name': row['name'] if row['nameStatus'] != 'missing' else row['code'] + '（中文名未收录）', 'code': row['code'], 'english': row['code'].upper(),
              'unitNames': row['unitNames'], 'nameStatus': row['nameStatus'],
              'category': row['category'], 'epoch':epoch,'country': '', 'kind': 'naval' if row['category']=='海军' else report['kind'], 'source': 'game',
              'icon': row['icon'], 'modelUrl': url, 'defaultScale': 1.3,
              'assetDetail': f"{report['triangles']:,} 三角面 · {report['parts']} 个原网格",
              'description': '游戏原模型与原贴图。' + ('游戏未提供可匹配图标。' if not row['icon'] else ''),
              'provenance': row['source'], 'sourceFiles': [report['source'],*[t['source'] for t in report.get('textures',[])]]}
    if row.get('presetBinding'):
        result.update(bindingRevision=row['presetBinding']['revision'],presetBinding=row['presetBinding'],epoch=14,description='第14时代升级定义对应的游戏原模型与原图标。')
    metadata.write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--catalog', action='store_true')
    parser.add_argument('--import-model')
    args = parser.parse_args()
    try:
        if args.catalog:
            make_catalog()
        elif args.import_model:
            import_model(args.import_model)
    except Exception as e:
        print(json.dumps({'error': str(e)}, ensure_ascii=False), file=sys.stderr)
        sys.exit(1)
