"""完整启动器UI+真实SFU；Tauri传输/本机状态为明确的隔离替身。"""
from pathlib import Path
import json, urllib.request, sys, threading, shutil
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/语音界面验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank, create_server
# 使用主项目当前99A真实转换物；仅复制必要展示文件到验收目录，不关闭背景。
bank=OUT/'model-bank';(bank/'public/game-assets').mkdir(parents=True,exist_ok=True)
source=Path('G:/EE2XYH/Empire Earth II/.ee2x-cache/models-v1/public/game-assets/game99a.glb')
if not source.is_file():raise SystemExit('缺少已转换的真实99A模型，不能以空背景代替验收')
shutil.copyfile(source,bank/'public/game-assets/game99a.glb')
models=create_server(DisplayBank(bank),'voice-layout-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/voice-layout-qa'
urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:17883/qa/scenario',data=b'{"scenario":"lobby"}',headers={'Content-Type':'application/json'})).read()
prelude='''
const baseVoiceInvoke=window.__TAURI_INTERNALS__.invoke;
window.__unifiedTest.voiceEnabled=false;window.__unifiedTest.voicePhase='lobby';
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 if(command==='voice_set_enabled'){window.__unifiedTest.voiceEnabled=args.enabled;return;}
 if(command==='voice_session'){
  const r=await fetch('http://127.0.0.1:17883/api/voice/session',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-player-1'},body:JSON.stringify(args)});
  const data=await r.json();if(!r.ok)throw Error(data.message);return data;
 }
 return baseVoiceInvoke(command,args);
};
setInterval(()=>{const t=window.__unifiedTest;if(t.voiceEnabled)for(const listener of Object.values(t.listeners))if(listener.event==='voice-input')listener.callback({event:'voice-input',id:0,payload:{pressed:false,inGame:false,phase:t.voicePhase}});},200);
'''
checks,errors=[],[]
def check(name,value):
    checks.append({'name':name,'passed':bool(value)})
    if not value:raise AssertionError(name)
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--mute-audio'])
    page=browser.new_page(viewport={'width':1280,'height':800},permissions=['microphone'])
    page.on('pageerror',lambda error:errors.append(str(error)))
    page.add_init_script(make_bridge(ROOT,endpoint)+prelude)
    page.route('http://115.231.35.105/**',lambda route:route.fulfill(status=200,content_type='application/json',body='{}'))
    try:
        page.goto('http://127.0.0.1:1421')
        button=page.get_by_role('button',name='语音交流',exact=True);button.wait_for(timeout=20000)
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        page.wait_for_timeout(6000)
        check('最新完整主界面真实99A背景已加载',page.locator('.tank-background-host canvas').count()>0)
        check('一键更新进入联机状态卡',page.locator('.summary-block').get_by_role('button',name='一键更新',exact=True).count()==1)
        check('语音默认开启且面板隐藏',button.get_attribute('aria-expanded')=='false' and 'voice-active' in button.get_attribute('class'))
        button.click();page.locator('.voice-channel').filter(has_text='大厅混合语音').wait_for(timeout=20000)
        check('点击只展开面板且语音继续运行',button.get_attribute('aria-expanded')=='true' and 'voice-active' in button.get_attribute('class'))
        page.keyboard.down('t');page.get_by_role('button',name='● 正在发言',exact=True).wait_for()
        check('主界面按住T实际打开发言',page.locator('.voice-status').inner_text()=='● 正在发言')
        page.keyboard.up('t');page.get_by_role('button',name='语音交流',exact=True).wait_for()
        page.keyboard.down('t');page.get_by_role('button',name='● 正在发言',exact=True).wait_for()
        page.keyboard.down('Control');page.keyboard.up('t');page.get_by_role('button',name='语音交流',exact=True).wait_for()
        check('组合键期间松开T也必定停止发言',page.locator('.voice-status').inner_text()!='● 正在发言')
        page.keyboard.up('Control')
        for width,height in [(1280,800),(960,540),(1920,1080)]:
            page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(300)
            rect=page.locator('.voice-controls').bounding_box();start=page.get_by_role('button',name='开始游戏',exact=True).bounding_box()
            check(f'{width}x{height}语音控件完整在屏幕内',rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1)
            check(f'{width}x{height}开始游戏仍可见',start and start['y']+start['height']<=height+1)
            page.screenshot(path=str(OUT/f'语音交流-{width}x{height}.png'))
        page.get_by_role('button',name='收听',exact=True).click()
        check('仅收听模式可选',page.get_by_role('button',name='收听',exact=True).get_attribute('aria-pressed')=='true')
        page.locator('.voice-controls').wait_for(state='hidden',timeout=4500)
        check('选择三秒后收起且语音继续开启','voice-active' in page.get_by_role('button',name='语音交流',exact=True).get_attribute('class'))
        check('页面无异常',not errors)
    finally:
        (OUT/'界面验收.json').write_text(json.dumps({'checks':checks,'errors':errors,'scope':'真实完整App；IPC和状态采集替身，音频通过真实LiveKit'},ensure_ascii=False,indent=2),encoding='utf-8')
        browser.close()
print(json.dumps({'passed':len(checks)},ensure_ascii=False))
