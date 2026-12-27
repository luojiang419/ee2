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
OUT = ROOT / 'output/背景快速响应与启动视频开关-20261027'
EVIDENCE = WORK / '临时验收/20261027-背景启动与视频开关'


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
    (OUT / '使用说明.md').write_text('''# 背景快速响应与启动视频开关

版本保持2.1.3，仅本地候选。请退出旧启动器后运行同目录的ee2x_mod_launcher.exe，保留resources目录。

- 当前背景优先读取，未选收藏不再在启动时排队转换；已有磁盘缓存直接复用。飞机可选尾迹随后接入，完整海空演出保留。
- 背景设置的“游戏启动画面”卡片内新增滑动开关“播放游戏启动视频”，开/关立即保存到真实游戏和UP配置，下次启动游戏生效。切换无需下载转码工具；请在退出游戏后操作。
- 本机冷缓存维护竞争测试中，当前模型读取13.1→6.7秒；热读约5–6毫秒。浏览器完整首帧约1.4–3.3秒，时间取决于CPU、磁盘和GPU。
- 保留既有武备库全屏与缓存修复。游戏内缓存为.ee2x-cache/models-v1，不可写时回退启动器目录。
- 未发布线上，未自动替换已安装版本；运行旧启动器不会获得本轮修改。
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
            background_began = time.perf_counter()
            with urlopen(base + '/game-assets/j20.glb', timeout=60) as response:
                background_raw = response.read()
            assert background_raw[:4] == b'glTF'
            report['nativeBackgroundReadSeconds'] = time.perf_counter() - background_began
            before = request('/__game-assets/status')
            request('/__armory/load', {'id': entry['id'], 'variant': ''})
            after = request('/__game-assets/status')
            assert after['diagnostics']['armoryExports'] == before['diagnostics']['armoryExports']
            assert after['cacheRoot'] == str(game / '.ee2x-cache/models-v1')
            embedded = []
            for name in ['armory_cache.py','game_resources.py','game_unit_names.py','armory_model.py',
                         'resource_server.py','armory_catalog.py','model_cache_support.py','export_carrier_cinema.py']:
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
