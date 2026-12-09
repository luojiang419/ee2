"""仅监听127.0.0.1的受限联调服务；不会随正式程序分发。"""
import http.server
import json
import os
from pathlib import Path
import queue
import secrets
import subprocess
import threading
from urllib.parse import urlparse,parse_qs,unquote

ROOT=Path(__file__).resolve().parents[1]
RUN=Path(r"G:\EE2XYH\临时验收\20261115-工坊正式程序\native-live-094149")
PROFILE=RUN/'profile'
ENGINE=ROOT/'src-tauri/resources/studio-engine.exe'
KEY=secrets.token_hex(24)
PORT=1442
MESSAGES=queue.Queue()
LOCK=threading.Lock()
CANCEL=RUN/'qa-cancel'
ALLOWED={'bootstrap','save_settings','scan','pack','publish','history','receiver_check','receive','offline_apply','download_update','export_record','recover'}
CONFIG={'key':KEY,'downloadDir':str(RUN/'gui-download'),'exportPath':str(RUN/'gui-release-record-0.0.10.json'),'offlineZip':str(RUN/'gui-download/EE2X-game-0.0.10.zip')}

class Handler(http.server.BaseHTTPRequestHandler):
 def log_message(self,*_):pass
 def send_bytes(self,data,kind='application/json',code=200):
  self.send_response(code);self.send_header('Content-Type',kind);self.send_header('Content-Length',str(len(data)));self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(data)
 def do_GET(self):
  parsed=urlparse(self.path)
  if parsed.path=='/qa-events':
   if not secrets.compare_digest(parse_qs(parsed.query).get('key',[''])[0],KEY):return self.send_bytes(b'{}',code=403)
   self.send_response(200);self.send_header('Content-Type','text/event-stream');self.send_header('Cache-Control','no-store');self.end_headers()
   try:
    while True:
     try:payload='data: '+json.dumps(MESSAGES.get(timeout=2),ensure_ascii=False)+'\n\n'
     except queue.Empty:payload=': keepalive\n\n'
     self.wfile.write(payload.encode());self.wfile.flush()
   except (ConnectionError,OSError):pass
   return
  if parsed.path in ('/','/index.html'):
   html=(ROOT/'dist/index.html').read_text(encoding='utf-8')
   before='<script>window.__STUDIO_QA__='+json.dumps(CONFIG,ensure_ascii=False)+'</script><script src="/qa-bridge.js"></script>'
   return self.send_bytes(html.replace('<head>','<head>'+before,1).encode(),'text/html; charset=utf-8')
  if parsed.path=='/qa-bridge.js':return self.send_bytes((ROOT/'qa-output/qa-bridge.js').read_bytes(),'text/javascript')
  path=(ROOT/'dist'/unquote(parsed.path.lstrip('/'))).resolve()
  if not path.is_relative_to((ROOT/'dist').resolve()) or not path.is_file():return self.send_bytes(b'{}',code=404)
  kind='text/javascript' if path.suffix=='.js' else 'text/css' if path.suffix=='.css' else 'image/x-icon' if path.suffix=='.ico' else 'application/octet-stream'
  self.send_bytes(path.read_bytes(),kind)
 def do_POST(self):
  if self.path!='/qa-api' or self.headers.get('Origin')!=f'http://127.0.0.1:{PORT}' or not secrets.compare_digest(self.headers.get('X-Studio-QA',''),KEY):return self.send_bytes(b'{}',code=403)
  try:
   length=int(self.headers.get('Content-Length',0))
   if length>4*1024*1024:raise ValueError('请求过大')
   payload=json.loads(self.rfile.read(length))
   if payload['command']=='studio_cancel':CANCEL.write_text('cancel');return self.send_bytes(b'{"value":true}')
   if payload['command']!='studio_run':raise ValueError('未知测试命令')
   name=payload['args']['command'];args=payload['args'].get('args',{})
   if name not in ALLOWED:raise ValueError('测试服务不开放凭据和签名私钥操作')
   if args.get('repoId') and args['repoId']!='jiangjiang419/ee2x-update-studio-test-20261115-084321-9e51':raise ValueError('仅允许既有临时测试仓库')
   for field in ['oldPath','newPath','outputDir','targetPath','packagePath','path']:
    if args.get(field) and not Path(args[field]).resolve().is_relative_to(RUN):raise ValueError('测试文件操作越界')
   if not LOCK.acquire(blocking=False):raise ValueError('已有操作进行中')
   try:
    CANCEL.unlink(missing_ok=True)
    request={'command':name,'args':args,'appDataPath':str(PROFILE),'cancelPath':str(CANCEL),'parentPid':os.getpid()}
    process=subprocess.Popen([str(ENGINE)],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
    process.stdin.write((json.dumps(request)+'\n').encode());process.stdin.close()
    result,error=None,None
    for line in process.stdout:
     value=json.loads(line.decode('utf-8'))
     if value['type']=='result':result=value['value']
     elif value['type']=='error':error=value['message']
     else:MESSAGES.put(value)
    process.wait()
    if error:raise ValueError(error)
    self.send_bytes(json.dumps({'value':result},ensure_ascii=False).encode())
   finally:LOCK.release()
  except Exception as error:
   self.send_bytes(json.dumps({'error':str(error)},ensure_ascii=False).encode())

(RUN/'qa-server.json').write_text(json.dumps({'pid':os.getpid(),'port':PORT,'scope':'test-only loopback bridge to real engine'},indent=2),encoding='utf-8')
print('QA bridge ready at http://127.0.0.1:'+str(PORT),flush=True)
http.server.ThreadingHTTPServer(('127.0.0.1',PORT),Handler).serve_forever()
