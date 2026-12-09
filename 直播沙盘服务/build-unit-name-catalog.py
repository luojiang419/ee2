"""从本局游戏数据库 ZIP 提取单位类型、时代和原始中文显示名。"""

import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path


# 这些对象在游戏数据库中没有 displayName：自定义单位由 DDF 注释/用途命名，
# Ammo 和树木视觉变体按其明确的内部类型语义归一。只补名称，不推断时代或战绩。
MANUAL_BASE_NAMES = {
    'AntankMissile': '反坦克导弹',
    'DapaoShell': '要塞炮弹',
    'E3': 'E-3 空中预警机',
    'Scud': '飞毛腿导弹发射车',
    'ScudNuke13': '飞毛腿核导弹',
    'TRE_FIR': '冷杉树',
    'TRE_MAPLE_01': '枫树',
    'TRE_MAPLE_02': '枫树',
    'TRE_OAK': '栎树',
    'TRE_OAK2': '栎树',
    'TankShell': '坦克炮弹',
    'TankShellB': '重型火炮炮弹',
    'Thaad': 'THAAD 反导车',
}


def rows(text):
    return csv.reader(io.StringIO(text), skipinitialspace=True)


def clean(value):
    value = value.strip()
    while len(value) >= 2 and value[0] == value[-1] == '"':
        value = value[1:-1]
    return value.strip()


def zip_text(zf, name):
    data = zf.read(name)
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        if name.startswith('EE2X_db/Units/'):
            # DDF 中存在旧编码注释；结构标识均为 ASCII，latin-1 可无损保留字节。
            return data.decode('latin-1')
        raise


def unit_blocks(text):
    # DDF 层级可嵌套；先清除单行注释，再按括号配对取 UnitType 定义。
    text = re.sub(r'//[^\n]*', '', text)
    for match in re.finditer(r'(?m)^\s*UnitType\s+([\w.-]+)\s*\{', text):
        level = 1
        cursor = match.end()
        while level and cursor < len(text):
            if text[cursor] == '{':
                level += 1
            elif text[cursor] == '}':
                level -= 1
            cursor += 1
        if level == 0:
            yield match.group(1), text[match.end():cursor - 1]


