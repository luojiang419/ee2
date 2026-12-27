import os
"""从游戏DDF/时代升级/中文文本关联模型名称，不凭文件名猜译单位。"""
from collections import defaultdict
from pathlib import Path
import csv
import hashlib
import io
import re
import zipfile


def clean(value):
    return value.strip().strip('"').strip()


def chinese(value):
    return bool(re.search(r'[\u3400-\u9fff]', value))


def blocks(text):
    text = re.sub(r'"(?:\\.|[^"\\])*"|//[^\r\n]*|/\*.*?\*/',
                  lambda m: m[0] if m[0].startswith('"') else '', text, flags=re.S)
    for match in re.finditer(r'(?im)^\s*(UnitType|UnitModel)\s+([\w.-]+)\s*\{', text):
        level, cursor, quoted = 1, match.end(), False
        while level and cursor < len(text):
            char = text[cursor]
            if char == '"' and (cursor == 0 or text[cursor - 1] != '\\'):
                quoted = not quoted
            elif not quoted:
                level += (char == '{') - (char == '}')
            cursor += 1
        if not level:
            yield match[1].lower(), match[2], text[match.end():cursor - 1]


def field(block, key):
    match = re.search(r'(?im)^\s*' + re.escape(key) + r'\s*=\s*("[^"]*"|[^\s{};,\[\]]+)', block)
    return clean(match[1]) if match else ''


