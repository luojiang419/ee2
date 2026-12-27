from pathlib import Path
import json,shutil,subprocess,os
ROOT=Path.cwd();E=(Path(__file__).resolve().parents[1]/'output/临时验收/20261025-武备库两栏布局')
session=json.loads((E/'native-session.json').read_text(encoding='utf-8'));run=Path(session['run']);install=run/'launcher'
shutil.copy2(ROOT/'src-tauri/target/release/ee2x_mod_launcher.exe',install/'ee2x_mod_launcher.exe')
startup=subprocess.STARTUPINFO();startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW;startup.wShowWindow=0
with (run/'native-final.log').open('w',encoding='utf-8') as log:
 child=subprocess.Popen([str(install/'ee2x_mod_launcher.exe')],cwd=install,startupinfo=startup,stdout=log,stderr=log,env={**os.environ,'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE':str(run/'appdata'),'WEBVIEW2_USER_DATA_FOLDER':str(run/'webview-final')})
 (E/'native-session.json').write_text(json.dumps({'pid':child.pid,'run':str(run),'candidate':str(install/'ee2x_mod_launcher.exe')},ensure_ascii=False,indent=2),encoding='utf-8');print(child.pid,flush=True)
 try:child.wait(timeout=300)
 finally:
  if child.poll() is None:child.terminate();child.wait(timeout=15)
