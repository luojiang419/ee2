"""生产App显卡首次配置回归；显卡及启动IPC为夹具，不启动真实游戏。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import threading

from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/graphics-setup'
OUT.mkdir(parents=True, exist_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
report = {'passed': False, 'scope': '生产App与模拟IPC，不启动游戏', 'cases': [], 'errors': []}
fixture = r'''
window.__graphicsTest={pending:PENDING,fail:FAIL,calls:[],result:RESULT};
const graphicsInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 const t=window.__graphicsTest;
 t.calls.push(command);
 if(command==='graphics_setup_pending')return t.pending;
 if(command==='configure_game_graphics'){
  await new Promise(r=>setTimeout(r,200));
  if(t.fail)throw '隔离显卡检测失败';
  t.pending=false;return t.result;
 }
 if(command==='start_game')return {ok:true};
 return graphicsInvoke(command,args);
};
'''

try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True)
        cases = [
            ('startup-vulkan', True, False, 'vulkan', [{'name': 'NVIDIA GeForce RTX 3060', 'integrated': False}]),
            ('startup-integrated', True, False, 'dx9', [{'name': 'Intel Iris Xe', 'integrated': True}]),
            ('click-hybrid', False, False, 'vulkan', [{'name': 'Intel Iris Xe', 'integrated': True}, {'name': 'NVIDIA GeForce', 'integrated': False}]),
            ('failure-retry', True, True, 'dx9', [{'name': 'AMD Radeon Integrated', 'integrated': True}]),
            ('completed', False, False, 'dx9', []),
        ]
        for name, pending, fail, mode, adapters in cases:
            page = browser.new_page(viewport={'width': 1280, 'height': 800})
            page.on('pageerror', lambda error: report['errors'].append(str(error)))
            script = fixture.replace('PENDING', json.dumps(pending)).replace('FAIL', json.dumps(fail))
            script = script.replace('RESULT', json.dumps({'mode': mode, 'adapters': adapters}))
            page.add_init_script(make_bridge(ROOT, '') + script)
            page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'),
                       lambda route: route.fulfill(status=200, content_type='application/json', body='{}'))
            page.goto(f'http://127.0.0.1:{server.server_port}')
            button = page.get_by_role('button', name='开始游戏', exact=True)
            if name == 'failure-retry':
                expect(page.get_by_text('显卡自动配置失败，点击开始游戏可重试。', exact=False)).to_be_visible()
                expect(page.locator('.graphics-setup-overlay')).to_have_count(0)
                page.evaluate('window.__graphicsTest.fail=false')
                button.click()
            elif name == 'click-hybrid':
                page.wait_for_function("window.__graphicsTest.calls.includes('graphics_setup_pending')")
                page.evaluate('window.__graphicsTest.pending=true')
                button.click()
            if name != 'completed':
                expect(page.get_by_role('heading', name='显示模式已保存')).to_be_visible()
                expect(button).to_be_disabled()
                for adapter in adapters:
                    expect(page.locator('.graphics-setup-adapters').get_by_text(adapter['name'], exact=True)).to_be_visible()
                expect(page.locator('.graphics-setup-mode')).to_have_text('DirectX 9（d3d8to9）' if mode == 'dx9' else 'Vulkan（DXVK）')
                page.screenshot(path=str(OUT / f'{name}.png'))
                expect(page.locator('.graphics-setup-overlay')).to_have_count(0, timeout=6000)
            if name not in ('click-hybrid', 'failure-retry'):
                button.click()
            page.wait_for_function("window.__graphicsTest.calls.includes('start_game')")
            calls = page.evaluate('window.__graphicsTest.calls')
            configurations = calls.count('configure_game_graphics')
            assert configurations == (0 if name == 'completed' else 2 if fail else 1), calls
            assert calls.count('start_game') == 1, calls
            if pending:
                assert calls.index('check_updates') < calls.index('configure_game_graphics'), calls
            if configurations:
                assert calls.index('configure_game_graphics') < calls.index('start_game'), calls
            report['cases'].append({'name': name, 'passed': True, 'configurations': configurations})
            page.close()
        assert not report['errors'], report['errors']
        report['passed'] = True
        browser.close()
finally:
    server.shutdown()
    (OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
