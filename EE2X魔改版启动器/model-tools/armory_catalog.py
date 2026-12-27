import os
"""从原游戏全部UnitType、时代升级和UnitModel生成武备库目录。"""
from collections import defaultdict
from pathlib import Path
import csv
import hashlib
import io
import json
import re
import sys
import inspect
import logging
import time
import zipfile
from PIL import Image
sys.path.insert(0, str(Path(__file__).resolve().parent))
from game_unit_names import GameUnitNames, blocks, field, clean, chinese
from game_resources import GameResources, GAME, ROOT
from armory_countries import ArmoryCountries
from armory_relations import ArmoryRelations, SCHEMA, REVISION, number

sys.path.insert(0, str(Path(__file__).resolve().parent / 'python-deps'))
inspect.getargspec = getattr(inspect, 'getargspec', inspect.getfullargspec)
time.clock = getattr(time, 'clock', time.perf_counter)
from pyffi.formats.nif import NifFormat
logging.getLogger('pyffi').setLevel(logging.CRITICAL)

OUT = ROOT / 'public/armory'
LABELS = {'Idle':'待机','Walk':'行走','Run':'奔跑','Attack':'攻击','Attack1':'攻击','Attack2':'攻击二',
          'Death':'倒下','Flinch':'受击','CaptureAttack1':'近身攻击','Working':'工作','Work':'工作',
          'TakeOff':'起飞','Takeoff':'起飞','Land':'降落','Landing':'降落','Win':'胜利','Celebrate':'庆祝','Build':'建造','Repair':'修理',
          'BeingThrown':'被击飞','ThrownDeath':'击飞倒下'}


def attr(body, key):
    match = re.search(r'(?:^|[\s{;])' + re.escape(key) + r'\s*=\s*("[^"]*"|[^\s{};,\[\]]+)', body, re.I)
    return clean(match[1]) if match else ''


def states(body):
    result = []
    for match in re.finditer(r'\{\s*StateName\s*=\s*([\w]+)', body, re.I):
        depth, cursor = 1, match.end()
        while depth and cursor < len(body):
            depth += (body[cursor] == '{') - (body[cursor] == '}')
            cursor += 1
        text = body[match.end():cursor-1]
        files = re.findall(r'(?i)([\w.\\/-]+\.kf)\b', text)
        events = [{'type': m[1].upper(), 'node': m[2], 'time': float(m[3])}
                  for m in re.finditer(r'Name\s*=\s*(HIDE_NODE|SHOW_NODE)\s+Data\s*=\s*([^\s}]+)\s+KeyTime\s*=\s*([\d.]+)', text, re.I)]
        for i, file in enumerate(dict.fromkeys(files)):
            result.append({'id': match[1] + (f'-{i+1}' if i else ''), 'state': match[1],
                           'label': LABELS.get(match[1], {'Attack':'攻击','Idle':'待机','Walk':'行走'}.get(re.sub(r'\d+$','',match[1]), '其他动作')) + (f' {i+1}' if i else ''),
                           'file': file, 'events': events})
    return result


def text_plain(raw):
    raw=re.sub(r'"+\s*//[^\n]*','',raw)
    return re.sub(r'\n{3,}', '\n\n', re.sub(r'<[^>]*>', '', raw.replace('\\n','\n').replace('\\t',' '))).strip().strip('"')


def category(unit, epoch, data, kind):
    chain, seen = [], set()
    while unit.lower() in data and unit.lower() not in seen:
        seen.add(unit.lower()); item = data[unit.lower()]
        chain.append(item['id'] + ' ' + item.get('rps','')); unit = item.get('parent','')
    value = ' '.join(chain).lower()
    if kind.lower() == 'building' or any(x in value for x in ['building','citycenter','fortress','airport','barrack','wonder']): return '建筑'
    if any(x in value for x in ['antiair','anti_air','airdefense','air_defense']): return '防空'
    if any(x in value for x in ['naval','submarine']): return '海军'
    if any(x in value for x in ['aircraft','helicopter','bomber','fighter','airsuperiority','air_transport']): return '航空'
    if any(x in value for x in ['naval','submarine','battleship','carrier','frigate','destroyer','ship']): return '海军'
    if any(x in value for x in ['citizen','civilian','medic','priest','engineer','scout','spy','transport','merchant','leader','kingregicide']): return '支援'
    if any(x in value for x in ['artillery','siege','mortar','cannon']) or re.search(r'\bram(?:hero)?\b',value): return '火炮'
    if any(x in value for x in ['herc','armored','tank','armor']): return '装甲'
    if any(x in value for x in ['mounted','cavalry']): return '装甲' if epoch and epoch >= 11 else '骑兵'
    if any(x in value for x in ['citizen','civilian','medic','priest','engineer','scout','spy','transport','merchant']): return '支援'
    if any(x in value for x in ['infantry','human','soldier']): return '步兵'
    return '其他'


