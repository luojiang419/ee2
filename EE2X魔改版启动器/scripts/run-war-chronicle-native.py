from pathlib import Path
import os,subprocess,socket,time,json
root=Path.cwd();out=(Path(__file__).resolve().parents[1]/'output/临时验收/20261025-烽火长卷正式发布');stage=out/'native-launcher';profile=out/'native-profile'
with socket.socket() as sock:assert sock.connect_ex(('127.0.0.1',1465))!=0,'原生验收端口已被占用，拒绝连接其他浏览器'
startup=subprocess.STARTUPINFO();startup.dwFlags|=subprocess.STARTF_USESHOWWINDOW;startup.wShowWindow=0
with (out/'native-loading.log').open('w',encoding='utf-8') as log:
 child=subprocess.Popen([str(stage/'ee2x_mod_launcher.exe')],cwd=stage,startupinfo=startup,env={**os.environ,'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE':str(profile),'WEBVIEW2_USER_DATA_FOLDER':str(profile/'webview'),'WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS':'--remote-debugging-address=127.0.0.1 --remote-debugging-port=1465'},stdout=log,stderr=log)
 try:
  deadline=time.monotonic()+25
  while time.monotonic()<deadline:
   assert child.poll() is None,'原生验收进程提前退出'
   with socket.socket() as sock:
    if sock.connect_ex(('127.0.0.1',1465))==0:break
   time.sleep(.1)
  else:raise RuntimeError('原生WebView2未打开验收端口')
  result=subprocess.run(['node','scripts/verify-war-chronicle-native.mjs'],cwd=root);assert result.returncode==0
 finally:
  if child.poll() is None:child.terminate()
  try:child.wait(timeout=10)
  except subprocess.TimeoutExpired:child.kill();child.wait()
print((out/'native-loading-verification.json').read_text(encoding='utf-8'))
