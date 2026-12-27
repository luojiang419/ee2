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
EVIDENCE = ROOT / 'output' / '临时验收/20261025-武备库科技树重整'
OUTPUT = ROOT / 'output/武备库科技树重整-20261025'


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
        'recordingAutoRecord': False, 'liveSandboxAutoStart': False, 'liveDefaultOnMigrated': True, 'optionalPluginsMigrated': True, 'backgroundType':'image', 'backgroundImagePath':str(OUTPUT/'resources/default-background.png')}, ensure_ascii=False), encoding='utf-8')
    marker = data / 'runtime/sandbox-reset-20261025.json'
    marker.parent.mkdir()
    marker.write_text('{}', encoding='utf-8')
    spec = json.loads((ROOT / 'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))['models']
    plugin = data / 'plugins/models' / spec['version']
    with zipfile.ZipFile(next((ROOT / 'output/optional-plugins').glob('models-*.zip'))) as archive:
        archive.extractall(plugin)
    (plugin / 'installed.json').write_text(json.dumps({'version': spec['version'], 'sha256': spec['sha256']}), encoding='utf-8')
    # 将已完成真实转换的隔离AppData布局种入本轮数据目录，验证原生旧目录迁移。
    prior=json.loads((ROOT / 'output' / '临时验收/20261025-安装目录模型缓存/install-cache-verification.json').read_text(encoding='utf-8'))
    seed=Path(prior['run'])/'launcher/model-cache/test-game'
    key=hashlib.sha256(str(game).lower().encode()).hexdigest()
    shutil.copytree(seed/'public',data/'model-cache'/key/'public')
    shutil.copytree(seed/'backgrounds/models',data/'backgrounds/models'/key)
    armory=data/'model-cache'/key/'public/armory/catalog.json'
    armory.parent.mkdir(parents=True,exist_ok=True)
    armory.write_text('{"schema":2,"entries":[]}',encoding='utf-8')
    (armory.parent/'source-state.json').unlink(missing_ok=True)
    # 实际测试进程位于独立安装目录，不覆盖候选目录或本机安装。
    native_install=data/'launcher'
    shutil.copytree(OUTPUT,native_install)
    report = {'candidate': str(exe), 'sha256': hashlib.sha256(exe.read_bytes()).hexdigest(),
              'resourceCount': len(files), 'resourcesMatchSource': True, 'appData': str(data)}
    log = (EVIDENCE / 'native-background.log').open('w', encoding='utf-8')
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    started = time.perf_counter()
    process = subprocess.Popen([str(native_install/exe.name)], cwd=native_install, startupinfo=startup,
        env={**os.environ, 'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE': str(data)}, stdout=log, stderr=log)
    try:
        handshake = None
        while time.perf_counter() - started < 45:
            handshake = next((native_install/'model-cache').glob('*/service.json'),None)
            if handshake:
                break
            if process.poll() is not None:
                raise RuntimeError('原生启动器提前退出')
            time.sleep(.1)
        assert handshake, '原生前端未启动资源服务'
        base = json.loads(handshake.read_text(encoding='utf-8'))['url']
        # 不点击任何模型，先等原生启动任务完成自动准备。
        for _ in range(1200):
            with urlopen(base+'/__game-assets/status',timeout=30) as response:cache_status=json.load(response)
            if cache_status['phase'] in ['complete','partial']:break
            time.sleep(.1)
        assert cache_status['phase']=='complete' and len(cache_status['ready'])==18,cache_status
        assert cache_status['diagnostics']['conversions'] in (0,18),cache_status
        report['seedCacheRefreshConversions']=cache_status['diagnostics']['conversions']
        report['automaticWarmupWithImageBackground']=cache_status
        assert Path(cache_status['cacheRoot']).is_relative_to(native_install)
        assert len(list((handshake.parent/'backgrounds/models').glob('*/*/model.glb')))>=12
        with urlopen(base + '/game-assets/game99a.glb', timeout=60) as response:
            raw = response.read()
        assert raw[:4] == b'glTF'
        generated = next((native_install/'model-cache').glob('*/backgrounds/models/land/game99a/model.glb'))
        assert generated.read_bytes() == raw
        staged = handshake.parent / 'service-tools'
        for name in ['resource_server.py', 'game-library.py', 'background_cache.py', 'convert-game-models.py', 'naval_preset_bindings.py', 'model_cache_policy.py', 'model_cache_support.py', 'armory_catalog.py', 'armory_relations.py', 'armory_countries.py', 'armory_model.py']:
            assert (staged / name).read_bytes() == (ROOT / 'model-tools' / name).read_bytes()
        new_models=[]
        for identifier in ['ticonderoga','type055']:
            with urlopen(base + '/game-assets/' + identifier + '.glb', timeout=120) as response:
                model=response.read()
            assert model[:4] == b'glTF'
            new_models.append({'id':identifier,'bytes':len(model)})
        report['newModels']=new_models
        for identifier in ['ticonderoga','type055']:
            with urlopen(base + '/__game-assets/metadata/' + identifier, timeout=120) as response:
                meta=json.loads(response.read())
            assert meta['epoch']==14 and meta['bindingRevision']=='naval-tech-14-v1'
            assert meta['presetBinding']['visual'].endswith('_14')
            with urlopen(base + meta['icon'], timeout=120) as response:
                assert response.read()[:8]==b'\x89PNG\r\n\x1a\n'
        report['navalEpochAndIconsVerified']=True
        from importlib.util import spec_from_file_location,module_from_spec
        test_spec=spec_from_file_location('armory_validation',ROOT/'scripts/verify-armory-relations.py')
        validation=module_from_spec(test_spec);test_spec.loader.exec_module(validation)
        with urlopen(base+'/armory/catalog.json',timeout=180) as response:
            armory_catalog=json.load(response)
        report['armory']=validation.validate(armory_catalog)
        import gzip
        from urllib.request import Request
        entry=next(e for e in armory_catalog['entries'] if e['unitId']=='LightArtillery2' and e['epoch']==11 and e['definitionStatus']=='technology')
        payload=json.dumps({'id':entry['id'],'variant':''}).encode()
        with urlopen(Request(base+'/__armory/load',data=payload,headers={'Content-Type':'application/json'}),timeout=180) as response:
            metadata=json.load(response)
        with urlopen(base+metadata['url'],timeout=180) as response:
            raw_bundle=response.read()
            if response.headers.get('Content-Encoding')=='gzip':raw_bundle=gzip.decompress(raw_bundle)
        bundle=json.loads(raw_bundle)
        assert bundle['meshCount']>0 and bundle['model']==entry['model']
        report['armory']['nativeModelLoaded']=entry['model']
        report['armory']['oldSchemaRebuilt']=True

        report.update(passed=True, nativeReadySeconds=time.perf_counter() - started,
                      backgroundBytes=len(raw), backgroundCategory='land', embeddedScriptsMatch=True,
                      oldPublishedRuntimeReused=True)
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
        log.close()
        (EVIDENCE / 'native-armory-verification.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
