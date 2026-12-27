"""复现启动收藏维护与实际背景争锁；对比旧实现并验证热启动、分项航母及预热完整性。"""
from pathlib import Path
from urllib.request import Request, urlopen
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parents[2]
OUT = WORK / '临时验收/20261027-背景启动与视频开关'
RUNTIME = WORK / '临时验收/20261025-背景修复/runtime/model-tools'
GAME = WORK / 'Empire Earth II'


def main():
    report = {'passed': False, 'cases': {}, 'checks': []}
    pool = ThreadPoolExecutor(max_workers=2)
    for mode in ['baseline', 'optimized']:
        cache = OUT / (mode + '-priority-' + str(time.time_ns()))
        stage = cache / 'service-tools'
        stage.mkdir(parents=True, exist_ok=True)
        for folder in [RUNTIME / 'tools', ROOT / 'model-tools'] + ([OUT / 'baseline-source'] if mode == 'baseline' else []):
            for p in folder.glob('*.py'):
                shutil.copy2(p, stage / p.name)
        log = (OUT / (mode + '-priority.log')).open('w', encoding='utf-8')
        process = None
        def start():
            nonlocal process, base
            handshake = cache / 'service.json'
            handshake.unlink(missing_ok=True)
            process = subprocess.Popen([str(RUNTIME / 'python.exe'), '-B', str(stage / 'resource_server.py'),
                '--game', str(GAME), '--cache', str(cache), '--handshake', str(handshake), '--token', 'e'*64, '--prewarm'],
                stdout=log, stderr=log, creationflags=0x08000000,
                env={**os.environ, 'PYTHONUTF8':'1','PYTHONIOENCODING':'utf-8'})
            began = time.perf_counter()
            while not handshake.exists():
                assert process.poll() is None and time.perf_counter()-began < 20
                time.sleep(.025)
            base = json.loads(handshake.read_text(encoding='utf-8'))['url']
        def stop():
            if process and process.poll() is None:
                process.terminate()
                process.wait(timeout=20)
        def request(route, body=None):
            began = time.perf_counter()
            with urlopen(Request(base+route, data=json.dumps(body).encode() if body is not None else None,
                                 headers={'Content-Type':'application/json'}),timeout=180) as r:
                raw = r.read()
            return raw, time.perf_counter()-began
        base = ''
        try:
            start()
            maintenance = pool.submit(request, '/__game-assets/use/shandong', {})
            time.sleep(.1)
            raw, cold = request('/game-assets/j20.glb')
            assert raw[:4] == b'glTF'
            use, maintenance_seconds = maintenance.result()
            row = {'coldSelectedSeconds':cold,'maintenanceSeconds':maintenance_seconds,
                   'maintenance':json.loads(use),'modelSha256':hashlib.sha256(raw).hexdigest()}
            state = json.loads(request('/__game-assets/status')[0])
            _, warm = request('/game-assets/j20.glb')
            row['warmSeconds'] = warm
            assert json.loads(request('/__game-assets/status')[0])['diagnostics']['conversions'] == state['diagnostics']['conversions']
            for _ in range(1800):
                state = json.loads(request('/__game-assets/status')[0])
                if state['phase'] in ('complete','partial'):
                    break
                time.sleep(.1)
            assert state['phase']=='complete' and len(state['ready'])==18 and not state['failed'], state
            stop()
            start()
            before = json.loads(request('/__game-assets/status')[0])
            raw, restart = request('/game-assets/j20.glb')
            row['restartSeconds'] = restart
            after = json.loads(request('/__game-assets/status')[0])
            assert after['diagnostics']['conversions']==before['diagnostics']['conversions']==0
            assert hashlib.sha256(raw).hexdigest()==row['modelSha256']
            report['cases'][mode]=row
            print(mode,json.dumps(row),flush=True)
        finally:
            stop()
            log.close()
            (OUT/'priority-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    pool.shutdown()
    assert report['cases']['optimized']['maintenance']['ready'] is False
    assert report['cases']['optimized']['maintenanceSeconds']<1
    assert report['cases']['optimized']['modelSha256']==report['cases']['baseline']['modelSha256']
    report['checks']=['未选收藏维护不再转换或争用前台锁','12预设与6项航母依赖全部成功',
                      '热读和重启复用无转换','优化前后歼20 GLB逐字节摘要一致']
    report['passed']=True
    (OUT/'priority-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps(report,ensure_ascii=False),flush=True)


if __name__=='__main__':
    main()
