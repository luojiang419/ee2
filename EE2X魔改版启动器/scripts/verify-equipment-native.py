"""本地候选打包及原生资源桥接冒烟；不覆盖安装、不使用真实账号。"""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import time
import zipfile
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / 'output' / '临时验收/20261025-背景战斗CG'
OUTPUT = ROOT / 'output/背景战斗CG-20261025'


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    exe = OUTPUT / 'ee2x_mod_launcher.exe'
    shutil.copyfile(ROOT / 'src-tauri/target/release' / exe.name, exe)
    config = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
    files = []
    for pattern in config['bundle']['resources']:
        for source in (ROOT / 'src-tauri').glob(pattern):
            relative = source.relative_to(ROOT / 'src-tauri')
            target = OUTPUT / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
            assert hashlib.sha256(target.read_bytes()).digest() == hashlib.sha256(source.read_bytes()).digest()
            files.append(str(relative))
    assert len(files) == 9
    data = EVIDENCE / ('native-run-' + str(time.time_ns()))
    data.mkdir(parents=True)
    game = ROOT / 'output/isolated-game/Empire Earth II'
    (data / 'config.json').write_text(json.dumps({'gameDir': str(game), 'setupCompleted': True,
        'setupPendingAuth': False, 'preferredResolution': '960x540', 'autoConnect': False,
        'userServerUrl': 'http://127.0.0.1:1', 'updateServerHttp': 'http://127.0.0.1:1',
        'updateServerWs': 'ws://127.0.0.1:1/ws', 'recordingPluginEnabled': False,
        'recordingAutoRecord': False, 'liveSandboxAutoStart': False, 'liveDefaultOnMigrated': True, 'optionalPluginsMigrated': True}, ensure_ascii=False), encoding='utf-8')
    marker = data / 'runtime/sandbox-reset-20261025.json'
    marker.parent.mkdir()
    marker.write_text('{}', encoding='utf-8')
    spec = json.loads((ROOT / 'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))['models']
    plugin = data / 'plugins/models' / spec['version']
    with zipfile.ZipFile(next((ROOT / 'output/optional-plugins').glob('models-*.zip'))) as archive:
        archive.extractall(plugin)
    (plugin / 'installed.json').write_text(json.dumps({'version': spec['version'], 'sha256': spec['sha256']}), encoding='utf-8')
    report = {'candidate': str(exe), 'sha256': hashlib.sha256(exe.read_bytes()).hexdigest(),
              'resourceCount': len(files), 'resourcesMatchSource': True, 'appData': str(data)}
    log = (EVIDENCE / 'native-background.log').open('w', encoding='utf-8')
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    started = time.perf_counter()
    process = subprocess.Popen([str(exe)], cwd=OUTPUT, startupinfo=startup,
        env={**os.environ, 'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE': str(data)}, stdout=log, stderr=log)
    try:
        handshake = None
        while time.perf_counter() - started < 45:
            handshake = next((data / 'model-cache').glob('*/service.json'), None)
            if handshake:
                break
            if process.poll() is not None:
                raise RuntimeError('原生启动器提前退出')
            time.sleep(.1)
        assert handshake, '原生前端未启动资源服务'
        base = json.loads(handshake.read_text(encoding='utf-8'))['url']
        with urlopen(base + '/game-assets/game99a.glb', timeout=60) as response:
            raw = response.read()
        assert raw[:4] == b'glTF'
        generated = next((data / 'backgrounds/models').glob('*/land/game99a/model.glb'))
        assert generated.read_bytes() == raw
        staged = handshake.parent / 'service-tools'
        for name in ['resource_server.py', 'game-library.py', 'background_cache.py', 'convert-game-models.py']:
            assert (staged / name).read_bytes() == (ROOT / 'model-tools' / name).read_bytes()
        new_models=[]
        for identifier in ['ticonderoga','tu160','leopard2a6','type055']:
            with urlopen(base + '/game-assets/' + identifier + '.glb', timeout=120) as response:
                model=response.read()
            assert model[:4] == b'glTF'
            new_models.append({'id':identifier,'bytes':len(model)})
        report['newModels']=new_models
        legacy=[]
        for key,identifier in [('58e8359f73dfdf252caa','ticonderoga'),('65a5ba3e1112a51dcc76','tu160'),('6abc0d835ceb42bd95a9','leopard2a6'),('7371d612ab759aeb7d46','type055')]:
            with urlopen(base + '/__game-assets/assets/' + key + '.glb', timeout=120) as response:
                old=response.read()
            with urlopen(base + '/game-assets/' + identifier + '.glb', timeout=120) as response:
                current=response.read()
            assert old==current
            with urlopen(base + '/__game-assets/metadata/game-' + key, timeout=120) as response:
                meta=json.loads(response.read())
            assert meta['id']=='game-' + key and meta['modelUrl'].endswith('game-' + key + '.glb')
            legacy.append(identifier)
        report['legacyIdsRebuilt']=legacy
        report.update(passed=True, nativeReadySeconds=time.perf_counter() - started,
                      backgroundBytes=len(raw), backgroundCategory='land', embeddedScriptsMatch=True,
                      oldPublishedRuntimeReused=True)
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
        log.close()
        (EVIDENCE / 'native-equipment-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