def generate():
    OUT.mkdir(parents=True, exist_ok=True)
    resources = GameResources(rebuild=True)
    # 科技关系由ArmoryRelations解析；此处只需要文本与原始表，不再重复建立背景模型名称索引。
    names = GameUnitNames(GAME, text_only=True)
    countries = ArmoryCountries(GAME, names)
    relations = ArmoryRelations(GAME, countries)
    units, visuals = relations.units, relations.visuals
    def inherited(table, identifier, prop):
        return relations.inherited(table, identifier, prop)[0]
    def visual_states(identifier, seen=None):
        seen = set() if seen is None else seen
        identifier = identifier.lower()
        if identifier in seen or identifier not in visuals:
            return []
        seen.add(identifier)
        item = visuals[identifier]
        combined = {a['id']: a for a in visual_states(item.get('parent', ''), seen)}
        replaced = set(re.findall(r'StateName\s*=\s*(\w+)', item.get('body', ''), re.I))
        combined = {key: action for key, action in combined.items() if action['state'] not in replaced}
        for action in states(item.get('body', '')):
            combined[action['id']] = action
        return list(combined.values())
    sprites={}
    for relative in ['zips/db.zip','zips/db_155.zip','zips_ee2x/EE2X_db.zip','zips_ee2x/EE2X_db_156.zip']:
        path=GAME/relative
        if not path.exists():continue
        with zipfile.ZipFile(path) as archive:
            for member in archive.namelist():
                if not member.lower().endswith('.csv') or 'sprite_unit' not in member.lower():continue
                text=archive.read(member).decode('utf-8-sig',errors='replace')
                for row in csv.reader(io.StringIO(text),skipinitialspace=True):
                    if len(row)<6 or row[0].strip().startswith('//'):continue
                    try:sprites[clean(row[0]).lower()]={'file':clean(row[1]),'crop':[int(clean(x)) for x in row[2:6]]}
                    except ValueError:pass
    icon_cache={};image_cache={};icon_dir=OUT/'icons';icon_dir.mkdir(exist_ok=True)
    def icon_url(key):
        if not key:return ''
        if key in icon_cache:return icon_cache[key]
        sprite=sprites.get(key.lower(),{'file':key+'.tga','crop':None})
        file=resources.resolve(sprite['file']);url=''
        if file:
            try:
                if file not in image_cache:
                    try:image_cache[file]=resources.image(file,NifFormat)
                    except Exception:image_cache[file]=None
                image=image_cache[file]
                if image is None:
                    icon_cache[key]=''
                    return ''
                if sprite['crop']:
                    x,y,w,h=sprite['crop'];image=image.crop((x,y,x+w,y+h))
                dest=hashlib.sha256(key.encode()).hexdigest()[:20]+'.png';image.save(icon_dir/dest);url='/armory/icons/'+dest
            except Exception:pass
        icon_cache[key]=url
        return url
    entries = []
    max_epoch = max((r['epoch'] for r in relations.rows), default=15)
    issues = list(relations.issues)
    region_labels = [('_we', '西欧样式', 'western'), ('_fe', '东亚样式', 'fareast'),
                     ('_me', '中东样式', 'middleeast'), ('_am', '美洲样式', 'mesoamer'), ('_af', '非洲样式', 'african')]
    for row in relations.rows_for_catalog():
        unit_id = row['unitId'].lower()
        epoch = row['epoch']
        visual = row.get('visual') or inherited(units, unit_id, 'visual')
        if not visual and unit_id in visuals and not row.get('upgradeId'):
            visual = visuals[unit_id]['id']
        model, visual_source, visual_definition = relations.inherited(visuals, visual, 'model')
        model_key = resources.resolve(model, regional=False) if model else ''
        variants = []
        if model_key:
            variants.append({'id': model_key, 'label': '默认模型', 'region': ''})
        stem = Path(model.replace('\\', '/')).stem.lower() if model else ''
        for suffix, label, region in region_labels:
            alternate = resources.resolve(stem + suffix + '.nif', regional=False) if stem else ''
            if alternate and alternate not in [v['id'] for v in variants]:
                variants.append({'id': alternate, 'label': label, 'region': region})
        affiliation = relations.affiliation(row)
        if not model_key and variants:
            region = next((g for g, civs in countries.groups.items() if set(affiliation['countries']) and set(affiliation['countries']) <= civs), '')
            model_key = next((v['id'] for v in variants if v['region'] == region), variants[0]['id'])
        name_key = row.get('nameKey') or inherited(units, unit_id, 'display') or inherited(units, unit_id, 'scenario')
        display = names.texts.get(name_key.lower())
        name = text_plain(display[0]) if display and chinese(display[0]) else f'未收录中文名（{row["unitId"]}）'
        tooltip_key = row.get('tooltip') or inherited(units, unit_id, 'tooltip')
        tip = names.texts.get(tooltip_key.lower())
        intro = text_plain(tip[0]) if tip and chinese(tip[0]) else ''
        icon = row.get('iconKey') or inherited(units, unit_id, 'icon')
        status = relations.status(row)
        stats = dict(row['stats'])
        if not row.get('upgradeId'):
            for key, prop in [('hp', 'HitPoints'), ('population', 'popCount')]:
                origin = relations.inherited(units, unit_id, 'body')[0]
                stats[key] = number(attr(origin, prop))
        else:
            population = None
            current, seen = unit_id, set()
            while current in units and current not in seen:
                seen.add(current)
                value = attr(units[current]['body'], 'popCount')
                if value:
                    population = number(value)
                    break
                current = units[current].get('parent', '').lower()
            stats['population'] = population
        future = [r['epoch'] for r in relations.by_row_unit.get(unit_id, []) if r['epoch'] > epoch
                  and relations.status(r) == 'technology' and relations.civs(r['civ']) & set(affiliation['countries'])]
        end = min(future) - 1 if future else max_epoch if epoch else 0
        valid_nodes = [n for n in row.get('nodes', []) if n['epoch'] <= epoch]
        if valid_nodes:
            end = min(end, max(relations.obsolete.get(n['id'].lower(), max_epoch) for n in valid_nodes))
        warnings = []
        if not display or not chinese(display[0]): warnings.append('原定义未关联中文名称')
        if not model: warnings.append('原定义未绑定可读取的外观模型')
        elif not model_key: warnings.append('定义引用的模型资源缺失')
        if affiliation['countryConflict']: warnings.append('升级表CIV与科技节点冲突；归属按科技节点列示，属性仍需核对')
        if epoch != row['declaredEpoch']: warnings.append('时代以科技节点的明确引用为准，原表标注为' + str(row['declaredEpoch']))
        if status == 'unlinked': warnings.append('同年代另有已引用升级，此记录未被科技节点或时代集直接引用')
        key = hashlib.sha256(f'{unit_id}:{epoch}:{visual}:{row.get("civ", "")}:{row.get("upgradeId", "")}'.encode()).hexdigest()[:20]
        actions = [{**a, 'available': bool(resources.resolve(a['file']))} for a in visual_states(visual)]
        refs = []
        for identifier in row.get('upgradeRefs', []):
            definition = relations.upgrade_defs.get(identifier.lower())
            refs.append({'id': identifier, 'source': definition['source'] if definition else '',
                         'kind': definition['kind'] if definition else '', 'available': bool(definition)})
        entry = {'id': key, 'unitId': row['unitId'], 'name': name, 'nameKey': name_key,
                 'category': category(unit_id, epoch, units, row.get('kind', '')), **affiliation,
                 'epoch': epoch, 'epochEnd': max(epoch, end), 'declaredEpoch': row['declaredEpoch'],
                 'epochSource': row['source'], 'upgradeId': row.get('upgradeId', ''),
                 'visual': visual, 'visualDefinition': visual_definition, 'visualSource': visual_source,
                 'model': model_key, 'declaredModel': model, 'modelVariants': variants,
                 'modelSource': resources.origin(model_key) if model_key else '',
                 'icon': icon_url(icon), 'iconKey': icon, 'description': intro,
                 'descriptionKey': tooltip_key, 'descriptionSource': tip[1] if intro else '',
                 'stats': stats, 'statsSource': row['source'], 'definitionStatus': status,
                 'techNodes': row.get('nodes', []), 'epochReferences': row.get('epochReferences', []),
                 'additionalUpgrades': refs, 'warnings': warnings, 'chainIds': [],
                 'actions': actions, 'source': row['source'], 'sourceLine': row.get('line', 0)}
        entries.append(entry)
        for warning in warnings:
            issues.append({'type': warning, 'entryId': key, 'unitId': row['unitId'], 'upgradeId': row.get('upgradeId', ''), 'source': row['source']})
    chains = defaultdict(list)
    for entry in entries:
        if entry['definitionStatus'] == 'technology':
            chains[entry['unitId'].lower()].append(entry)
    for entry in entries:
        if entry['definitionStatus'] == 'technology':
            entry['chainIds'] = [e['id'] for e in sorted(chains[entry['unitId'].lower()], key=lambda e: (e['epoch'], e['id']))
                                 if e['id'] == entry['id'] or set(e['countries']) & set(entry['countries'])]
    options = countries.options()
    for option in options:
        option['region'] = next((g for g, civs in countries.groups.items() if option['id'] in civs), '')
    result = {'schema': SCHEMA, 'relationRevision': REVISION, 'countries': options,
              'unitDefinitions': len(units), 'entryCount': len(entries),
              'technologyEntries': sum(e['definitionStatus'] == 'technology' for e in entries),
              'withModels': sum(bool(e['model']) for e in entries),
              'withChineseDescriptions': sum(bool(e['description']) for e in entries),
              'withActions': sum(any(a['available'] for a in e['actions']) for e in entries),
              'epochs': sorted(set(e['epoch'] for e in entries if e['epoch'])),
              'categories': ['全部', '步兵', '骑兵', '装甲', '火炮', '防空', '航空', '海军', '支援', '建筑', '其他'],
              'sources': relations.sources, 'loadSources': relations.load_sources, 'issues': issues, 'entries': entries}
    destination = OUT / 'catalog.json'
    stage = destination.with_suffix('.json.tmp')
    stage.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    stage.replace(destination)
    print(json.dumps({k:v for k,v in result.items() if k not in ['entries','sources','categories','issues','countries']},ensure_ascii=False),flush=True)


if __name__=='__main__':generate()
