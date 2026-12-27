"""以游戏加载清单、科技节点和升级ID为入口，不从模型文件名反推单位。"""
from collections import defaultdict
from pathlib import Path
import csv
import hashlib
import io
import re
import zipfile
from game_unit_names import clean

SCHEMA = 3
REVISION = 'tech-relations-1'
ARCHIVES = ('zips/db.zip', 'zips/db_155.zip', 'zips_ee2x/EE2X_db.zip',
            'zips_ee2x/EE2X_db_155.zip', 'zips_ee2x/EE2X_db_156.zip')


def uncomment(text):
    return re.sub(r'"(?:\\.|[^"\\])*"|//[^\r\n]*|/\*.*?\*/',
                  lambda m: m[0] if m[0].startswith('"') else '', text, flags=re.S)


def attr(body, key):
    match = re.search(r'(?:^|[\s{;])' + re.escape(key) + r'\s*=\s*("[^"]*"|[^\s{};,\[\]]+)', body, re.I)
    return clean(match[1]) if match else ''


def definitions(text):
    text = uncomment(text)
    for match in re.finditer(r'(?im)^\s*(UnitType|UnitModel|Upgrade\w+)\s+([\w.-]+)\s*\{', text):
        depth, cursor, quoted = 1, match.end(), False
        while depth and cursor < len(text):
            char = text[cursor]
            if char == '"' and text[cursor - 1] != '\\':
                quoted = not quoted
            elif not quoted:
                depth += (char == '{') - (char == '}')
            cursor += 1
        if not depth:
            yield match[1], match[2], text[match.end():cursor - 1]


def normalize(path):
    return re.sub(r'^(?:ee2x_db|db)/', '', path.lower().replace('\\', '/'))


def number(value):
    try:
        result = float(value)
        return int(result) if result.is_integer() else result
    except (ValueError, TypeError):
        return None


