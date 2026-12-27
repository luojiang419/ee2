"""仅生成本轮本地候选，并以独立数据目录运行进行界面核验。"""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import time
import zipfile

EVIDENCE=(Path(__file__).resolve().parents[1]/'output/临时验收/20261025-武备库两栏布局')
WORKSPACE=EVIDENCE.parents[1]
ROOT=Path(__file__).resolve().parents[1]
OUTPUT=ROOT/'output/武备库两栏布局-2.1.0'
OUTPUT.mkdir(parents=True,exist_ok=True)
exe='ee2x_mod_launcher.exe'
shutil.copyfile(ROOT/'src-tauri/target/release'/exe,OUTPUT/exe)
config=json.loads((ROOT/'src-tauri/tauri.conf.json').read_text(encoding='utf-8'))
resources=[]
for pattern in config['bundle']['resources']:
    for source in (ROOT/'src-tauri').glob(pattern):
        relative=source.relative_to(ROOT/'src-tauri')
        target=OUTPUT/relative
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(source,target)
        assert target.read_bytes()==source.read_bytes()
        resources.append(str(relative))
assert len(resources)==9
readme='武备库两栏布局 · 2.1.0\n\n左侧单位卡片；右侧预览框内标题与基础属性，独立画布保证不遮挡模型。下方依次控制栏、单位介绍、时代升级。\n本地候选用于发布前检查，不安装覆盖现有程序。resources目录请与exe一起保留。\n'
(OUTPUT/'使用说明.md').write_text(readme,encoding='utf-8')
files={}
for source in [OUTPUT/exe,*[OUTPUT/r for r in resources]]:
    files[str(source.relative_to(OUTPUT))]={'bytes':source.stat().st_size,'sha256':hashlib.sha256(source.read_bytes()).hexdigest()}
(OUTPUT/'文件校验.json').write_text(json.dumps(files,ensure_ascii=False,indent=2),encoding='utf-8')
source_files=['src/armory/Armory.tsx','src/armory/armory.css','dist/index.html']
source_files.extend(str(p.relative_to(ROOT)).replace('\\','/') for p in (ROOT/'dist/assets').glob('index-*.css'))
source_manifest={name:hashlib.sha256((ROOT/name).read_bytes()).hexdigest() for name in source_files}
(EVIDENCE/'source-delivery.json').write_text(json.dumps({'candidate':str(OUTPUT/exe),'files':files,'source':source_manifest},ensure_ascii=False,indent=2),encoding='utf-8')
run=EVIDENCE/('native-run-'+str(time.time_ns()))
data=run/'appdata'
data.mkdir(parents=True)
install=run/'launcher'
shutil.copytree(OUTPUT,install)
game=ROOT/'output/isolated-game/Empire Earth II'
(data/'config.json').write_text(json.dumps({'gameDir':str(game),'setupCompleted':True,'setupPendingAuth':False,'preferredResolution':'960x540','autoConnect':False,'userServerUrl':'http://127.0.0.1:1','updateServerHttp':'http://127.0.0.1:1','updateServerWs':'ws://127.0.0.1:1/ws','recordingPluginEnabled':False,'recordingAutoRecord':False,'liveSandboxAutoStart':False,'liveDefaultOnMigrated':True,'optionalPluginsMigrated':True,'backgroundType':'image','backgroundImagePath':str(install/'resources/default-background.png')},ensure_ascii=False),encoding='utf-8')
marker=data/'runtime/sandbox-reset-20261025.json'
marker.parent.mkdir()
marker.write_text('{}',encoding='utf-8')
spec=json.loads((ROOT/'src-tauri/plugin-manifest.json').read_text(encoding='utf-8'))['models']
plugin=data/'plugins/models'/spec['version']
with zipfile.ZipFile(next((ROOT/'output/optional-plugins').glob('models-*.zip'))) as archive:
    archive.extractall(plugin)
(plugin/'installed.json').write_text(json.dumps({'version':spec['version'],'sha256':spec['sha256']}),encoding='utf-8')
startup=subprocess.STARTUPINFO()
startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW
startup.wShowWindow=0
with (run/'native.log').open('w',encoding='utf-8') as log:
    process=subprocess.Popen([str(install/exe)],cwd=install,startupinfo=startup,stdout=log,stderr=log,env={**os.environ,'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE':str(data),'WEBVIEW2_USER_DATA_FOLDER':str(run/'webview'),'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS':'--remote-debugging-port=9226 --enable-unsafe-swiftshader'})
    (EVIDENCE/'native-session.json').write_text(json.dumps({'pid':process.pid,'run':str(run),'candidate':str(OUTPUT/exe)},ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'pid':process.pid,'run':str(run),'candidate':str(OUTPUT/exe)},ensure_ascii=False),flush=True)
    try:
        process.wait(timeout=240)
    finally:
        if process.poll() is None:
            process.terminate()
            process.wait(timeout=15)
