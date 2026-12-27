"""生产App头像处理回归；仅向本机隔离接口提交，不创建真实账号。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import base64
import io
import json
from pathlib import Path
import random
import re
import threading

from PIL import Image
from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'output/avatar-upload'
FIXTURES = OUT / 'fixtures'
FIXTURES.mkdir(parents=True, exist_ok=True)
large = FIXTURES / 'large-portrait.png'
Image.frombytes('RGB', (3000, 4000), random.Random(136).randbytes(3000 * 4000 * 3)).save(large, compress_level=0)
small = FIXTURES / 'small-transparent.png'
Image.new('RGBA', (256, 128), (22, 128, 201, 110)).save(small)
transparent = FIXTURES / 'large-transparent.png'
Image.new('RGBA', (2400, 1200), (55, 163, 218, 110)).save(transparent)
oriented = FIXTURES / 'phone-orientation.jpg'
exif = Image.Exif(); exif[274] = 6
Image.new('RGB', (2200, 1400), (100, 155, 210)).save(oriented, quality=98, exif=exif)
corrupt = FIXTURES / 'unreadable.png'; corrupt.write_bytes(b'not an image')
requests = []


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path.startswith('/fixtures/'):
            self.path = '/output/avatar-upload' + self.path
            original = self.directory
            self.directory = str(ROOT)
            try:
                super().do_GET()
            finally:
                self.directory = original
        else:
            super().do_GET()

    def do_POST(self):
        length = int(self.headers['Content-Length'])
        payload = json.loads(self.rfile.read(length))
        requests.append({'path': self.path, 'bytes': length, 'payload': payload})
        status = 413 if length > 10 * 1024 * 1024 else 200
        response = json.dumps({'success': status == 200}).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(response)))
        self.end_headers(); self.wfile.write(response)


server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
fixture = r'''
window.__avatarTest={session:SIGNED_IN?user:null,wizard:WIZARD,hold:false,fail:false,calls:[]};
const originalDecode=window.createImageBitmap.bind(window);
window.createImageBitmap=async(...args)=>{const t=window.__avatarTest;if(t.hold)await new Promise(resolve=>t.release=resolve);return originalDecode(...args);};
const avatarInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 const t=window.__avatarTest;
 if(command==='auth_startup')return {status:t.session?'authenticated':'login_required',username:'',avatar:'',autoLogin:false,message:''};
 if(command==='bootstrap_state'){const b=await avatarInvoke(command,args);return {...b,user:t.session,config:{...b.config,setupPendingAuth:t.wizard&&!t.session}};}
 if(command==='get_profile')return {id:1,username:user.username,avatar:'',totalRuntimeSeconds:0,rankWins:0,rankLosses:0,combatPower:0,rankTier:'1',registerTime:'2026-11-29T00:00:00Z',lastLogin:'2026-11-29T00:00:00Z',lastSeen:'2026-11-29T00:00:00Z'};
 if(command==='fetch_player_archive')return {user:{id:1,username:user.username},growth:{dimensions:[],games:0,xp:0,missing:[]},matches:[]};
 if(command==='auth_register'||command==='update_avatar'){
  t.calls.push(command);
  const response=await fetch(command==='auth_register'?'/api/register':'/api/user/avatar/update',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});
  if(!response.ok)throw '注册图片请求过大';
  if(t.fail)throw '隔离测试：用户名已存在';
  if(command==='update_avatar')return '/avatars/fixture.webp';
  t.session={...user,avatar:args.avatar};return t.session;
 }
 return avatarInvoke(command,args);
};
'''
report = {'passed': False, 'scope': '生产App与本机10MB接口夹具，不创建真实账号', 'checks': [], 'errors': []}


def decode(data):
    return base64.b64decode(data.split(',', 1)[1])


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True)

        def open_app(signed_in=False, wizard=False):
            page = browser.new_page(viewport={'width': 1280, 'height': 800})
            page.on('pageerror', lambda error: report['errors'].append(str(error)))
            script = fixture.replace('SIGNED_IN', json.dumps(signed_in)).replace('WIZARD', json.dumps(wizard))
            page.add_init_script(make_bridge(ROOT, '') + script)
            page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'), lambda route: route.fulfill(status=200, content_type='application/json', body='{}'))
            page.goto(f'http://127.0.0.1:{server.server_port}')
            if not signed_in:
                page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True).click()
            return page

        page = open_app()
        page.evaluate('window.__avatarTest.hold=true')
        page.locator('.avatar-file-input').set_input_files(large)
        expect(page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True)).to_be_disabled()
        expect(page.get_by_role('button', name='正在处理头像...')).to_be_disabled()
        assert page.evaluate('()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(true)))')
        page.evaluate('window.__avatarTest.hold=false;window.__avatarTest.release()')
        preview = page.get_by_alt_text('注册头像预览')
        expect(preview).to_be_visible()
        page.wait_for_function('document.querySelector(".register-avatar-preview")?.naturalWidth===768')
        data_url = preview.get_attribute('src')
        normalized = Image.open(io.BytesIO(decode(data_url))).convert('RGB')
        assert normalized.size == (768, 1024)
        reference = page.evaluate('''async()=>{const image=await createImageBitmap(await(await fetch('/fixtures/large-portrait.png')).blob());const c=document.createElement('canvas');c.width=768;c.height=1024;const x=c.getContext('2d');x.imageSmoothingQuality='high';x.drawImage(image,0,0,768,1024);image.close();return c.toDataURL('image/png');}''')
        ref = Image.open(io.BytesIO(decode(reference))).convert('RGB')
        assert normalized.tobytes() == ref.tobytes(), '缩放后编码发生像素损失'
        page.get_by_placeholder('用户名', exact=True).fill('isolated-avatar-register')
        page.get_by_placeholder('密码', exact=True).fill('isolated-password')
        page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True).click()
        expect(page.locator('.user-pill')).to_be_visible()
        assert requests[-1]['path'] == '/api/register' and requests[-1]['bytes'] < 6 * 1024 * 1024
        assert requests[-1]['payload']['avatar'] == data_url
        report['checks'].append({'name': '36MB图片等比缩小、处理期间有反馈且注册成功', 'inputBytes': large.stat().st_size,
                                 'uploadBytes': requests[-1]['bytes'], 'size': list(normalized.size), 'losslessPixelsMatch': True})
        (OUT / 'normalized-large.png').write_bytes(decode(data_url))
        page.close()

        page = open_app(wizard=True)
        preview = page.get_by_alt_text('注册头像预览')
        for path, expected in [(small, (256, 128)), (transparent, (1024, 512)), (oriented, (652, 1024))]:
            previous = preview.get_attribute('src') if preview.count() else ''
            page.locator('.avatar-file-input').set_input_files(path)
            page.wait_for_function('(previous)=>document.querySelector(".register-avatar-preview")?.src!==previous && document.querySelector(".register-avatar-preview")?.complete', arg=previous)
            data = decode(preview.get_attribute('src'))
            image = Image.open(io.BytesIO(data))
            assert image.size == expected, (path.name, image.size)
            if path == small:
                assert data == small.read_bytes()
            if path == transparent:
                assert image.convert('RGBA').getpixel((500, 250))[3] == 110
            report['checks'].append({'name': path.name, 'size': list(image.size), 'bytes': len(data)})
        page.locator('.avatar-file-input').set_input_files(corrupt)
        expect(page.get_by_role('alert')).to_contain_text('无法读取这张图片')
        expect(page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True)).to_be_enabled()
        report['checks'].append({'name': '损坏图片在注册表单显示原因且解除处理中状态'})
        page.evaluate('window.__avatarTest.fail=true')
        page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True).click()
        expect(page.get_by_role('alert')).to_contain_text('用户名已存在')
        page.evaluate('window.__avatarTest.fail=false')
        page.locator('.launcher-auth-actions').get_by_role('button', name='注册', exact=True).click()
        expect(page.locator('.user-pill')).to_be_visible()
        report['checks'].append({'name': '首次引导注册、失败原因显示及再次提交成功'})
        page.close()

        page = open_app(signed_in=True)
        page.locator('.user-pill').click()
        page.get_by_role('button', name='账户安全', exact=True).click()
        page.evaluate('window.__avatarTest.hold=true')
        page.locator('.profile-file-button input').set_input_files(large)
        expect(page.get_by_role('button', name='保存头像', exact=True)).to_be_disabled()
        expect(page.locator('.profile-file-button')).to_contain_text('正在处理头像')
        page.evaluate('window.__avatarTest.hold=false;window.__avatarTest.release()')
        expect(page.get_by_role('button', name='保存头像', exact=True)).to_be_enabled(timeout=10000)
        image = page.get_by_alt_text('头像预览', exact=True)
        assert Image.open(io.BytesIO(decode(image.get_attribute('src')))).size == (768, 1024)
        page.get_by_role('button', name='保存头像', exact=True).click()
        expect(page.get_by_text('头像已更新。', exact=True)).to_be_visible()
        assert requests[-1]['path'] == '/api/user/avatar/update' and requests[-1]['bytes'] < 6 * 1024 * 1024
        page.screenshot(path=str(OUT / 'profile-avatar-updated.png'))
        report['checks'].append({'name': '修改头像接受36MB图片并提交缩放后结果', 'uploadBytes': requests[-1]['bytes']})
        page.close()
        assert not report['errors'], report['errors']
        report['passed'] = True
        browser.close()
finally:
    server.shutdown()
    (OUT / 'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=False))
