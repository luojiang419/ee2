import os
"""按游戏文明定义、科技树TTCIV及时代升级CIV关联国家；不猜测装备制造国。"""
from collections import defaultdict
import csv
import io
import re
import zipfile
from game_unit_names import clean


class ArmoryCountries:
    def __init__(self, game, names):
        self.groups = defaultdict(set)
        self.civs = {}
        regions = {'africancivs': 'african', 'fareastcivs': 'fareast',
                   'mesoamericancivs': 'mesoamer', 'middleeastcivs': 'middleeast',
                   'westerncivs': 'western'}
        for source in names.sources:
            with zipfile.ZipFile(game / source['path']) as archive:
                for member in archive.namelist():
                    if '/civilizations/' not in member.lower() or not member.lower().endswith('.ddf'):
                        continue
                    stem = member.rsplit('/', 1)[-1].lower().removesuffix('.ddf')
                    group = regions.get(stem)
                    text = archive.read(member).decode('utf-8-sig', errors='replace')
                    text = re.sub(r'//[^\r\n]*|/\*.*?\*/', '', text, flags=re.S)
                    for civ in re.findall(r'(?im)^\s*Civilization\s+(\w+)', text):
                        key = civ.lower()
                        label = names.texts.get('tx_eee_sb_uu_' + key)
                        self.civs[key] = {'id': key, 'name': label[0] if label else civ,
                                          'source': source['path'] + ':' + member,
                                          'nameSource': label[1] if label else ''}
                        if group:
                            self.groups[group].add(key)
        self.all = set(self.civs)
        self.techs = defaultdict(list)
        self.upgrades = defaultdict(list)
        for key, (text, source) in names.files.items():
            if not key.startswith('techtree/'):
                continue
            is_tech = 'dbtechtreenode' in key
            if not is_tech and 'upgrade_unittype' not in key:
                continue
            column = 24 if is_tech else 33
            for row in csv.reader(io.StringIO(text), skipinitialspace=True):
                if len(row) <= column or row[0].strip().startswith('//') or not clean(row[3]).isdigit():
                    continue
                unit = clean(row[11] if is_tech else row[1]).lower()
                token = clean(row[column]).lower()
                # 空TTCIV表示公共科技节点；升级表的空字段不推断归属。
                countries = self.all if token == 'all' or (is_tech and not token) else self.groups.get(token, {token} if token in self.civs else set())
                if not countries:
                    continue
                priority = (10 if 'zips_ee2x' in source else 0) + (2 if key.endswith('unittypes.csv') else 0)
                record = {'epoch': int(clean(row[3])), 'countries': set(countries),
                          'source': source, 'token': token or 'All', 'priority': priority}
                (self.techs if is_tech else self.upgrades)[unit].append(record)

    def options(self):
        preferred = ['chinese', 'american', 'russian', 'english', 'french', 'german', 'japanese', 'korean']
        return sorted(self.civs.values(), key=lambda c: (preferred.index(c['id']) if c['id'] in preferred else 99, c['name']))

    def entry(self, unit, epoch):
        def current(records):
            eligible = [r for r in records if r['epoch'] <= epoch] if epoch else []
            if not eligible:
                return []
            latest = max(r['epoch'] for r in eligible)
            eligible = [r for r in eligible if r['epoch'] == latest]
            priority = max(r['priority'] for r in eligible)
            return [r for r in eligible if r['priority'] == priority]
        upgrades = current(self.upgrades[unit])
        techs = current(self.techs[unit])
        upgrade_civs = set().union(*(r['countries'] for r in upgrades))
        tech_civs = set().union(*(r['countries'] for r in techs))
        # 通用升级仍需受专属科技树节点约束。互相矛盾时优先显式CIV，保留来源供核对。
        countries = (upgrade_civs & tech_civs or upgrade_civs) if upgrade_civs and tech_civs else upgrade_civs or tech_civs
        return {'countries': sorted(countries),
                'countryScope': 'unassigned' if not countries else 'shared' if countries == self.all else 'specific',
                'countrySources': [{'field': 'CIV' if r in upgrades else 'TTCIV', 'value': r['token'], 'source': r['source']}
                                   for r in upgrades + techs]}