class GameUnitNames:
    def __init__(self, game, text_only=False):
        self.texts, self.units, self.visuals = {}, {}, {}
        self.names = defaultdict(list)
        self.icon_names = defaultdict(list)
        self.sources = []
        files = {}
        archives = ['zips/db.zip', 'zips/db_155.zip', 'zips_ee2x/EE2X_db.zip',
                    'zips_ee2x/EE2X_db_155.zip', 'zips_ee2x/EE2X_db_156.zip']
        for relative in archives:
            path = Path(game) / relative
            if not path.exists():
                continue
            self.sources.append({'path': relative, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
            with zipfile.ZipFile(path) as archive:
                for member in archive.namelist():
                    lower = member.lower().replace('\\', '/')
                    if not (('/text/' in lower and lower.endswith('.utf8')) or
                            ('/units/' in lower and lower.endswith('.ddf')) or
                            ('/techtree/' in lower and lower.endswith(('.csv', '.ddf')))):
                        continue
                    key = re.sub(r'^(?:ee2x_db[^/]*|db)/', '', lower)
                    key = re.sub(r'^(?:ee2x_db|db)/', '', key)
                    raw = archive.read(member)
                    try:
                        text = raw.decode('utf-8-sig')
                    except UnicodeDecodeError:
                        text = raw.decode('cp1252', errors='replace')
                    files[key] = (text, relative + ':' + member)
        self.files = files
        for key, (text, source) in files.items():
            if '/text/' in '/' + key:
                for row in csv.reader(io.StringIO(text), skipinitialspace=True):
                    if len(row) > 1 and not row[0].strip().startswith('//'):
                        self.texts[clean(row[0]).lower()] = (clean(row[1]), source)
        if text_only:
            return
        for key, (text, source) in files.items():
            if not key.startswith('units/'):
                continue
            for kind, name, body in blocks(text):
                definition = {'id': name, 'source': source, 'parent': field(body, 'parent'),
                              'display': field(body, 'displayName'), 'scenario': field(body, 'DisplayNameScenEdit'),
                              'visual': field(body, 'visualName'), 'model': field(body, 'DefaultModel'),
                              'icon': field(body, 'icon')}
                target = self.units if kind == 'unittype' else self.visuals
                # 同名定义可能在多个DDF中补充字段，不用空值覆盖既有绑定。
                old = target.get(name.lower(), {})
                target[name.lower()] = {**old, **{k: v for k, v in definition.items() if v}}
        # 按基础单位预先索引静态时代变体，避免每个单位扫描全部外观并构造正则。
        static_variants = defaultdict(list)
        for key, visual in self.visuals.items():
            match = re.fullmatch(r'(.+)_\d{1,2}', key)
            if match:
                static_variants[match[1]].append(visual['id'])
        for unit_id, unit in self.units.items():
            display = self.inherited(self.units, unit_id, 'display') or self.inherited(self.units, unit_id, 'scenario')
            record = self.text_record(display, unit=unit['id'], binding=unit['source'])
            if not record:
                continue
            visual = self.inherited(self.units, unit_id, 'visual')
            candidates = [visual, unit['id']]
            # 常见静态变体按时代命名；仍要求确有对应UnitModel定义。
            candidates.extend(static_variants.get(unit_id, []))
            for candidate in candidates:
                model = self.inherited(self.visuals, candidate, 'model')
                if model:
                    self.add(model, record, 90 if candidate == visual or candidate.lower() == unit_id else 70)
            icon = self.inherited(self.units, unit_id, 'icon')
            if icon:
                self.icon_names[icon.lower()].append({**record, 'priority': 50})
        for key, (text, source) in files.items():
            if not key.startswith('techtree/') or 'upgrade_unittype' not in key:
                continue
            for row in csv.reader(io.StringIO(text), skipinitialspace=True):
                if len(row) < 22 or row[0].strip().startswith('//'):
                    continue
                epoch, display, visual = clean(row[3]), clean(row[19]), clean(row[21])
                record = self.text_record(display, unit=clean(row[1]), binding=source, epoch=epoch)
                if not record:
                    continue
                for visual_id in [visual, clean(row[22]) if len(row) > 22 else '']:
                    model = self.inherited(self.visuals, visual_id, 'model')
                    if model:
                        self.add(model, record, 100 if visual_id == visual else 95)
                if len(row) > 23 and clean(row[23]):
                    self.icon_names[clean(row[23]).lower()].append({**record, 'priority': 65})
        # 仅在名称一致时关联季节/地域变体，不跨编号猜测新的装备改型。
        self.variant_names = defaultdict(list)
        for stem, records in self.names.items():
            key = self.variant_key(stem)
            if key != stem:
                self.variant_names[key].extend({**r, 'priority': 45, 'variantOf': stem} for r in records)

    @staticmethod
    def variant_key(stem):
        return re.sub(r'(?:_(?:deser|desert|snow|winter|summer|wi|su|arid|temperate|tropical|we|fe|me|af|ru|am|v))+$', '', stem.lower())

    def inherited(self, definitions, key, property, seen=None):
        seen = set() if seen is None else seen
        key = key.lower()
        if key in seen or key not in definitions:
            return ''
        seen.add(key)
        item = definitions[key]
        return item.get(property) or self.inherited(definitions, item.get('parent', ''), property, seen)

    def text_record(self, key, **details):
        item = self.texts.get(key.lower())
        if not item or not chinese(item[0]):
            return None
        return {'name': item[0], 'textKey': key, 'textSource': item[1], **details}

    def add(self, model, record, priority):
        stem = Path(model.replace('\\', '/')).stem.lower()
        self.names[stem].append({**record, 'priority': priority})

    def resolve(self, stem, icon_source=''):
        candidates = list(self.names.get(stem.lower(), []))
        # 未被当前单位定义引用的备用模型，仍可能有同名游戏中文文本。
        for suffix in ['name', 'sname', 'pname']:
            record = self.text_record(f'tx_utn_{stem}_{suffix}', unit=stem, binding='same-model-text-key')
            if record:
                candidates.append({**record, 'priority': 80})
        if icon_source:
            candidates.extend(self.icon_names.get(Path(icon_source).stem.lower(), []))
        variants = self.variant_names.get(self.variant_key(stem), [])
        if variants and len({x['name'] for x in variants}) == 1:
            candidates.extend(variants)
        if not candidates:
            return None
        candidates.sort(key=lambda x: (-x['priority'], x['name'], x.get('epoch', '')))
        top = candidates[0]['priority']
        best = [x for x in candidates if x['priority'] == top]
        unique = list(dict.fromkeys(x['name'] for x in best))
        return {'name': ' / '.join(unique[:3]), 'unitNames': unique,
                'evidence': best, 'multipleUnits': len(unique) > 1}
