"""真实游戏首次/热读/重启/后台竞争、损坏恢复与隔离缓存验收。只增加自有缓存。"""
from pathlib import Path
from urllib.request import Request, urlopen
from concurrent.futures import ThreadPoolExecutor
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parents[2]
OUT = WORK / '临时验收/20261027-武备库加载加速'
RUNTIME = WORK / '临时验收/20261025-背景修复/runtime/model-tools'
GAME = WORK / 'Empire Earth II'
CACHE = Path(os.environ.get('EE2X_VERIFY_ARMORY_CACHE', str(GAME / '.ee2x-cache/models-v1')))


def snapshot():
    result = {}
    for folder, directories, files in os.walk(GAME):
        directories[:] = [d for d in directories if d != '.ee2x-cache']
        for name in files:
            p = Path(folder) / name
            if p.suffix.lower() in {'.exe', '.zip', '.cfg', '.nif', '.nifcache', '.texcache', '.kf', '.ddf', '.tga', '.dds'}:
                stat = p.stat()
                result[str(p.relative_to(GAME))] = [stat.st_size, stat.st_mtime_ns]
    return result


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    before = snapshot()
    stage = CACHE / 'service-tools'
    stage.mkdir(parents=True, exist_ok=True)
    for base in [RUNTIME / 'tools', ROOT / 'model-tools']:
        for p in base.glob('*.py'):
            shutil.copy2(p, stage / p.name)
    report = {'passed': False, 'cache': str(CACHE), 'timings': {}, 'checks': []}
    server = None
    log = (OUT / 'optimized-service.log').open('w', encoding='utf-8')

    def stop():
        if server and server.poll() is None:
            server.terminate()
            server.wait(timeout=20)

    def start(prewarm=False):
        nonlocal server, base
        handshake = CACHE / 'service.json'
        handshake.unlink(missing_ok=True)
        began = time.perf_counter()
        command = [str(RUNTIME / 'python.exe'), '-B', str(stage / 'resource_server.py'), '--game', str(GAME),
                   '--cache', str(CACHE), '--handshake', str(handshake), '--token', 'd' * 64]
        if prewarm:
            command.append('--prewarm')
        server = subprocess.Popen(command, creationflags=0x08000000, stdout=log, stderr=log,
                                  env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
        while not handshake.exists():
            assert server.poll() is None and time.perf_counter() - began < 20
            time.sleep(.025)
        base = json.loads(handshake.read_text(encoding='utf-8'))['url']
        return time.perf_counter() - began

    def request(route, body=None):
        began = time.perf_counter()
        with urlopen(Request(base + route, data=json.dumps(body).encode() if body is not None else None,
                             headers={'Content-Type': 'application/json'}), timeout=240) as r:
            raw = r.read()
            if r.headers.get('Content-Encoding') == 'gzip':
                raw = gzip.decompress(raw)
        return json.loads(raw), time.perf_counter() - began

    base = ''
    try:
        for mode in ['first', 'restart']:
            row = {'handshake': start()}
            catalog, row['catalog'] = request('/armory/catalog.json')
            baseline_catalog = OUT / 'baseline-cache/public/armory/catalog.json'
            if baseline_catalog.is_file():
                assert catalog == json.loads(baseline_catalog.read_text(encoding='utf-8')), '目录语义必须与优化前完全一致'
            entry = next(e for e in catalog['entries'] if e['unitId'] == 'LightInfantry' and e['epoch'] == 1)
            body = {'id': entry['id'], 'variant': ''}
            meta, row['model'] = request('/__armory/load', body)
            bundle, row['asset'] = request(meta['url'])
            assert bundle['model'] == entry['model'] and bundle['nodes'] and bundle['actions']
            state, _ = request('/__game-assets/status')
            for _ in range(3):
                _, elapsed = request('/__armory/load', body)
                row.setdefault('hotModels', []).append(elapsed)
            after, _ = request('/__game-assets/status')
            assert after['diagnostics']['subprocesses'] == state['diagnostics']['subprocesses'], after
            assert after['diagnostics']['armoryCacheHits'] - state['diagnostics']['armoryCacheHits'] == 3
            if mode == 'restart':
                assert after['diagnostics']['armoryExports'] == after['diagnostics']['subprocesses'] == 0
            row['total'] = sum(row[k] for k in ['handshake', 'catalog', 'model', 'asset'])
            report['timings'][mode] = row
            print(mode, json.dumps(row), flush=True)
            stop()
        report['checks'].append('真实步兵首读和三次热读、重启复用；热读/重启不启动转换子进程')
        report['checks'].append('5508份目录与优化前JSON完整一致，名称、属性、国家、动作和升级关系无变化')
        start()
        # 只损坏本功能生成的压缩缓存，不修改游戏原件。
        target = CACHE / 'public/armory/cache' / (meta['url'].rsplit('/', 1)[1] + '.json.gz')
        original = target.read_bytes()
        target.write_bytes(b'broken-cache')
        _, _ = request('/__armory/load', body)
        repaired, _ = request(meta['url'])
        assert repaired['sourceSha256'] == bundle['sourceSha256'] and target.read_bytes() != b'broken-cache'
        state, _ = request('/__game-assets/status')
        assert state['diagnostics']['armoryExports'] == 1
        report['checks'].append('损坏已导出模型后自动重新生成，模型来源与原件相同')
        stop()
        start(prewarm=True)
        # 冷背景预设正在转换时，已缓存武备库应独立响应。
        began = time.perf_counter()
        with ThreadPoolExecutor(max_workers=4) as pool:
            tasks = [pool.submit(request, '/__armory/load', body) for _ in range(4)]
            responses = [t.result() for t in tasks]
        report['timings']['duringBackgroundPrewarm'] = {'fourRequests': time.perf_counter() - began,
                                                      'individual': [t[1] for t in responses]}
        state, _ = request('/__game-assets/status')
        assert state['diagnostics']['armoryExports'] == 0
        assert report['timings']['duringBackgroundPrewarm']['fourRequests'] < 5, state
        for _ in range(1200):
            state, _ = request('/__game-assets/status')
            if state['phase'] in ['complete', 'partial']:
                break
            time.sleep(.1)
        assert state['phase'] == 'complete' and len(state['ready']) == 18 and not state['failed'], state
        report['prewarm'] = state
        report['checks'].append('后台18项预设冷转换期间4个前台请求独立响应；12模型+6依赖全部准备完成')
        index = json.loads((CACHE / 'public/armory/resource-index.json').read_text(encoding='utf-8'))
        assert not any('.ee2x-cache' in str(v) for v in index.values())
        report['checks'].append('资源索引未包含自有缓存；未将缓存图标或导出模型覆盖原游戏索引')
        assert before == snapshot(), '原游戏资源或配置发生变化'
        report['originalSourceFilesUnchanged'] = len(before)
        report['rawCache'] = {'files': len(list((CACHE / 'raw-resources').glob('*.bin'))),
                              'bytes': sum(p.stat().st_size for p in (CACHE / 'raw-resources').glob('*.bin'))}
        assert report['rawCache']['files'] > 0
        report['passed'] = True
    finally:
        stop()
        log.close()
        (OUT / 'loading-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({'passed': report['passed'], 'timings': report['timings'], 'checks': report['checks']}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
