"""完整App交互验收；账号/状态为隔离桥，语音实际经原生TLS代理连接公网SFU。"""
from pathlib import Path
import os, sys, json, secrets, threading, shutil, time, ast
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
WORKSPACE=Path(os.environ['EE2X_WORKSPACE_ROOT'])
OUT=ROOT/'output/语音交互验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
sys.path.insert(0,str(WORKSPACE/'服务端源码'))
from deploy_mirror_admin import connect,run,write_remote
bank=OUT/'model-bank';(bank/'public/game-assets').mkdir(parents=True,exist_ok=True)
shutil.copyfile(WORKSPACE/'Empire Earth II/.ee2x-cache/models-v1/public/game-assets/game99a.glb',bank/'public/game-assets/game99a.glb')
models=create_server(DisplayBank(bank),'voice-controls-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/voice-controls-qa'
url=Path(os.environ['EE2X_VOICE_SIGNAL_PROBE']).read_text().strip()
room='voice-public-qa-'+secrets.token_hex(8)
remote='/opt/ee2x/voice/deployment/'+room+'.cjs'
# 复用既有公网验收的短期QA凭据生成器，不读取正式账号资料。
tree=ast.parse((ROOT/'scripts/verify-voice-public.py').read_text('utf-8'))
script=next(ast.literal_eval(n.value) for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=='script' for t in n.targets))
ssh=connect(WORKSPACE/'DOC/服务器.md');checks=[];errors=[]
def check(name,value):
 checks.append({'name':name,'passed':bool(value)})
 if not value:raise AssertionError(name)
def audio_settings(page):
 page.get_by_role('button',name='游戏设置',exact=True).click()
 page.get_by_role('button',name='声音设置',exact=True).click()
 page.get_by_role('checkbox',name='开启语音交流').wait_for()