def main():
    if len(sys.argv) not in (4, 5) or (len(sys.argv) == 5 and sys.argv[4] != '--all'):
        raise SystemExit('Usage: python build-unit-name-catalog.py <EE2X_db.zip> <validated-replay.jsonl> <output.json> [--all]')
    zip_path, replay_path, output_path = map(Path, sys.argv[1:4])
    include_all = len(sys.argv) == 5
    needed = set()
    match_id = None
    executable_hash = None
    for line in replay_path.read_text(encoding='utf-8').splitlines():
        packet = json.loads(line)['packet']
        match_id = match_id or packet['matchId']
        executable_hash = executable_hash or packet['executableHash']
        if packet['matchId'] != match_id or packet['executableHash'] != executable_hash:
            raise ValueError('Replay archive contains mixed game identities')
        for player in packet['players']:
            for item in player.get('unitTypes') or []:
                needed.add(item['type'])
    text_map = {}
    upgrades = {}
    definitions = {}
    with zipfile.ZipFile(zip_path) as zf:
        members = set(zf.namelist())
        for name in sorted(members):
            if not (name.startswith('EE2X_db/Text/') and name.endswith('.utf8')):
                continue
            for row in rows(zip_text(zf, name)):
                if len(row) < 2 or row[0].strip().startswith('//'):
                    continue
                key, value = clean(row[0]), clean(row[1])
                if key and value:
                    text_map[key] = {'name': value, 'file': name}
        for name in ('EE2X_db/TechTree/upgrade_unittypes.csv',
                     'EE2X_db/TechTree/upgrade_unittypes_EE2X.csv'):
            if name not in members:
                continue
            for row in rows(zip_text(zf, name)):
                if len(row) < 20 or row[0].strip().startswith('//'):
                    continue
                unit, epoch, key = clean(row[1]), clean(row[3]), clean(row[19])
                if (not include_all and unit not in needed) or not epoch.isdecimal() or key not in text_map:
                    continue
                upgrades.setdefault(unit, {}).setdefault(int(epoch), []).append({
                    'name': text_map[key]['name'], 'key': key, 'file': name,
                    'textFile': text_map[key]['file']})
        for name in sorted(members):
            if not (name.startswith('EE2X_db/Units/') and name.endswith('.ddf')):
                continue
            for unit, block in unit_blocks(zip_text(zf, name)):
                parent = re.search(r'(?im)^\s*parent\s*=\s*([\w.-]+)', block)
                display = re.search(r'(?im)^\s*displayName\s*=\s*([\w.-]+)', block)
                scenario = re.search(r'(?im)^\s*DisplayNameScenEdit\s*=\s*([\w.-]+)', block)
                definitions.setdefault(unit, []).append({
                    'parent': parent.group(1) if parent else None,
                    'displayKey': display.group(1) if display else None,
                    'scenarioKey': scenario.group(1) if scenario else None,
                    'file': name})

    if include_all:
        needed.update(definitions)
        needed.update(upgrades)
        needed.update(MANUAL_BASE_NAMES)

    def base_name(unit, seen=None):
        seen = seen or set()
        if unit in seen:
            return None
        seen.add(unit)
        candidates = []
        for definition in definitions.get(unit, []):
            key = definition['displayKey']
            if key in text_map:
                candidates.append({'name': text_map[key]['name'], 'key': key,
                                   'file': definition['file'], 'textFile': text_map[key]['file']})
            elif definition['parent']:
                inherited = base_name(definition['parent'], seen.copy())
                if inherited:
                    candidates.append(inherited)
        return candidates[0] if candidates and len({item['name'] for item in candidates}) == 1 else None

    entries = {}
    for unit in sorted(needed):
        base = base_name(unit)
        if not base and unit in MANUAL_BASE_NAMES:
            base = {'name': MANUAL_BASE_NAMES[unit], 'key': f'manual:{unit}',
                    'file': 'verified-manual-aliases', 'textFile': None}
        eras = {}
        ambiguous_eras = []
        for epoch, candidates in sorted(upgrades.get(unit, {}).items()):
            if len({item['name'] for item in candidates}) == 1:
                eras[str(epoch)] = candidates[0]
            else:
                ambiguous_eras.append(epoch)
        scenario_names = [text_map[d['scenarioKey']]['name'] for d in definitions.get(unit, [])
                          if d['scenarioKey'] in text_map]
        entries[unit] = {'base': base, 'epochs': eras, 'ambiguousEpochs': ambiguous_eras,
                         'scenarioName': scenario_names[0] if scenario_names and len(set(scenario_names)) == 1 else None}
    catalog = {'schemaVersion': 'ee2x-unit-names-1',
               'sourceZipSha256': hashlib.sha256(zip_path.read_bytes()).hexdigest().upper(),
               'sourceZip': str(zip_path), 'matchId': match_id,
               'executableHash': executable_hash,
               'compatibleExecutableHashes': [
                   '7806D0821DB6D29A37F881D24199AB5880438226964DA5208D18FB20BBF315D9',
                   '3908DB6B2C230464713DB52FAE72411FA023DB2F7DFCAAF1071585D3E38B4DDB',
                   'CFCC4AA5A6A619C32F0D22F25DC32297ED8A3B7289A07B98107C8096D639354D',
               ],
               'scope': 'database' if include_all else 'match',
               'typesInMatch': len(needed) if not include_all else None,
               'typesInCatalog': len(entries), 'entries': entries}
    output_path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'types': len(needed), 'baseMapped': sum(bool(v['base']) for v in entries.values()),
                      'epochMapped': sum(bool(v['epochs']) for v in entries.values()),
                      'ambiguousEpochTypes': sum(bool(v['ambiguousEpochs']) for v in entries.values()),
                      'unmapped': [k for k, v in entries.items() if not v['base'] and not v['epochs']]},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
