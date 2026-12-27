"""真实本机LiveKit/SFU音频验收；使用Chrome合成麦克风，不冒充声学或公网验证。
先启动服务端voice/qa-server.cjs、Vite 1421及LiveKit dev 7880。
"""
from pathlib import Path
import json, time, urllib.request, wave, math, struct
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'output/语音实传验收'
OUT.mkdir(parents=True, exist_ok=True)
checks, metrics, errors = [], {}, []
# 连续合成音避免Chrome默认间歇测试蜂鸣把“下一次蜂鸣等待”混进延迟测量。
fixture=OUT/'continuous-microphone.wav'
with wave.open(str(fixture),'wb') as wav:
    wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(48000)
    wav.writeframes(b''.join(struct.pack('<h',int(6000*(math.sin(2*math.pi*330*i/48000)+0.4*math.sin(2*math.pi*660*i/48000))*(0.5+0.4*math.sin(2*math.pi*3*i/48000)))) for i in range(48000*2)))
def check(name, passed):
    checks.append({'name': name, 'passed': bool(passed)})
    if not passed: raise AssertionError(name)
def scenario(name):
    data = json.dumps({'scenario': name}).encode()
    urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:17883/qa/scenario', data=data,
        headers={'Content-Type':'application/json'}), timeout=10).read()
def connected(page): page.wait_for_function('voice.state.connected', timeout=30000)
def stats(page): return page.evaluate('voiceStats()')
def energy(report): return sum(row.get('totalAudioEnergy', 0) for row in report['in'])
def sent(report): return sum(row.get('bytesSent', 0) for row in report['out'])

