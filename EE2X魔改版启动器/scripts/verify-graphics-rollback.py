"""生产App恢复回归；开始游戏命令用隔离夹具，不运行游戏。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import threading
from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/graphics-recovery-ui'; OUT.mkdir(parents=True, exist_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
fixture = '''
const recoveryInvoke=window.__TAURI_INTERNALS__.invoke;
window.__recoveryCalls=[];
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 window.__recoveryCalls.push(command);
 if(command==='graphics_setup_pending'||command==='configure_game_graphics')throw Error('恢复版仍调用显卡检测');
 if(command==='start_game')return {ok:true};
 return recoveryInvoke(command,args);
};'''
report = {'passed': False, 'errors': [], 'checks': []}
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True)
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        page.on('pageerror', lambda error: report['errors'].append(str(error)))
        page.add_init_script(make_bridge(ROOT, '') + fixture)
        page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'), lambda route: route.fulfill(status=200, content_type='application/json', body='{}'))
        page.goto(f'http://127.0.0.1:{server.server_port}')
        start = page.get_by_role('button', name='开始游戏', exact=True)
        expect(start).to_be_enabled()
        expect(page.locator('.graphics-setup-overlay')).to_have_count(0)
        start.click()
        page.wait_for_function("window.__recoveryCalls.includes('start_game')")
        calls = page.evaluate('window.__recoveryCalls')
        assert not any(command in ['graphics_setup_pending', 'configure_game_graphics'] for command in calls), calls
        assert calls.count('start_game') == 1
        assert not report['errors'], report['errors']
        report.update({'passed': True, 'checks': ['启动无显卡检测', '点击开始无显卡检测', '无显卡弹层', '正常调用原开始游戏入口']})
        page.screenshot(path=str(OUT / 'recovered.png'))
        browser.close()
finally:
    server.shutdown()
    (OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
