"""真实模型冷/热启动、12+10配额、旧AppData迁移与损坏恢复。只写本轮隔离目录。"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import time
import uuid

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE = ROOT.parents[2]
EVIDENCE = WORKSPACE / '临时验收/20261025-安装目录模型缓存'
RUNTIME = WORKSPACE / '临时验收/20261025-背景修复/runtime/model-tools'
RUN = EVIDENCE / ('run-' + str(time.time_ns()))
CACHE = RUN / 'launcher/model-cache/test-game'
BACKGROUND = CACHE / 'backgrounds/models'
GAME = WORKSPACE / 'Empire Earth II'
PRESETS = ['game99a', 'ticonderoga', 'type055', 'tu160', 'leopard2a6', 'f22', 'j20', 'f35', 'su57', 'hq9', 'shandong', 'x47']
PATCHED = ['resource_server.py', 'background_cache.py', 'game-library.py', 'convert-game-models.py', 'naval_preset_bindings.py', 'model_cache_policy.py', 'model_cache_support.py']


def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    stage = CACHE / 'service-tools'
    shutil.copytree(RUNTIME / 'tools', stage)
    for name in PATCHED:
        shutil.copyfile(ROOT / 'model-tools' / name, stage / name)
    report = {'run': str(RUN), 'tests': [], 'passed': False}
    server = None
    log = (EVIDENCE / 'cache-service.log').open('w', encoding='utf-8')

    def start(legacy=None):
        nonlocal server
        handshake = CACHE / 'service.json'
        handshake.unlink(missing_ok=True)
        command = [str(RUNTIME / 'python.exe'), '-B', str(stage / 'resource_server.py'), '--game', str(GAME),
                   '--cache', str(CACHE), '--backgrounds', str(BACKGROUND), '--handshake', str(handshake), '--token', 'f' * 64, '--prewarm']
        if legacy:
            command += ['--legacy-cache', str(legacy / 'cache'), '--legacy-backgrounds', str(legacy / 'backgrounds')]
        began = time.perf_counter()
        server = subprocess.Popen(command, creationflags=0x08000000, stdout=log, stderr=log,
                                  env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
        while not handshake.exists():
            assert server.poll() is None and time.perf_counter() - began < 20, '服务未就绪'
            time.sleep(.025)
        return json.loads(handshake.read_text(encoding='utf-8'))['url'], time.perf_counter() - began

    def stop():
        if server and server.poll() is None:
            server.terminate()
            server.wait(timeout=15)

    def request(route, body=None, method=None):
        req = Request(base + route, data=body, method=method, headers={'Content-Type': 'model/gltf-binary' if isinstance(body, bytes) else 'application/json'})
        with urlopen(req, timeout=180) as response:
            return response.read()

    def status():
        return json.loads(request('/__game-assets/status'))

    def complete():
        began = time.perf_counter()
        while True:
            state = status()
            if state['phase'] in ('complete', 'partial'):
                assert state['phase'] == 'complete', state
                return state
            assert time.perf_counter() - began < 240, state
            time.sleep(.2)

    try:
        base, report['coldHandshakeSeconds'] = start()
        cold = complete()
        report['coldPrewarm'] = cold
        assert len(cold['ready']) == 18 and cold['diagnostics']['conversions'] == 18, cold
        assert len(list(BACKGROUND.glob('*/*/model.glb'))) == 12
        assets = {key: request('/game-assets/' + key + '.glb') for key in PRESETS}
        assert all(raw[:4] == b'glTF' for raw in assets.values())
        source_hashes = {}
        for raw in assets.values():
            doc = json.loads(raw[20:20 + int.from_bytes(raw[12:16], 'little')])
            source = GAME / doc['extras']['sourceFile']
            source_hashes[source] = hashlib.sha256(source.read_bytes()).hexdigest()
            assert source_hashes[source] == doc['extras']['sourceSha256']
        stop()
        base, report['warmHandshakeSeconds'] = start()
        warm = complete()
        assert warm['diagnostics'] == {'conversions': 0, 'catalogBuilds': 0, 'subprocesses': 0}, warm
        began = time.perf_counter()
        with ThreadPoolExecutor(max_workers=6) as pool:
            parallel = list(pool.map(lambda key: request('/game-assets/' + key + '.glb'), PRESETS))
        assert parallel == list(assets.values())
        report['warmAllTwelveReadSeconds'] = time.perf_counter() - began
        report['warmPrewarm'] = warm
        report['tests'].append('首次无点击自动准备18项；重启零转换、零子进程、零目录重建；12模型6并发读取一致')
        rows = json.loads(request('/game-library/catalog.json'))['models']
        ariete = next(row for row in rows if row['code'].lower() == 'ariete')
        req = Request(base + '/__game-assets/import', data=json.dumps({'id': ariete['id']}).encode(), headers={'Content-Type': 'application/json'})
        with urlopen(req, timeout=180) as response:
            custom = json.load(response)
        raw_custom = request(custom['modelUrl'])
        assert raw_custom[:4] == b'glTF'
        stop()
        base, _ = start()
        complete()
        assert request(custom['modelUrl']) == raw_custom
        assert status()['diagnostics']['subprocesses'] == 0
        report['tests'].append('真实用户新增公羊模型重启直读，无重新转换')
        local_ids = []
        specimen = assets['f22']
        for i in range(11):
            identifier = 'local-' + str(uuid.uuid4())
            local_ids.append(identifier)
            saved = json.loads(request('/__game-assets/local/' + identifier + '?name=local-test', specimen, 'POST'))
            assert request(saved['modelUrl']) == specimen
        current = [p.parent.name for p in BACKGROUND.glob('*/*/model.glb')]
        assert len(current) == 22 and all(p in current for p in PRESETS), current
        assert local_ids[0] not in current and local_ids[-1] in current
        assert custom['id'] not in current
        assert len([p for p in current if p not in PRESETS]) == 10
        report['tests'].append('12预设始终保留；游戏新增与本地GLB共用10个额外LRU名额；第11项淘汰最旧用户项')
        user = local_ids[-1]
        bad = b'glTF' + b'\x00' * 16
        try:
            request('/__game-assets/local/local-' + str(uuid.uuid4()), bad, 'POST')
            raise AssertionError('错误GLB被接受')
        except HTTPError as error:
            assert error.code == 422
        request('/__game-assets/local/' + user, method='DELETE')
        assert user not in [p.parent.name for p in BACKGROUND.glob('*/*/model.glb')]
        assert all(p in [f.parent.name for f in BACKGROUND.glob('*/*/model.glb')] for p in PRESETS)
        report['tests'].append('本地GLB校验与缓存移除不影响预设或原文件')
        # 模拟完整缓存损坏；同盘硬链接转换也同时被损坏，必须重建而非重新复制坏文件。
        damaged = next(BACKGROUND.glob('*/game99a/model.glb'))
        damaged.write_bytes(b'corrupted')
        assert request('/game-assets/game99a.glb') == assets['game99a']
        report['tests'].append('完整性校验发现损坏，自动从只读原资源重建')
        # 只用本轮生成的隔离AppData副本测试迁移，避免触碰真实用户缓存。
        stop()
        legacy = RUN / 'legacy-appdata'
        shutil.copytree(CACHE / 'public', legacy / 'cache/public')
        shutil.copytree(BACKGROUND, legacy / 'backgrounds')
        migration_cache = RUN / 'migrated-launcher/model-cache/test-game'
        shutil.copytree(stage, migration_cache / 'service-tools')
        # 后续启动辅助函数通过全局路径工作，显式改变本轮隔离变量。
        old_cache, old_background = globals()['CACHE'], globals()['BACKGROUND']
        globals()['CACHE'], globals()['BACKGROUND'] = migration_cache, migration_cache / 'backgrounds/models'
        stage_original = stage
        stage = migration_cache / 'service-tools'
        base, report['migrationHandshakeSeconds'] = start(legacy)
        migrated = complete()
        assert migrated['diagnostics']['conversions'] == 0 and migrated['diagnostics']['subprocesses'] == 0, migrated
        assert request('/game-assets/ticonderoga.glb') == assets['ticonderoga']
        assert (legacy / 'backgrounds/naval/ticonderoga/model.glb').exists()
        assert (migration_cache / 'migration-v1.json').is_file()
        report['migration'] = migrated
        report['tests'].append('旧AppData副本迁到安装目录，原副本保留；已校验缓存迁移无转换')
        for source, digest in source_hashes.items():
            assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
        report.update(passed=True, presets=12, userQuota=10, dependencies=6, originalFilesUnchanged=True)
    finally:
        stop()
        log.close()
        (EVIDENCE / 'install-cache-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({key: report[key] for key in ['passed', 'presets', 'userQuota', 'dependencies', 'coldHandshakeSeconds', 'warmHandshakeSeconds', 'warmAllTwelveReadSeconds', 'tests']}, ensure_ascii=False))


if __name__ == '__main__':
    main()