scenario('lobby')
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True,args=[
        '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required','--mute-audio',f'--use-file-for-fake-audio-capture={fixture}'])
    contexts=[browser.new_context(permissions=['microphone']) for _ in range(3)]
    pages=[context.new_page() for context in contexts]
    try:
        for i,page in enumerate(pages):
            page.on('pageerror',lambda error:errors.append(str(error)))
            page.goto(f'http://127.0.0.1:1421/scripts/voice-qa.html?user={i+1}'+('&connectDelay=7500' if i==0 else ''))
            page.click('#start');connected(page)
            if i==0: check('首次慢连接期间持续续期且成功连接',page.evaluate('voiceAuthorizationCalls>=4'))
        a,b,c=pages
        b.wait_for_function('voice.room.remoteParticipants.size===2')
        check('三端真实加入同一大厅混合频道',len(set(page.evaluate('voice.room.name') for page in pages))==1)
        check('默认T按键且麦克风关闭',a.evaluate('voice.state.mode==="ptt" && !voice.mic.mediaStreamTrack.enabled'))
        b.wait_for_function('[...voice.room.remoteParticipants.values()].every(p=>[...p.audioTrackPublications.values()].every(pub=>pub.track))')
        time.sleep(0.5)
        initial=stats(b);start=time.monotonic();a.evaluate('voice.input(true)')
        while time.monotonic()-start < 2:
            active=stats(b)
            if energy(active)>energy(initial)+0.001: break
            time.sleep(0.02)
        metrics['pttToRemoteEnergyMs']=round((time.monotonic()-start)*1000,1)
        check('按住T远端实际收到非零音频能量',energy(active)>energy(initial)+0.001)
        a.evaluate('voice.input(false)');check('松开T同步关闭采集轨发送',a.evaluate('!voice.mic.mediaStreamTrack.enabled && !voice.state.transmitting'))
        time.sleep(1);silent0=stats(b);time.sleep(2);silent1=stats(b)
        check('松键后远端不再收到有效语音',energy(silent1)-energy(silent0)<0.001)
        a.evaluate('voice.mic.restartTrack()')
        check('系统默认设备重建后仍保留静音',a.evaluate('voice.mic.isMuted && !voice.mic.mediaStreamTrack.enabled'))
        a.click('#open');a.wait_for_function('voice.state.transmitting');s0=stats(a);time.sleep(3);s1=stats(a)
        metrics['activeRtpPayloadKbps']=(sent(s1)-sent(s0))*8/3000
        check('实时通话正常且上行Opus负载在预算内',0<metrics['activeRtpPayloadKbps']<80)
        check('实际使用Opus',any('opus' in row.get('mimeType','').lower() for row in s1['codecs']))
        metrics['captureSettings']=s1['capture']
        check('浏览器启用AEC降噪及自动增益',all(s1['capture'].get(k) is True for k in ['echoCancellation','noiseSuppression','autoGainControl']))
        a.click('#ptt');time.sleep(1);s0=stats(a);time.sleep(3);s1=stats(a)
        metrics['silentRtpPayloadKbps']=(sent(s1)-sent(s0))*8/3000
        check('DTX静默流量显著低于发言流量',metrics['silentRtpPayloadKbps']<metrics['activeRtpPayloadKbps']*0.5)
        a.click('#listen');a.wait_for_function('!voice.mic');check('仅收听释放麦克风',a.evaluate('!voice.state.transmitting'))
        a.click('#open');a.wait_for_function('voice.state.transmitting')
        a.evaluate('voice.setDeafened(true)');check('全部静音同时停止本地发送',a.evaluate('!voice.mic.mediaStreamTrack.enabled'))
        a.evaluate('voice.setDeafened(false)');a.wait_for_function('voice.state.transmitting')
        scenario('waiting')
        for page in pages: page.wait_for_function('!voice.state.connected',timeout=10000)
        check('进入游戏但队伍未确认时全端断开大厅',all(page.evaluate('!voice.room && !voice.mic') for page in pages))
        scenario('team')
        for page in pages: connected(page)
        check('同队进入同一频道',a.evaluate('voice.room.name')==b.evaluate('voice.room.name'))
        check('异队进入独立频道',a.evaluate('voice.room.name')!=c.evaluate('voice.room.name'))
        b.wait_for_function('voice.room.remoteParticipants.size===1')
        check('敌队看不到本队参与者和轨道',c.evaluate('voice.room.remoteParticipants.size===0'))
        r0=stats(b);time.sleep(2);r1=stats(b)
        check('切队后本队实传恢复',energy(r1)>energy(r0)+0.001)
        a.route('http://127.0.0.1:17883/api/voice/session',lambda route:route.abort())
        a.wait_for_function('!voice.state.connected',timeout=10000)
        check('授权心跳断网时立即关闭音轨',a.evaluate('!voice.room && !voice.mic'))
        a.unroute('http://127.0.0.1:17883/api/voice/session');connected(a)
        check('网络恢复后重新授权且仍处于本队',a.evaluate('voice.room.name')==b.evaluate('voice.room.name'))
        # 本地状态先到：不等下一轮服务器HTTP就切断旧频道。
        a.evaluate('voice.native=true; voice.input(false,"lobby")')
        check('本地检测退局立即切断队伍音频',a.evaluate('!voice.room && !voice.mic'))
        a.evaluate('voice.native=false')
        scenario('lobby')
        for page in pages: connected(page)
        check('退局重新回到大厅混合频道',all(page.evaluate('voice.room.name==="ee2x-lobby"') for page in pages))
        for page in pages: page.click('#stop')
        metrics['finalPages']=[page.evaluate('({state:voice.state,room:!!voice.room,mic:!!voice.mic,audio:[...document.querySelectorAll("[data-ee2x-voice]")].map(e=>({id:e.srcObject?.id,paused:e.paused})),mapped:[...voice.audio.keys()]})') for page in pages]
        check('关闭后释放全部音轨和远端播放器',all(page.evaluate('!voice.room && !voice.mic && document.querySelectorAll("[data-ee2x-voice]").length===0') for page in pages))
        fresh=browser.new_context();listener=fresh.new_page();listener.goto('http://127.0.0.1:1421/scripts/voice-qa.html?user=1')
        listener.click('#listen');listener.click('#start');connected(listener)
        check('首次仅收听入房成功且不申请麦克风',listener.evaluate('voice.state.connected && !voice.mic'))
        listener.evaluate('voice.stop()');fresh.close()
        transition=browser.new_context();pending=transition.new_page();pending.goto('http://127.0.0.1:1421/scripts/voice-qa.html?user=1&connectDelay=5000')
        pending.evaluate('voice.native=true;voice.input(false,"lobby")');pending.click('#start');pending.wait_for_function('voice.joiningRoom && voice.room')
        pending.evaluate('voice.input(false,"playing")')
        check('正在入大厅时进入游戏立即切断旧连接',pending.evaluate('!voice.room && !voice.joiningRoom && !voice.mic && document.querySelectorAll("[data-ee2x-voice]").length===0'))
        pending.evaluate('voice.stop()');transition.close()
        check('无页面异常',not errors)
    finally:
        (OUT/'实传验收.json').write_text(json.dumps({'checks':checks,'metrics':metrics,'pageErrors':errors,
            'scope':'本机Chrome合成麦克风+真实LiveKit SFU；不包含物理回声与公网延迟'},ensure_ascii=False,indent=2),encoding='utf-8')
        browser.close()
print(json.dumps({'passed':len(checks),'metrics':metrics},ensure_ascii=False))
