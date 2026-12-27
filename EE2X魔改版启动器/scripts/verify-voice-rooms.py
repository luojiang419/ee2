"""真实本机SFU房间隔离与完整App验收。仅使用合成账号、合成音频和隔离IPC。
先启动LiveKit dev 7880、服务端voice/qa-rooms-server.cjs 17884和Vite 1421。
不连接生产账号、不录音；真实异机声学和公网弱网不在此测试范围。
"""
from pathlib import Path
import json, time, urllib.request, re, sys, threading, shutil, subprocess, hashlib
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/语音房间验收';OUT.mkdir(parents=True,exist_ok=True)
checks=[];errors=[]
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
bank=OUT/'model-bank';(bank/'public/game-assets').mkdir(parents=True,exist_ok=True)
source=ROOT.parents[2]/'Empire Earth II/.ee2x-cache/models-v1/public/game-assets/game99a.glb'
if not source.is_file():raise SystemExit('缺少本地真实99A模型，停止完整主界面验收')
shutil.copyfile(source,bank/'public/game-assets/game99a.glb')
models=create_server(DisplayBank(bank),'voice-rooms-model-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/voice-rooms-model-qa'

def check(name,value):
 checks.append({'name':name,'passed':bool(value)})
 if not value:raise AssertionError(name)
def scenario(value):
 urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:17884/qa/scenario',data=json.dumps({'scenario':value}).encode(),headers={'Content-Type':'application/json'})).read()
def connected(page):page.wait_for_function('voice.state.connected',timeout=30000)
def energy(page):return page.evaluate('audioEnergy()')

prelude=r'''
const roomInvoke=window.__TAURI_INTERNALS__.invoke;
window.__roomUi={calls:[],armed:false};
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 if(command==='voice_set_enabled'){window.__roomUi.armed=args.enabled;return;}
 if(command==='voice_rooms'||command==='voice_session'){
  const body=command==='voice_rooms'?args.payload:{action:args.leave?'leave':'authorize',roomId:args.roomId,membershipId:args.membershipId};
  window.__roomUi.calls.push(body.action);
  if(window.__roomUi.failNext===body.action){window.__roomUi.failNext=null;throw Error('隔离测试：邀请暂时失败，请重试');}
  const r=await fetch('http://127.0.0.1:17884/api/voice/session',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer room-test-1'},body:JSON.stringify({protocol:'rooms-v2',...body})});
  const b=await r.json();if(!r.ok)throw Error(b.message);return b;
 }
 if(command==='bootstrap_state'){const b=await roomInvoke(command,args);b.defaultBackgroundPath='/src-tauri/resources/default-background.png';return b;}
 return roomInvoke(command,args);
};
setInterval(()=>{const t=window.__unifiedTest;if(window.__roomUi.armed)for(const listener of Object.values(t.listeners))if(listener.event==='voice-input')listener.callback({payload:{pressed:false,inGame:false,phase:'unknown'}});},200);
'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--mute-audio',f'--use-file-for-fake-audio-capture={OUT / "synthetic-tone.wav"}'])
 contexts=[browser.new_context(permissions=['microphone']) for _ in range(3)]
 pages=[c.new_page() for c in contexts]
 try:
  for i,page in enumerate(pages):
   page.on('pageerror',lambda error:errors.append(str(error)))
   page.goto(f'http://127.0.0.1:1421/scripts/voice-rooms-qa.html?user={i+1}')
   page.wait_for_function('window.ready')
  a,b,c=pages
  arm_race=a.evaluate("""async()=>{const {VoiceClient}=await import('/src/voice/VoiceClient.ts');let release;const calls=[];
   const arm=new Promise(r=>release=r),v=new VoiceClient({arm:async enabled=>{calls.push(enabled);if(enabled)await arm;},authorize:async()=>({})},()=>{});
   const start=v.start({roomId:'test',membershipId:'test'});await Promise.resolve();await Promise.resolve();await v.stop();release();await start;
   return !v.state.enabled&&calls.at(-1)===false;}""")
  check('迟到原生开启回调不会覆盖退出状态',arm_race)
  check('初始不自动连房或采集麦克风',all(page.evaluate('!voice.state.enabled&&!voice.room&&!voice.mic') for page in pages))
  first=a.evaluate('create("同名独立房间","public")');connected(a)
  b.evaluate('(id)=>join(id)',first['roomId']);connected(b)
  second=c.evaluate('create("同名独立房间","invite")');connected(c)
  check('同名房间具有独立UUID与媒体房间',first['roomId']!=second['roomId'] and a.evaluate('voice.room.name')!=c.evaluate('voice.room.name'))
  a.wait_for_function('voice.audio.size===1');b.wait_for_function('voice.audio.size===1')
  check('不同房间没有远端轨道或播放器',c.evaluate('voice.room.remoteParticipants.size===0&&voice.audio.size===0'))
  check('PTT初始硬闸门关闭且不播放自身麦克风',a.evaluate('!voice.mic.mediaStreamTrack.enabled&&voice.mic.attachedElements.length===0'))
  before=energy(b);a.evaluate('voice.input(true)');deadline=time.monotonic()+5
  while time.monotonic()<deadline and energy(b)<=before+0.001:time.sleep(.05)
  check('房间内实际收到非零合成语音能量',energy(b)>before+0.001)
  check('另一个房间没有音频泄漏',energy(c)==0 and c.evaluate('voice.audio.size===0'))
  a.evaluate('voice.input(false)');check('松键同步关闭发送',a.evaluate('!voice.mic.mediaStreamTrack.enabled&&!voice.state.transmitting'))
  check('实际采集启用AEC降噪与AGC',a.evaluate('const s=voice.mic.mediaStreamTrack.getSettings();s.echoCancellation&&s.noiseSuppression&&s.autoGainControl'))
  safety=a.evaluate('''()=>{const {track}= [...voice.audio.values()][0];const r=voice.room,p=[...r.remoteParticipants.values()][0],n=voice.audio.size;
   voice.attach(r,voice.mic,r.localParticipant);voice.attach({...r},track,p);voice.attach(r,track,{...p,identity:r.localParticipant.identity});
   return voice.audio.size===n&&voice.mic.attachedElements.length===0;}''')
  check('拒绝自身音轨、伪造身份和迟到旧房间回调',safety)
  scenario('unknown');a.evaluate('voice.input(false,"unknown")');time.sleep(2.5)
  check('队伍与场景变为未知仍保持用户选择的房间',a.evaluate('voice.state.connected') and a.evaluate('voice.room.name')=='ee2x-room-'+first['roomId'])
  a.evaluate('''async()=>{window.originalAuthorize=voice.transport.authorize;voice.transport.authorize=async()=>{throw Error('模拟授权断网');};await voice.refresh();}''')
  check('授权断网立即释放麦克风和全部远端播放器',a.evaluate('!voice.state.connected&&!voice.mic&&voice.audio.size===0'))
  a.evaluate('''async()=>{voice.transport.authorize=window.originalAuthorize;await voice.refresh();}''');connected(a)
  check('恢复网络仍只连接原来选择的房间',a.evaluate('voice.room.name')=='ee2x-room-'+first['roomId'])
  a.evaluate('''async()=>{voice.transport.authorize=async(leave,m)=>{const grant=await originalAuthorize(leave,m);return {...grant,room:'ee2x-lobby'};};await voice.refresh();}''')
  check('错误或旧版公共频道授权被客户端拒绝',a.evaluate('!voice.room&&!voice.mic&&voice.audio.size===0'))
  a.evaluate('''async()=>{voice.transport.authorize=window.originalAuthorize;await voice.refresh();}''');connected(a)
  scenario('playing');time.sleep(2.5)
  check('游戏状态误判不切房不进入公共频道',all(page.evaluate('voice.state.connected') for page in pages) and a.evaluate('voice.room.name')=='ee2x-room-'+first['roomId'])
  c.evaluate('roomRequest({action:"invite",...membership,userId:2})')
  b.evaluate('(id)=>join(id)',second['roomId']);connected(b)
  a.wait_for_function('voice.room.remoteParticipants.size===0&&voice.audio.size===0')
  c.wait_for_function('voice.room.remoteParticipants.size===1')
  check('切房已移除旧房间的所有播放器',a.evaluate('voice.audio.size===0&&document.querySelectorAll("[data-ee2x-voice]").length===0'))
  c.evaluate('voice.setMode("open")');b.wait_for_function('voice.audio.size===1')
  before=energy(b);time.sleep(1)
  check('切房后只收到新房间语音',energy(b)>before and energy(a)==0)
  b.evaluate('voice.setDeafened(true)');check('全部静音同步关收发',b.evaluate('!voice.state.transmitting&&[...voice.audio.values()].every(v=>v.element.muted)'))
  c.evaluate('roomRequest({action:"kick",...membership,userId:2})');b.wait_for_function('!voice.state.connected',timeout=10000)
  check('移出成员停止收发且不自动回大厅',b.evaluate('!voice.room&&!voice.mic&&voice.audio.size===0'))
  await_error=a.evaluate('(m)=>roomRequest({action:"authorize",...m}).then(()=>false,()=>true)',{'roomId':second['roomId'],'membershipId':first['membershipId']})
  check('跨房间伪造凭据无法续签',await_error)
  c.evaluate('clearInterval(voice.timer)')
  c.wait_for_function('voice.refreshGeneration===-1')
  c.evaluate('''()=>{window.originalAuthorize=voice.transport.authorize;
   voice.transport.authorize=async(leave,m)=>{const grant=await originalAuthorize(leave,m);if(leave)return grant;return new Promise(resolve=>window.releaseOldGrant=()=>resolve(grant));};
   window.pendingRefresh=voice.refresh();}''')
  c.wait_for_function('Boolean(window.releaseOldGrant)')
  c.evaluate('voice.stop()');c.evaluate('releaseOldGrant();pendingRefresh')
  check('退出后迟到授权不会重新连接或打开麦克风',c.evaluate('!voice.state.enabled&&!voice.room&&!voice.mic&&voice.audio.size===0'))
  for page in pages:page.evaluate('voice.stop()')
  scenario('team')
  # 完整主界面，真实99A模型背景；原生IPC与在线身份是隔离替身，音频仍经真实SFU。
  context=browser.new_context(permissions=['microphone'],viewport={'width':1280,'height':800})
  ui=context.new_page();ui.on('pageerror',lambda error:errors.append(str(error)))
  ui.add_init_script(make_bridge(ROOT,endpoint)+prelude)
  ui.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'),lambda route:route.fulfill(status=200,content_type='application/json',body='{}'))
  ui.goto('http://127.0.0.1:1421');ui.get_by_role('button',name='语音交流',exact=True).wait_for(timeout=20000)
  ui.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
  check('完整主界面保留真实3D模型背景',ui.locator('.tank-background-host canvas').count()>0)
  check('完整主界面保留更换背景和帝国武备库',ui.get_by_role('button',name='更换背景',exact=True).is_visible() and ui.get_by_role('button',name='帝国武备库',exact=True).is_visible())
  check('左侧仍保留三个原有标签',ui.locator('.board-tabs .board-tab').count()==3)
  check('夹具启动器版本直接读取当前源码',ui.evaluate('__unifiedTest.calls.includes("bootstrap_state")') and ui.locator('.version-pill').inner_text().strip()=='版本 8.61.1')
  ui.screenshot(path=str(OUT/'主界面-真实3D模型-隔离账号.png'))
  ui.evaluate('window.originalBackgroundCanvas=document.querySelector(".tank-background-host canvas")')
  ui.get_by_role('button',name='语音交流',exact=True).click();ui.locator('.voice-lobby').wait_for()
  check('语音交流按钮直接进入房间大厅',ui.locator('#voice-room-lobby').is_visible() and ui.locator('.voice-controls').count()==0)
  check('移除顶部介绍和说明条以扩大房间空间',ui.locator('.voice-lobby-heading,.voice-boundary').count()==0)
  check('大厅沿用首页同一个真实模型画布',ui.evaluate('originalBackgroundCanvas===document.querySelector(".tank-background-host canvas")'))
  check('大厅隐藏首页控件但不隐藏背景',ui.locator('.app-stage').evaluate('(e)=>getComputedStyle(e).visibility==="hidden"') and ui.locator('.tank-background-host').is_visible())
  check('大厅和模态遮罩没有纯色背景',ui.locator('.voice-lobby').evaluate('(e)=>getComputedStyle(e).backgroundColor==="rgba(0, 0, 0, 0)"&&getComputedStyle(e,"::backdrop").backgroundColor==="rgba(0, 0, 0, 0)"'))
  ui.wait_for_timeout(600)
  check('完整App浏览语音大厅不会自动开麦',ui.evaluate('!__roomUi.armed&&!__roomUi.calls.includes("authorize")&&document.querySelectorAll("audio[data-ee2x-voice]").length===0'))
  before_create=ui.locator('.voice-lobby-columns').bounding_box()
  ui.get_by_role('button',name='创建房间',exact=True).click()
  popup=ui.get_by_role('dialog',name='创建语音房间',exact=True);popup.wait_for()
  check('创建房间打开居中弹窗且不挤压列表',ui.locator('.voice-lobby-columns').bounding_box()==before_create and popup.evaluate('(e)=>{const r=e.getBoundingClientRect();return Math.abs(r.x+r.width/2-innerWidth/2)<2&&Math.abs(r.y+r.height/2-innerHeight/2)<2;}'))
  check('创建弹窗的整屏遮罩模糊并压暗背景',popup.evaluate('(e)=>{const s=getComputedStyle(e,"::backdrop");return s.backdropFilter.includes("blur(2px)")&&s.backdropFilter.includes("brightness(0.65)")&&parseFloat(s.backgroundColor.split(",").at(-1))>=.4;}'))
  check('弹窗表单文字自身保持清晰',popup.evaluate('(e)=>getComputedStyle(e).filter==="none"'))
  check('弹窗自动聚焦房间名称',ui.get_by_label('房间名称',exact=True).evaluate('(e)=>e===document.activeElement'))
  ui.keyboard.press('Shift+Tab');check('弹窗键盘焦点保留在弹窗内',ui.evaluate('Boolean(document.activeElement.closest(".voice-create-dialog"))'))
  ui.keyboard.press('Escape');check('Esc仅关闭创建弹窗并保留大厅',ui.locator('.voice-create-dialog').count()==0 and ui.locator('#voice-room-lobby').is_visible())
  ui.get_by_role('button',name='创建房间',exact=True).click()
  ui.get_by_role('button',name='取消',exact=True).click()
  check('取消创建不会加入房间或开麦',ui.locator('.voice-create-dialog').count()==0 and ui.evaluate('!__roomUi.armed'))
  ui.get_by_role('button',name='创建房间',exact=True).click()
  for width,height in [(960,540),(1280,800)]:
   ui.set_viewport_size({'width':width,'height':height});ui.wait_for_timeout(250)
   rect=ui.locator('.voice-create-dialog').bounding_box()
   check(f'{width}x{height}创建弹窗完整可见',rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width and rect['y']+rect['height']<=height)
   ui.screenshot(path=str(OUT/f'创建房间弹窗-{width}x{height}.png'))
  check('加入方式使用主题单选组而非系统下拉',ui.locator('.voice-create-dialog select').count()==0 and ui.get_by_role('radio').count()==3)
  check('加入方式文字统一继承主题色',ui.locator('.voice-visibility').evaluate('(e)=>{const expected=getComputedStyle(e.closest("dialog")).color;return [...e.querySelectorAll("input:not(:checked)+span")].every(s=>getComputedStyle(s).color===expected);}'))
  ui.get_by_role('radio',name='密码进入',exact=True).check()
  check('密码进入显示保密输入且空密码不能提交',ui.get_by_label('房间密码',exact=True).get_attribute('type')=='password' and ui.get_by_role('button',name='创建并加入',exact=True).is_disabled())
  ui.screenshot(path=str(OUT/'创建密码房间-1280x800.png'))
  ui.set_viewport_size({'width':960,'height':540});ui.wait_for_timeout(250)
  check('960x540密码创建弹窗完整可见',ui.locator('.voice-create-dialog').evaluate('(e)=>{const r=e.getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}'))
  ui.screenshot(path=str(OUT/'创建密码房间-960x540.png'))
  ui.set_viewport_size({'width':1280,'height':800})
  ui.get_by_role('radio',name='仅限邀请',exact=True).check()
  ui.get_by_label('房间名称',exact=True).fill('远航小队 · 独立通讯')
  ui.evaluate('__roomUi.failNext="create"')
  ui.get_by_role('button',name='创建并加入',exact=True).click()
  ui.locator('.voice-create-dialog [role=alert]').wait_for()
  check('创建失败保留弹窗与输入并允许重试',ui.get_by_label('房间名称',exact=True).input_value()=='远航小队 · 独立通讯' and ui.locator('.voice-create-dialog').is_visible())
  ui.get_by_role('button',name='创建并加入',exact=True).click();ui.locator('.voice-connection.connected').wait_for(timeout=30000)
  check('完整App创建房间并真实接入SFU',ui.locator('.voice-room-card.current').count()==1)
  check('创建成功自动关闭弹窗',ui.locator('.voice-create-dialog').count()==0)
  ui.get_by_role('button',name='返回启动器',exact=True).click()
  check('返回启动器保持当前房间不退出',ui.locator('.voice-lobby').count()==0 and ui.evaluate('__roomUi.armed'))
  ui.get_by_role('button',name='语音交流',exact=True).click();ui.locator('.voice-connection.connected').wait_for()
  ui.evaluate('__roomUi.failNext="invite"')
  ui.get_by_role('button',name='邀请房间测试玩家4',exact=True).click()
  ui.get_by_text('隔离测试：邀请暂时失败，请重试',exact=True).wait_for()
  ui.wait_for_timeout(3300)
  check('操作错误在大厅轮询后仍清晰显示',ui.get_by_text('隔离测试：邀请暂时失败，请重试',exact=True).is_visible())
  ui.get_by_role('button',name='邀请队伍成员',exact=True).click()
  ui.locator('.voice-lobby-footer').get_by_text('已发送 1 份邀请，等待玩家接受',exact=True).wait_for()
  check('邀请反馈显示在底部文本栏且顶部无占位',ui.locator('.voice-lobby-footer').get_by_text('已发送 1 份邀请，等待玩家接受',exact=True).is_visible() and ui.locator('.voice-lobby-body>.voice-feedback').count()==0)
  bdata=b.evaluate('roomRequest({action:"list"})')
  check('队伍邀请仅送达已确认队友',len(bdata['invitations'])==1 and len(c.evaluate('roomRequest({action:"list"})')['invitations'])==0)
  ui.get_by_role('button',name='邀请房间测试玩家3',exact=True).click()
  check('可单独邀请其他在线玩家',len(c.evaluate('roomRequest({action:"list"})')['invitations'])==1)
  b.evaluate('(id)=>join(id)',bdata['invitations'][0]['roomId']);connected(b)
  ui.locator('.voice-members .voice-person').filter(has_text='房间测试玩家2').wait_for(timeout=10000)
  check('接受邀请后成员列表自动更新',ui.locator('.voice-members .voice-person').count()==2)
  for width,height in [(960,540),(1280,800),(1920,1080)]:
   ui.set_viewport_size({'width':width,'height':height});ui.wait_for_timeout(400)
   rect=ui.locator('.voice-lobby').bounding_box()
   check(f'{width}x{height}语音页面在可视区域内',rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1)
   check(f'{width}x{height}房间名称真实字号至少15px',ui.locator('.voice-room-card h4').evaluate('(e)=>parseFloat(getComputedStyle(e).fontSize)>=15&&e.getBoundingClientRect().height>=15'))
   check(f'{width}x{height}房间列无横向溢出',ui.locator('.voice-lobby-columns').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1'))
   ui.screenshot(path=str(OUT/f'语音大厅-{width}x{height}.png'))
  ui.set_viewport_size({'width':1280,'height':800})
  check('房间面板为透明磨砂玻璃',ui.locator('.voice-current-room').evaluate('(e)=>{const s=getComputedStyle(e);return s.backgroundColor.startsWith("rgba(")&&parseFloat(s.backgroundColor.split(",").at(-1))<=.3&&s.backdropFilter.includes("blur(2px)");}'))
  check('通话、成员和邀请分成三个玻璃模块',ui.locator('.voice-room-module').count()==3)
  themes=ui.evaluate('''async()=>{const {getGameUiTheme}=await import('/src/armory/GameUiTheme.ts');const results=[];
   for(const era of [1,7,14]){const t=getGameUiTheme(era);for(const [k,v]of Object.entries(t.style))document.documentElement.style.setProperty(k,v);
    const e=document.querySelector('.voice-lobby'),button=e.querySelector('.voice-primary');
    const probe=document.createElement('span');probe.style.color=t.style['--ui-accent'];document.body.append(probe);
    results.push({era,theme:t.id,text:getComputedStyle(e).color,accent:getComputedStyle(button).color,expectedAccent:getComputedStyle(probe).color});probe.remove();}
   return results;}''')
  for theme in themes:check(f'时代{theme["era"]}房间按钮继承主题色',theme['accent']==theme['expectedAccent'])
  (OUT/'主题验证.json').write_text(json.dumps(themes,ensure_ascii=False,indent=2),encoding='utf-8')
  ui.screenshot(path=str(OUT/'语音大厅-时代主题.png'))
  ui.get_by_role('button',name='移出房间测试玩家2',exact=True).click();b.wait_for_function('!voice.state.connected',timeout=10000)
  check('完整App房主移出成员真实生效',b.evaluate('!voice.room&&voice.audio.size===0'))
  # 密码在真实SFU加入前验证；错误不能断开当前房间。
  previous_room=a.evaluate('roomRequest({action:"list"})')['current']['roomId']
  c.evaluate('()=>{voice.transport.authorize=window.originalAuthorize;}')
  protected=c.evaluate('create("加密小队","password","room-test-2026")');connected(c)
  card=ui.locator('.voice-room-card').filter(has_text='加密小队');card.wait_for(timeout=10000)
  check('密码房间在大厅标识为密码进入',card.get_by_text('密码进入 · 1/16 人',exact=True).is_visible())
  card.get_by_role('button',name='密码加入',exact=True).click()
  join_dialog=ui.get_by_role('dialog',name='输入房间密码',exact=True);join_dialog.wait_for()
  ui.screenshot(path=str(OUT/'输入房间密码-1280x800.png'))
  ui.get_by_label('房间密码',exact=True).fill('incorrect')
  ui.get_by_role('button',name='加入房间',exact=True).click();join_dialog.get_by_role('alert').wait_for()
  check('错误密码保留旧房间和媒体连接',a.evaluate('roomRequest({action:"list"})')['current']['roomId']==previous_room and ui.evaluate('__roomUi.armed') and ui.locator('.voice-connection.connected').count()==1)
  ui.get_by_label('房间密码',exact=True).fill('room-test-2026');ui.get_by_role('button',name='加入房间',exact=True).click()
  join_dialog.wait_for(state='detached');ui.locator('.voice-connection.connected').wait_for(timeout=30000)
  c.wait_for_function('voice.room.remoteParticipants.size===1')
  check('正确密码加入真实SFU且只进入目标房间',a.evaluate('roomRequest({action:"list"})')['current']['roomId']==protected['roomId'] and ui.locator('.voice-room-card.current').filter(has_text='加密小队').count()==1)
  check('密码没有进入持久化偏好',ui.evaluate('!JSON.stringify(localStorage).includes("room-test-2026")'))
  ui.get_by_role('button',name='离开',exact=True).click();ui.locator('.voice-current-room').get_by_text('尚未加入房间',exact=True).wait_for()
  check('完整App离开立即移除本机播放器',ui.evaluate('!__roomUi.armed&&document.querySelectorAll("[data-ee2x-voice]").length===0'))
  check('页面无脚本错误',not errors)
  context.close()
 except Exception:
  try:ui.screenshot(path=str(OUT/'失败现场.png'));(OUT/'失败现场.txt').write_text(ui.locator('body').inner_text(),encoding='utf-8')
  except Exception:pass
  raise
 finally:
  for page in pages:
   try:page.evaluate('voice.stop()')
   except Exception:pass
  (OUT/'验收.json').write_text(json.dumps({'checks':checks,'errors':errors,'scope':'本机真实LiveKit1.13.11与合成音频；完整App的账号/IPC为替身，真实99A模型；非公网/双机声学验收'},ensure_ascii=False,indent=2),encoding='utf-8')
  browser.close()
  models.shutdown()
print(json.dumps({'passed':len(checks),'errors':errors},ensure_ascii=False))