try:
 write_remote(ssh,remote,script,0o600)
 token=json.loads(run(ssh,f'node {remote} {room}',15))[0]
 grant={'room':room,'label':'大厅混合语音','kind':'lobby','url':url,'token':token}
 prelude='''
 const voiceBaseInvoke=window.__TAURI_INTERNALS__.invoke;
 window.__voiceQA={enabled:false,arms:[],authorizations:0};
 window.__voicePCs=[];
 const OriginalPC=window.RTCPeerConnection;
 window.RTCPeerConnection=class extends OriginalPC { constructor(...args){super(...args);window.__voicePCs.push(this);} };
 window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
  const q=window.__voiceQA;
  if(command==='voice_set_enabled'){q.enabled=args.enabled;q.arms.push(args.enabled);return;}
  if(command==='voice_session'){q.authorizations++;return args.leave?{left:true}:GRANT;}
  const value=await voiceBaseInvoke(command,args);
  if(command==='bootstrap_state'&&location.search.includes('voiceGuest'))return {...value,user:null};
  return value;
 };
 setInterval(()=>{if(window.__voiceQA.enabled)for(const listener of Object.values(window.__unifiedTest.listeners))if(listener.event==='voice-input')listener.callback({event:'voice-input',id:0,payload:{pressed:false,inGame:false,phase:'lobby'}});},200);
 '''.replace('GRANT',json.dumps(grant))
 with sync_playwright() as p:
  browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--mute-audio'])
  context=browser.new_context(viewport={'width':1280,'height':800},permissions=['microphone'])
  context.add_init_script(make_bridge(ROOT,endpoint)+prelude)
  context.route('http://115.231.35.105/**',lambda route:route.fulfill(status=200,content_type='application/json',body='{}'))
  page=context.new_page();page.on('pageerror',lambda error:errors.append(str(error).split('access_token=')[0]))
  try:
   page.goto('http://127.0.0.1:1423')
   entry=page.locator('.voice-entry');entry.wait_for(timeout=30000)
   page.wait_for_function('document.querySelector(".voice-entry")?.title==="按住 T 说话"',timeout=30000)
   check('默认登录后自动连接且不展开弹层',entry.get_attribute('aria-expanded')=='false' and page.locator('.voice-controls').count()==0)
   check('两处左侧图标实际显示',entry.locator('svg').is_visible() and page.get_by_role('button',name='游戏设置',exact=True).locator('svg').is_visible())
   page.keyboard.down('t');page.wait_for_function('document.querySelector(".voice-entry").textContent.includes("正在发言")')
   check('弹层关闭仍可按T发言',True);page.keyboard.up('t')
   entry.click();page.locator('.voice-channel').filter(has_text='大厅混合语音').wait_for()
   before=page.evaluate('window.__voiceQA.arms.length')
   entry.click();check('首页按钮仅收起面板不停止语音',page.locator('.voice-controls').count()==0 and page.evaluate('window.__voiceQA.arms.length')==before)
   entry.click();page.get_by_role('button',name='实时',exact=True).click()
   page.wait_for_timeout(2100);check('选择模式两秒后面板仍显示',page.locator('.voice-controls').is_visible())
   page.locator('.voice-controls').wait_for(state='hidden',timeout=1600)
   check('三秒自动收起且实时通话继续',entry.get_attribute('title')=='实时通话' and page.evaluate('window.__voiceQA.enabled'))
   sent='''async()=>{let n=0;for(const pc of window.__voicePCs){if(pc.connectionState!=='closed')for(const row of (await pc.getStats()).values())if(row.type==='outbound-rtp')n+=row.bytesSent||0;}return n;}'''
   first=page.evaluate(sent);page.wait_for_timeout(2500);last=page.evaluate(sent)
   check('收起后真实公网音频RTP持续增长',last>first)
   entry.click()
   page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
   for width,height in [(1280,800),(960,540),(1920,1080)]:
    page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(250)
    rect=page.locator('.voice-controls').bounding_box()
    check(f'{width}x{height}弹层完整可见',rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1)
    page.screenshot(path=str(OUT/f'语音入口-{width}x{height}.png'))
   page.set_viewport_size({'width':1280,'height':800})
   page.get_by_role('button',name='收听',exact=True).click();page.wait_for_function('document.querySelector(".voice-entry").title==="仅收听"')
   audio_settings(page)
   modes=page.get_by_role('group',name='交流模式',exact=True)
   check('声音设置同步首页收听模式',modes.get_by_role('button',name='收听',exact=True).get_attribute('aria-pressed')=='true')
   check('音乐上传与列表保留',page.get_by_role('button',name='添加音乐',exact=True).count()==1 and page.get_by_role('region',name='音乐列表',exact=True).count()==1)
   page.screenshot(path=str(OUT/'声音设置-1280x800.png'))
   page.get_by_role('checkbox',name='开启语音交流').uncheck()
   page.wait_for_function('!window.__voiceQA.enabled && window.__voicePCs.every(p=>p.connectionState!=="connected")')
   check('声音开关立即断开语音',True)
   page.reload();entry=page.locator('.voice-entry');entry.wait_for();page.wait_for_timeout(2300)
   check('重启记住关闭且不请求授权',page.evaluate('window.__voiceQA.authorizations===0') and 'voice-active' not in (entry.get_attribute('class') or ''))
   entry.click();page.get_by_role('button',name='实时',exact=True).click();page.wait_for_timeout(3300)
   check('关闭状态选择模式不会偷偷开麦',not page.evaluate('window.__voiceQA.enabled'))
   audio_settings(page);page.get_by_role('checkbox',name='开启语音交流').check()
   page.wait_for_function('window.__voicePCs.some(p=>p.connectionState==="connected")')
   check('声音设置可重新开启已选模式',page.get_by_role('group',name='交流模式',exact=True).get_by_role('button',name='实时',exact=True).get_attribute('aria-pressed')=='true')
   page.get_by_role('group',name='交流模式',exact=True).get_by_role('button',name='收听',exact=True).click()
   page.reload();entry=page.locator('.voice-entry');entry.wait_for()
   page.wait_for_function('document.querySelector(".voice-entry").title==="仅收听"',timeout=30000)
   check('重启自动加入并记住收听模式及隐藏面板',entry.get_attribute('aria-expanded')=='false')
   guest=browser.new_context();guest.add_init_script(make_bridge(ROOT,endpoint)+prelude)
   try:
    pg=guest.new_page();pg.goto('http://127.0.0.1:1423/?voiceGuest=1');pg.locator('.voice-entry').wait_for();pg.wait_for_timeout(2300)
    check('未登录不自动连接或请求授权',pg.evaluate('!window.__voiceQA.enabled && window.__voiceQA.authorizations===0'))
   finally:guest.close()
   check('完整页面无运行异常',not errors)
  finally:browser.close()
finally:
 try:run(ssh,f'node {remote} {room} delete',15)
 finally:
  run(ssh,f'rm -- {remote}',10);ssh.close();models.shutdown()
  (OUT/'交互验收.json').write_text(json.dumps({'checks':checks,'errors':errors,'scope':'完整App/真实99A背景，账号状态为隔离桥，公网SFU真实RTP'},ensure_ascii=False,indent=2),encoding='utf-8')
  print(json.dumps({'passed':sum(c['passed'] for c in checks),'checks':checks,'errors':errors},ensure_ascii=False))
