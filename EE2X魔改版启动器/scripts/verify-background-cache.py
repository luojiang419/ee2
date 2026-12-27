"""真实游戏导入、UTF-8、背景LRU与服务重启验收；仅写隔离验收目录。"""
from pathlib import Path
import concurrent.futures
import hashlib
import importlib.util
import json
import os
import shutil
import subprocess
import sys
import time
import zipfile
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent.parent
WORKSPACE = ROOT.parents[2]
EVIDENCE = WORKSPACE / '临时验收/20261025-背景修复'
RUNTIME = EVIDENCE / 'runtime/model-tools'
RUN = EVIDENCE / ('service-run-' + str(time.time_ns()))
CACHE = RUN / 'model-cache'
BACKGROUND = RUN / 'backgrounds/models'
GAME = WORKSPACE / 'Empire Earth II'


def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    if not (RUNTIME / 'python.exe').exists():
        with zipfile.ZipFile(next((ROOT / 'output/optional-plugins').glob('models-*.zip'))) as archive:
            archive.extractall(EVIDENCE / 'runtime')
    CACHE.mkdir(parents=True, exist_ok=True)
    # 模拟Rust启动时的脚本覆盖，实际使用旧版已发布Python运行时。
    stage = CACHE / 'service-tools'
    shutil.copytree(RUNTIME / 'tools', stage, dirs_exist_ok=True)
    for name in ['resource_server.py', 'game-library.py', 'background_cache.py']:
        shutil.copyfile(ROOT / 'model-tools' / name, stage / name)
    report = {'runtime': str(RUNTIME), 'tests': []}
    server = None
    log = (EVIDENCE / 'background-service.log').open('w', encoding='utf-8')

    def start():
        nonlocal server
        handshake = CACHE / 'service.json'
        handshake.unlink(missing_ok=True)
        started = time.perf_counter()
        server = subprocess.Popen([str(RUNTIME / 'python.exe'), '-B', str(stage / 'resource_server.py'),
                                   '--game', str(GAME), '--cache', str(CACHE), '--backgrounds', str(BACKGROUND),
                                   '--handshake', str(handshake), '--token', 'c' * 64], stdout=log, stderr=log,
                                  env={**os.environ, 'PYTHONIOENCODING': 'cp936'}, creationflags=0x08000000)
        while not handshake.exists():
            if server.poll() is not None or time.perf_counter() - started > 30:
                raise RuntimeError('资源服务未就绪，请查看background-service.log')
            time.sleep(.02)
        return json.loads(handshake.read_text(encoding='utf-8'))['url'], time.perf_counter() - started

    def request(path, data=None):
        req = Request(base + path, data=json.dumps(data).encode() if data is not None else None,
                      headers={'Content-Type': 'application/json'})
        with urlopen(req, timeout=180) as response:
            return response.read()

    try:
        base, report['coldHandshakeSeconds'] = start()
        rows = json.loads(request('/game-library/catalog.json'))['models']
        ariete = next(row for row in rows if row['code'].lower() == 'ariete')
        source = GAME / ariete['source']
        source_hash = hashlib.sha256(source.read_bytes()).hexdigest()
        began = time.perf_counter()
        imported = json.loads(request('/__game-assets/import', {'id': ariete['id']}))
        report['coldImportSeconds'] = time.perf_counter() - began
        assert imported['name'] == ariete['name'] and '\ufffd' not in json.dumps(imported, ensure_ascii=False)
        assert '三角面' in imported['assetDetail'] and '原贴图' in imported['description']
        raw = request(imported['modelUrl'])
        assert raw[:4] == b'glTF'
        # 直接注入旧缓存的编码损坏，重建全部文本字段。
        old_path = CACHE / 'public/game-imports' / (ariete['id'] + '.json')
        damaged = json.loads(old_path.read_text(encoding='utf-8'))
        damaged.update(name='\ufffd\ufffd', assetDetail='1,940 \ufffd\ufffd 24 \ufffd', description='\ufffd\ufffd')
        old_path.write_text(json.dumps(damaged), encoding='utf-8')
        repaired = json.loads(request('/__game-assets/metadata/' + ariete['modelId']))
        assert repaired['name'] == ariete['name'] and repaired['assetDetail'] == '1,940 三角面 · 24 个原网格'
        assert '\ufffd' not in json.dumps(repaired, ensure_ascii=False)
        report['tests'].append({'encoding': 'cp936 parent → UTF-8 child', 'name': repaired['name'], 'detail': repaired['assetDetail'], 'legacyRepair': True})
        assert request('/game-assets/f35.glb')[:4] == b'glTF'
        model_files = list(BACKGROUND.glob('*/*/model.glb'))
        assert len(model_files) == 2 and any('/aircraft/' in p.as_posix() for p in model_files)
        server.terminate()
        server.wait(timeout=20)
        base, report['warmHandshakeSeconds'] = start()
        began = time.perf_counter()
        assert request(imported['modelUrl']) == raw
        report['warmModelSeconds'] = time.perf_counter() - began
        assert report['warmHandshakeSeconds'] < 3 and report['warmModelSeconds'] < 2
        spec = importlib.util.spec_from_file_location('background_cache', stage / 'background_cache.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        cache = module.BackgroundCache(BACKGROUND)
        specimen = EVIDENCE / 'lru-source.glb'
        specimen.write_bytes(raw)
        # 10个新增副本驱逐原Ariete，之后请求仍可重建；收藏和源资源不丢失。
        for number in range(10):
            cache.store('test' + str(number), specimen, {'category': '陆地', 'name': '缓存验收'})
        assert len(list(BACKGROUND.glob('*/*/model.glb'))) == 10
        assert cache.read(ariete['modelId']) is None
        assert json.loads(request('/__game-assets/use/test0', {}))['ready']
        cache.store('test10', specimen, {'category': '海军'})
        assert cache.read('test0') and cache.read('test1') is None
        old_conversion = CACHE / 'public/game-assets/test2.glb'
        old_conversion.write_bytes(raw)
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
            results = list(executor.map(lambda _: request(imported['modelUrl']), range(4)))
        assert all(result == raw for result in results)
        assert not old_conversion.exists()
        assert len(list(BACKGROUND.glob('*/*/model.glb'))) == 10
        untouched = BACKGROUND / 'notes.txt'
        untouched.write_text('保留用户文件', encoding='utf-8')
        for invalid in ['../outside', 'a/b', '..', 'GAME-A']:
            try:
                cache.read(invalid)
            except ValueError:
                pass
            else:
                raise AssertionError('越界编号未拒绝')
        assert untouched.read_text(encoding='utf-8') == '保留用户文件'
        assert hashlib.sha256(source.read_bytes()).hexdigest() == source_hash
        report['tests'].append({'lruLimit': 10, 'recencyPreserved': True, 'evictedModelRebuilt': True,
                                'concurrentReads': 4, 'conversionCopyEvicted': True, 'inMemoryUsageUpdatesRecency': True,
                                'unrelatedFilePreserved': True, 'gameSourceHashUnchanged': True})
        report['passed'] = True
    finally:
        if server and server.poll() is None:
            server.terminate()
            server.wait(timeout=20)
        log.close()
        (EVIDENCE / 'background-service-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
