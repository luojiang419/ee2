"""从当前有效科技树、UnitModel继承与Sprite定义解析两舰14时代资产。"""
import csv
import io
import re
import zipfile
from game_unit_names import GameUnitNames, clean

BINDING_REVISION = 'naval-tech-14-v1'
PRESETS = {'ticonderoga': 'Ticonderoga', 'type055': 'Ch055'}


def resolve_naval_bindings(game, resources, names=None):
    names = names or GameUnitNames(game)
    sprites = {}
    for source in names.sources:
        with zipfile.ZipFile(game / source['path']) as archive:
            members = sorted((n for n in archive.namelist() if n.lower().endswith('.csv') and 'sprite_unit' in n.lower()),
                             key=lambda n: ('unpacked' in n.lower(), n.lower()))
            for member in members:
                for line, row in enumerate(csv.reader(io.StringIO(archive.read(member).decode('utf-8-sig')), skipinitialspace=True), 1):
                    if len(row) < 6 or clean(row[0]).startswith('//'):
                        continue
                    try:
                        sprites[clean(row[0]).lower()] = {'file': clean(row[1]), 'crop': [int(clean(x)) for x in row[2:6]],
                                                        'source': source['path'] + ':' + member, 'line': line}
                    except ValueError:
                        continue
    result = {}
    for preset, unit in PRESETS.items():
        choices = []
        for key, (text, source) in names.files.items():
            if not key.startswith('techtree/') or 'upgrade_unittype' not in key:
                continue
            for line, row in enumerate(csv.reader(io.StringIO(text), skipinitialspace=True), 1):
                if len(row) < 24 or clean(row[0]).startswith('//') or clean(row[1]).lower() != unit.lower() or clean(row[3]) != '14':
                    continue
                priority = (10 if 'zips_ee2x' in source else 0) + (2 if key.endswith('unittypes.csv') else 0)
                choices.append((priority, row, source, line))
        if not choices:
            raise ValueError(f'未找到{unit}第14时代的有效升级定义')
        _, row, source, line = max(choices, key=lambda item: item[0])
        visual, icon = clean(row[21]), clean(row[23])
        model = names.inherited(names.visuals, visual, 'model')
        model_key = resources.resolve(model, regional=False) if model else ''
        sprite = sprites.get(icon.lower())
        if not model_key or not sprite or not resources.resolve(sprite['file'], regional=False):
            raise ValueError(f'{unit}第14时代的原模型或原图标无法解析')
        upgrade = clean(row[0])
        references = [{'source': src, 'upgrade': upgrade} for key, (text, src) in names.files.items()
                      if key.startswith('techtree/') and key.endswith('epoch14_upgrades.ddf')
                      and re.search(r'\b' + re.escape(upgrade) + r'\b', re.sub(r'//[^\r\n]*', '', text), re.I)]
        if not references:
            raise ValueError(f'{unit}第14时代升级未被时代科技定义引用')
        result[preset] = {'revision': BINDING_REVISION, 'unit': unit, 'epoch': 14, 'upgrade': upgrade,
                          'upgradeSource': source, 'upgradeLine': line, 'epochReferences': references,
                          'visual': visual, 'visualSource': names.visuals[visual.lower()]['source'],
                          'model': model, 'modelKey': model_key, 'modelSource': resources.origin(model_key),
                          'nameKey': clean(row[19]), 'name': names.texts[clean(row[19]).lower()][0],
                          'icon': icon, 'sprite': sprite, 'iconSource': resources.origin(sprite['file'])}
    return result
