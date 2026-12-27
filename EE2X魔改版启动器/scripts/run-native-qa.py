"""隔离数据目录与业务接口，实际运行原生启动器；魔塔依赖走真实公开下载。"""
from pathlib import Path
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import subprocess
import threading

ROOT = Path(__file__).resolve().parent.parent
EVIDENCE = ROOT / 'output' / '临时验收/20261025-插件与武备库'
DATA = EVIDENCE / 'native-qa-appdata'
DATA.mkdir(parents=True, exist_ok=True)


class Api(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        self.reply()

    def do_POST(self):
        self.rfile.read(int(self.headers.get('Content-Length', '0')))
        self.reply()

    def reply(self):
        value = {}
        code = 200
        if '/latest' in self.path:
            code, value = 404, {'message': '当前渠道尚无版本'}
        elif '/rooms' in self.path:
            value = {'rooms': []}
        elif '/sessions' in self.path:
            now = datetime.now(timezone.utc).isoformat()
            value = {'sessions': [{'sessionKey': 'local-qa-match', 'gameSeconds': 120, 'observedAt': now, 'receivedAt': now, 'roundId': 'a' * 64,
                                  'players': [{'slot': i, 'name': name, 'teamId': str(i), 'isComputer': False, 'isObserver': False, 'avatar': ''} for i, name in [(1, '本地验收甲'), (2, '本地验收乙')]]}]}
        elif '/online' in self.path:
            value = {'users': [], 'players': []}
        elif '/profile' in self.path or '/userinfo' in self.path:
            value = {'username': '本地验收', 'avatar': '', 'signature': '本地验收数据'}
        elif '/history' in self.path:
            value = {'matches': [], 'history': [], 'tierChanges': []}
        elif '/reports' in self.path:
            value = {'reports': []}
        else:
            value = {'success': True}
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(value, ensure_ascii=False).encode())


def main():
    api = ThreadingHTTPServer(('127.0.0.1', 18097), Api)
    threading.Thread(target=api.serve_forever, daemon=True).start()
    if not (DATA / 'config.json').exists():
        config = {'gameDir': str(ROOT / 'output/isolated-game/Empire Earth II'), 'setupCompleted': True, 'setupPendingAuth': False,
                  'preferredResolution': '1600x960', 'userServerUrl': 'http://127.0.0.1:18097', 'updateServerHttp': 'http://127.0.0.1:18097',
                  'updateServerWs': 'ws://127.0.0.1:18097/ws', 'autoConnect': False, 'recordingSaveDir': str(EVIDENCE / 'recordings'),
                  'liveSandboxAutoStart': True, 'liveFormalLaunchMigrated': True, 'recordingAutoRecord': True}
        (DATA / 'config.json').write_text(json.dumps(config, ensure_ascii=False), encoding='utf-8')
        (DATA / 'user.json').write_text(json.dumps({'username':'本地验收','avatar':'','token':'local-test-only','loginTime':datetime.now(timezone.utc).isoformat()},ensure_ascii=False),encoding='utf-8')
        for name in ['plugins/sandbox/old/live/probe.exe','runtime/live-outbox/old-frame.json.gz','runtime/endgame-archive/keep.txt']:
            file = DATA / name
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(b'local-qa-fixture')
    with (EVIDENCE / 'native-qa.log').open('w', encoding='utf-8') as log:
        process = subprocess.Popen([str(ROOT / 'src-tauri/target/debug/ee2x_mod_launcher.exe')],env={**os.environ,'EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE':str(DATA)},stdout=log,stderr=log)
        (EVIDENCE / 'native-qa-pid.json').write_text(json.dumps({'pid':process.pid}),encoding='utf-8')
        print('native QA process', process.pid, flush=True)
        try:
            process.wait()
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait()
            api.shutdown()


if __name__ == '__main__':
    main()
