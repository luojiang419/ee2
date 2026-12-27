"""合并全屏与缓存加速的本地候选；隔离配置启动真实EXE，验证实际缓存服务。"""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import time
from urllib.request import Request, urlopen
import zipfile

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT.parents[2]
OUT = ROOT / 'output/武备库全屏与加载加速-20261027'
EVIDENCE = WORK / '临时验收/20261027-武备库加载加速'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    exe = ROOT / 'src-tauri/target/release/ee2x_mod_launcher.exe'
    files = [OUT / exe.name]
    shutil.copy2(exe, files[0])
    spec = json.loads((ROOT / 'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
    for pattern in spec['bundle']['resources']:
        for source in (ROOT / 'src-tauri').glob(pattern):
            if not source.is_file():
                continue
            target = OUT / source.relative_to(ROOT / 'src-tauri')
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target)
            assert source.read_bytes() == target.read_bytes()
            files.append(target)
    assert len(files) == 17
    (OUT / '使用说明.md').write_text('''# 武备库全屏与加载加速本地候选

版本保持2.1.3，仅本地交付，未发布或覆盖安装。
请退出旧启动器后运行本目录ee2x_mod_launcher.exe，并保留resources目录。

- 武备库铺满当前窗口；最大化/全屏时四边贴合，高分辨率不再居中缩成固定尺寸。
- 模型缓存优先保存在所选游戏目录的`.ee2x-cache/models-v1/`；不可写时回退启动器目录`model-cache/游戏路径摘要/`。
- 仅按需解包和转换资源，不在游戏原资产目录放松散模型，不更改游戏配置、EXE、数据库或ZIP。后台优先准备武备库首屏；已有缓存直接读取。
- 首次准备一次目录和模型，之后持续复用；游戏来源或转换规则变化时自动失效并重新准备，损坏缓存可重建。
- 本机真实空缓存约12秒准备原生数据，重启约0.32秒；完整浏览器画面约1秒。具体时间取决于磁盘、CPU和GPU，不代表所有电脑的固定耗时。
''', encoding='utf-8')
    manifest = [{'path': str(p.relative_to(OUT)), 'bytes': p.stat().st_size,
                 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for p in files]
    (OUT / '文件校验.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    run = EVIDENCE / ('native-' + str(time.time_ns()))
    data = run / 'appdata'
    data.mkdir(parents=True)
    game = WORK / 'Empire Earth II'
    (data / 'config.json').write_text(json.dumps({'gameDir': str(game), 'setupCompleted': True,
        'setupPendingAuth': False, 'preferredResolution': '960x540', 'autoConnect': False,
        'userServerUrl': 'http://127.0.0.1:1', 'updateServerHttp': 'http://127.0.0.1:1',
        'updateServerWs': 'ws://127.0.0.1:1/ws', 'recordingPluginEnabled': False,
        'recordingAutoRecord': False, 'liveSandboxAutoStart': False, 'liveDefaultOnMigrated': True, 'optionalPluginsMigrated': True,
        'backgroundType': 'image', 'backgroundImagePath': str(OUT / 'resources/default-background.png')},
        ensure_ascii=False), encoding='utf-8')
    marker = data / 'runtime/sandbox-reset-20261025.json'
    marker.parent.mkdir()
    marker.write_text('{}')
    plugin_spec = json.loads((ROOT / 'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))['models']
    plugin = data / 'plugins/models' / plugin_spec['version']
    with zipfile.ZipFile(next((ROOT / 'output/optional-plugins').glob('models-*.zip'))) as archive:
        archive.extractall(plugin)
    (plugin / 'installed.json').write_text(json.dumps({'version': plugin_spec['version'], 'sha256': plugin_spec['sha256']}))
    handshake = game / '.ee2x-cache/models-v1/service.json'
    handshake.unlink(missing_ok=True)
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    startup.wShowWindow = 0
    report = {'passed': False, 'candidate': str(files[0]), 'resources': len(files)-1, 'files': manifest,
              'nativeUiAutomated': False, 'published': False, 'installed': False}
    with (run / 'native.log').open('w', encoding='utf-8') as log:
        process = subprocess.Popen([str(files[0])], cwd=OUT, startupinfo=startup, stdout=log, stderr=log,
                                   env={**os.environ, 'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE': str(data),
                                        'WEBVIEW2_USER_DATA_FOLDER': str(run / 'webview')})
        started = time.perf_counter()
        try:
            while not handshake.exists():
                assert process.poll() is None and time.perf_counter()-started < 90, '原生服务未启动'
                time.sleep(.1)
            report['nativeServiceStartupSeconds'] = time.perf_counter()-started
            base = json.loads(handshake.read_text(encoding='utf-8'))['url']
            def request(route, body=None):
                with urlopen(Request(base+route, data=json.dumps(body).encode() if body else None,
                                     headers={'Content-Type': 'application/json'}), timeout=120) as r:
                    return json.loads(r.read())
            catalog = request('/armory/catalog.json')
            entry = next(e for e in catalog['entries'] if e['unitId']=='LightInfantry' and e['epoch']==1)
            request('/__armory/load', {'id': entry['id'], 'variant': ''})
            before = request('/__game-assets/status')
            request('/__armory/load', {'id': entry['id'], 'variant': ''})
            after = request('/__game-assets/status')
            assert after['diagnostics']['armoryExports'] == before['diagnostics']['armoryExports']
            assert after['cacheRoot'] == str(game / '.ee2x-cache/models-v1')
            embedded = []
            for name in ['armory_cache.py','game_resources.py','game_unit_names.py','armory_model.py',
                         'resource_server.py','armory_catalog.py','model_cache_support.py']:
                actual = game / '.ee2x-cache/models-v1/service-tools' / name
                assert actual.read_bytes() == (ROOT / 'model-tools' / name).read_bytes(), name
                embedded.append(name)
            report.update(passed=True, cacheRoot=after['cacheRoot'], catalogEntries=catalog['entryCount'],
                          embeddedScriptsMatch=embedded, warmModelNoExport=True)
        finally:
            process.terminate()
            process.wait(timeout=20)
            # 服务收到原生父进程退出信号后自行结束，不触碰用户进程。
    (EVIDENCE / 'native-delivery.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k!='files'}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
