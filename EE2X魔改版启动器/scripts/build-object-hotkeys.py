"""按当前游戏的实际加载清单、生产树与UnitType补齐独立生产绑定；不写游戏文件。"""
from pathlib import Path
from collections import defaultdict
import argparse
import hashlib
import json
import re
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'model-tools'))
from armory_relations import ArmoryRelations
from game_unit_names import GameUnitNames


def build(game):
    catalog_path = ROOT / 'src/hotkeys/catalog.json'
    catalog = json.loads(catalog_path.read_text('utf-8'))
    hidden = {unit.lower() for unit in json.loads((ROOT / 'src/hotkeys/hidden-objects.json').read_text('utf-8'))}
    catalog['keys'] = [key for key in catalog['keys'] if not key.get('extension')]
    relations = ArmoryRelations(game, None)
    names = GameUnitNames(game, text_only=True)
    maps = {item['id'] for item in catalog['maps']}
    node_displays = defaultdict(list)
    for _, row in relations.csv_rows(relations.files['techtree/dbtechtreenode.csv'][0]):
        if len(row) >= 27 and row[11] and row[1].lower() in names.texts:
            node_displays[row[11].lower()].append(row[1])

    def chain(identifier):
        result = []
        while identifier.lower() in relations.units and identifier.lower() not in result:
            result.append(identifier.lower())
            identifier = relations.units[identifier.lower()].get('parent', '')
        return result

    def label(identifier):
        for ancestor in chain(identifier):
            unit = relations.units[ancestor]
            for field in ('display', 'scenario'):
                value = names.texts.get(unit.get(field, '').lower())
                if value:
                    return re.sub(r'<[^>]*>', '', value[0]).strip()
        if node_displays[identifier.lower()]:
            return names.texts[node_displays[identifier.lower()][0].lower()][0]
        return identifier

    def display_id(identifier):
        for ancestor in chain(identifier):
            unit = relations.units[ancestor]
            for field in ('display', 'scenario'):
                key = unit.get(field, '')
                if key.lower() in names.texts:
                    return key
        return next(iter(node_displays[identifier.lower()]), '')

    def context(host):
        for ancestor in chain(host):
            identifier = relations.units[ancestor]['id']
            if 'UnitCommand_' + identifier in maps:
                return 'UnitCommand_' + identifier
        ancestors = chain(host)
        if not ancestors:
            return 'Game'
        return 'UnitCommandImmobile' if any('building' in item for item in ancestors) else 'UnitCommandMobile'

    variants = defaultdict(set)
    for row in relations.rows:
        name = names.texts.get(row['nameKey'].lower())
        if name:
            variants[row['unitId'].lower()].add(re.sub(r'<[^>]*>', '', name[0]).strip())
    # 一个UnitType可能随时代显示多个型号；这些型号共用真实生产目标，均可检索。
    for key in catalog['keys']:
        units = re.findall(r'unit\d+=([\w.-]+)', key['arg'])
        if units:
            key['aliases'] = sorted({alias for unit in units for alias in [unit, label(unit), *variants[unit.lower()]]})

    covered = set()
    for key in catalog['keys']:
        if key['event'] == 'UI_StartProduction':
            for unit in re.findall(r'unit\d+=([\w.-]+)', key['arg']):
                covered.add((key['map'], unit.lower()))

    groups = defaultdict(list)
    for node in relations.nodes:
        if node['unit'] and node['host'] and node['unit'].lower() not in hidden:
            groups[(context(node['host']), node['unit'].lower())].append(node)
    additions, coverage = [], []
    for (keymap, lower), nodes in sorted(groups.items()):
        unit = nodes[0]['unit']
        hosts = sorted({node['host'] for node in nodes})
        if (keymap, lower) in covered:
            coverage.append({'object': unit, 'hosts': hosts, 'map': keymap, 'coverage': 'existing'})
            continue
        is_build = all('citizen' in chain(host) for host in hosts)
        object_name = label(unit)
        if lower == 'tavern':
            object_name = '小酒馆'
        host_label = ' / '.join(label(host) for host in hosts)
        aliases = list(dict.fromkeys([unit, object_name, *hosts, host_label, *sorted(variants[lower])]))
        identifier = f'key_ee2x_launcher_{keymap}_{unit}'
        actions = [('build', '建造', 1, 'UI_StartProduction')] if is_build else [
            ('produce_1', '生产1个', 1, 'UI_StartProduction'),
            ('produce_5', '生产5个', 5, 'UI_StartProduction'),
            ('cancel_1', '取消生产1个', 1, 'UI_CancelProduction')]
        for action, verb, count, event in actions:
            additions.append({'id': identifier + '_' + action, 'label': verb + object_name,
                              'map': keymap, 'advanced': '', 'simple': '', 'event': event,
                              'arg': f'unit1={unit} num={count}', 'editable': True,
                              'extension': True, 'objectId': unit, 'hosts': hosts,
                              'displayId': display_id(unit),
                              'hostLabel': host_label, 'aliases': aliases,
                              'kind': 'building' if is_build else 'unit'})
        coverage.append({'object': unit, 'hosts': hosts, 'map': keymap, 'coverage': 'added',
                         'defined': lower in relations.units,
                         'epochs': sorted({node['epoch'] for node in nodes})})
    catalog['keys'].extend(additions)
    catalog_path.write_bytes((json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8'))
    output = ROOT / 'output/新增对象快捷键验收'
    output.mkdir(parents=True, exist_ok=True)
    report = {'sources': relations.sources, 'nodes': len(relations.nodes),
              'hiddenObjects': sorted(hidden),
              'playerProductionObjects': len({node['unit'].lower() for node in relations.nodes if node['unit'] and node['unit'].lower() not in hidden}),
              'productionObjects': len({node['unit'].lower() for node in relations.nodes if node['unit']}),
              'generatedBindings': len(additions), 'catalogKeys': len(catalog['keys']),
              'catalogSha256': hashlib.sha256(catalog_path.read_bytes()).hexdigest(),
              'coverage': coverage, 'scope': '按加载生产树静态覆盖；不代表已执行游戏按键验收'}
    (output / '生产对象覆盖.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), 'utf-8')
    print(json.dumps({key: report[key] for key in ('productionObjects', 'generatedBindings', 'catalogKeys')}, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--game', required=True, type=Path)
    build(parser.parse_args().game)