class ArmoryRelations:
    def __init__(self, game, countries):
        self.files, self.sources, self.load_sources = {}, [], []
        self.units, self.visuals, self.upgrade_defs = {}, {}, {}
        self.nodes, self.rows, self.issues = [], [], []
        self.countries = countries
        for relative in ARCHIVES:
            path = Path(game) / relative
            if not path.exists():
                continue
            self.sources.append({'path': relative, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
            with zipfile.ZipFile(path) as archive:
                for member in archive.namelist():
                    if member.lower().endswith(('.cfg', '.ddf', '.csv')):
                        self.files[normalize(member)] = (archive.read(member).decode('utf-8-sig', errors='replace'), relative + ':' + member)
        self.active_files = []
        for cfg in ['dbunitfiles.cfg', 'techtree/dbepochupgrades.cfg']:
            if cfg not in self.files:
                raise ValueError('缺少单位加载清单：' + cfg)
            text, source = self.files[cfg]
            self.load_sources.append(source)
            for line in uncomment(text).splitlines():
                key = normalize(clean(line))
                if not key.endswith('.ddf'):
                    continue
                if key not in self.files:
                    self.issues.append({'type': 'missing-loaded-definition', 'source': source, 'file': key})
                    continue
                self.active_files.append(key)
                body, origin = self.files[key]
                for kind, identifier, block in definitions(body):
                    target = self.units if kind.lower() == 'unittype' else self.visuals if kind.lower() == 'unitmodel' else self.upgrade_defs
                    old = target.get(identifier.lower(), {})
                    item = {'id': identifier, 'body': block, 'source': origin, 'kind': kind}
                    for prop, field in [('parent', 'parent'), ('rps', 'rps'), ('display', 'displayName'),
                                        ('scenario', 'DisplayNameScenEdit'), ('tooltip', 'verboseTooltip'),
                                        ('icon', 'icon'), ('visual', 'visualName'), ('model', 'DefaultModel')]:
                        value = attr(block, field)
                        if value:
                            item[prop] = value
                            item[prop + 'Source'] = origin
                    target[identifier.lower()] = {**old, **item}
        self.by_unit, self.by_upgrade = defaultdict(list), defaultdict(list)
        text, source = self.files['techtree/dbtechtreenode.csv']
        for line, row in self.csv_rows(text):
            if len(row) < 27 or not row[3].isdigit():
                continue
            node = {'id': row[0], 'epoch': int(row[3]), 'unit': row[11], 'upgrade': row[12],
                    'host': row[10], 'civ': row[24], 'prerequisites': re.findall(r'[\w.-]+', row[25]),
                    'source': source, 'line': line, 'tooltip': row[2]}
            self.nodes.append(node)
            if node['unit'].lower() in self.units:
                self.by_unit[node['unit'].lower()].append(node)
                self.by_upgrade[node['upgrade'].lower()].append(node)
        # 旧版5/6表没有进入当前EE2X加载链，不能与当前时代属性混合。
        tables = ['techtree/upgrade_unittypes.csv', 'techtree/upgrade_unittypes_ee2x.csv']
        seen = {}
        for key in tables:
            if key not in self.files:
                continue
            text, source = self.files[key]
            for line, row in self.csv_rows(text):
                if len(row) < 34 or not row[3].isdigit():
                    continue
                item = {'upgradeId': row[0], 'unitId': row[1], 'kind': row[2], 'epoch': int(row[3]),
                        'declaredEpoch': int(row[3]), 'nameKey': row[19], 'visual': row[21],
                        'uiVisual': row[22], 'iconKey': row[23], 'tooltip': row[27], 'civ': row[33],
                        'upgradeRefs': re.findall(r'[\w.-]+', row[32]), 'source': source, 'line': line,
                        'stats': {key: number(value) for key, value in zip(
                            ['hp', 'los', 'damage', 'range', 'reload', 'buildTime', 'food', 'wood', 'stone',
                             'gold', 'tin', 'iron', 'saltpeter', 'oil', 'uranium'], row[4:19])}}
                signature = item['upgradeId'].lower()
                if signature in seen:
                    self.issues.append({'type': 'duplicate-upgrade-id', 'upgrade': item['upgradeId'], 'source': source})
                seen[signature] = item
        self.rows = list(seen.values())
        self.epoch_refs = defaultdict(list)
        self.obsolete = {}
        for key in self.active_files:
            match = re.fullmatch(r'techtree/epoch(\d+)_upgrades\.ddf', key)
            if not match:
                continue
            epoch = int(match[1])
            text, source = self.files[key]
            for kind, identifier, block in definitions(text):
                if kind.lower() == 'upgraderefset':
                    for token in re.findall(r'\b[\w.-]+\b', block):
                        self.epoch_refs[token.lower()].append({'epoch': epoch, 'set': identifier, 'source': source})
                if kind.lower() == 'upgradeobsoletetech':
                    self.obsolete[attr(block, 'tech').lower()] = epoch - 1
        self.by_row_unit = defaultdict(list)
        for item in self.rows:
            item['epochReferences'] = self.epoch_refs.get(item['upgradeId'].lower(), [])
            item['initialNodes'] = self.by_upgrade.get(item['upgradeId'].lower(), [])
            item['nodes'] = self.by_unit.get(item['unitId'].lower(), [])
            starts = {n['epoch'] for n in item['initialNodes']}
            # 显式科技节点引用比错误时代栏更具体；不读取升级ID末尾数字猜时代。
            if len(starts) == 1 and not item['epochReferences']:
                item['epoch'] = next(iter(starts))
            self.by_row_unit[item['unitId'].lower()].append(item)

    @staticmethod
    def csv_rows(text):
        for line, row in enumerate(csv.reader(io.StringIO(text), skipinitialspace=True), 1):
            if row and row[0].strip() and not row[0].strip().startswith('//'):
                yield line, [clean(x) for x in row]

    def inherited(self, table, identifier, prop):
        seen = set()
        while identifier.lower() in table and identifier.lower() not in seen:
            seen.add(identifier.lower())
            item = table[identifier.lower()]
            if item.get(prop):
                return item[prop], item.get(prop + 'Source', item['source']), item['id']
            identifier = item.get('parent', '')
        return '', '', ''

    def civs(self, token, public=False):
        token = token.lower()
        if token == 'all' or (not token and public):
            return self.countries.all
        return self.countries.groups.get(token, {token} if token in self.countries.all else set())

    def affiliation(self, row):
        explicit = self.civs(row.get('civ', ''))
        nodes = [n for n in row.get('nodes', []) if n['epoch'] <= row['epoch']]
        tech_civs = set().union(*(self.civs(n['civ'], public=True) for n in nodes))
        bound = explicit & tech_civs if explicit and tech_civs else explicit or tech_civs
        conflict = bool(explicit and tech_civs and not bound)
        if conflict:
            # 科技树决定可生产文明；错误CIV不把日本/法国单位归到德英。
            bound = tech_civs
        return {'countries': sorted(bound), 'countryScope': 'unassigned' if not bound else 'shared' if bound == self.countries.all else 'specific',
                'countryConflict': conflict, 'countrySources': [{'field': 'CIV', 'value': row.get('civ', ''), 'source': row['source']},
                    *[{'field': 'TTCIV', 'value': n['civ'] or 'All', 'source': n['source']} for n in nodes]]}

    def rows_for_catalog(self):
        result = list(self.rows)
        for unit_id, unit in self.units.items():
            if unit_id in self.by_row_unit:
                continue
            nodes = self.by_unit.get(unit_id, [])
            for node in nodes or [None]:
                result.append({'unitId': unit['id'], 'epoch': node['epoch'] if node else 0,
                               'declaredEpoch': node['epoch'] if node else 0, 'upgradeId': '',
                               'civ': node['civ'] if node else '', 'source': node['source'] if node else unit['source'],
                               'nodes': [node] if node else [], 'epochReferences': [], 'initialNodes': [],
                               'stats': {}, 'nameKey': '', 'visual': '', 'iconKey': '', 'tooltip': node['tooltip'] if node else '',
                               'kind': '', 'upgradeRefs': []})
        return result

    def status(self, row):
        if row['unitId'].lower() not in self.units:
            return 'unresolved'
        nodes = row.get('nodes', [])
        if not nodes:
            return 'auxiliary'
        # 场景/旗帜菜单也可能写在科技CSV里；生产者本身无科技生产入口时，
        # 不能仅凭节点的占位时代把这些定义列成正常军备。
        production_nodes = [n for n in nodes if n['host'].lower() in self.by_unit]
        if not production_nodes:
            return 'auxiliary'
        available = [n for n in production_nodes if n['epoch'] <= row['epoch'] and
                     self.obsolete.get(n['id'].lower(), 30) >= row['epoch'] and
                     any(host['epoch'] <= row['epoch'] and self.obsolete.get(host['id'].lower(), 30) >= row['epoch']
                         for host in self.by_unit[n['host'].lower()])]
        # 同时代的旧占位升级不能静默盖过真正被节点引用的升级。
        peers = self.by_row_unit.get(row['unitId'].lower(), [])
        if row.get('upgradeId') and not row.get('initialNodes') and not row.get('epochReferences') and any(
                p is not row and p['epoch'] == row['epoch'] and p['civ'] == row['civ'] and
                (p['initialNodes'] or p['epochReferences']) for p in peers):
            return 'unlinked'
        return 'technology' if available else 'inactive'
