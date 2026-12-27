"""真实WebView2/系统默认音频/SFU的本机双端测试；场景与账号为明确夹具，无录音。"""
from pathlib import Path
import json, time, urllib.request
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
QA=Path('G:/EE2XYH/.git/voice-native-qa')
NATIVE=max(QA.glob('runtime-*.json'),key=lambda p:p.stat().st_mtime)
OUT=ROOT/'output/语音原生验收/本机原生双端.json'
result={'scope':'真实Tauri/Win32命令/默认麦克风扬声器/真实SFU；场景与账号为夹具；不保存录音','checks':[],'metrics':{}}
def control(data):
    request=urllib.request.Request('http://127.0.0.1:17883/qa/native-control',data=json.dumps(data).encode(),headers={'Content-Type':'application/json'})
    return json.load(urllib.request.urlopen(request))
def read():
    try:return json.loads(NATIVE.read_text('utf-8'))
    except (OSError,ValueError):return {}
def check(name,value):
    result['checks'].append({'name':name,'passed':bool(value)})
    if not value:raise AssertionError(name)
def wait(condition,seconds=25):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        if condition():return
        time.sleep(.2)
    raise TimeoutError('条件未在期限内满足')
def capture():return read().get('stats',[{}])[-1].get('capture',{})

with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--mute-audio'])
    page=browser.new_page();page.goto('http://127.0.0.1:1421/scripts/voice-qa.html?user=2')
    page.click('#listen');page.click('#start');page.wait_for_function('voice.state.connected',timeout=25000)
    def energy():return page.evaluate('''async()=>{let total=0;for(const p of voice.room?.remoteParticipants.values()||[])for(const pub of p.audioTrackPublications.values()){const s=await pub.track?.getReceiverStats();total+=s?.totalAudioEnergy||0;}return total;}''')
    def sample(seconds=2):
        first=energy();time.sleep(seconds);return (energy()-first)/seconds
    try:
        control({'start':True});wait(lambda:read().get('connectedEver'))
        check('真实Tauri经原生IPC授权接入SFU',read().get('connectedEver'))
        check('原生Win32输入心跳持续到达',read().get('nativeInputSeen'))
        control({'mode':'open'});wait(lambda:any(s.get('transmitting') for s in read().get('states',[])))
        ambient=sample();result['metrics']['ambientEnergyPerSecond']=ambient
        check('真实默认麦克风上传有效RTP',read()['stats'][-1].get('bytesSent',0)>0)
        page.click('#open');page.wait_for_function('voice.state.transmitting');wait(lambda:bool(read().get('remoteAudio')))
        check('原生端播放远端音轨',all(not e['paused'] and e['readyState']>=2 for e in read()['remoteAudio']))
        aec=sample();control({'echoCancellation':False})
        try:wait(lambda:capture().get('echoCancellation') is False,seconds=3);without=sample()
        except TimeoutError:without=None;result['metrics']['aecControlLimitation']='该设备未切换到AEC关闭状态，不能量化声学衰减'
        control({'echoCancellation':True});wait(lambda:capture().get('echoCancellation') is True,seconds=3);restored=sample()
        result['metrics'].update({'aecEnergyPerSecond':aec,'withoutAecEnergyPerSecond':without,'restoredAecEnergyPerSecond':restored,
            'residualRatio':max(0,restored-ambient)/(without-ambient) if without is not None and without-ambient>1e-6 else None})
        check('实际AEC保持启用',capture().get('echoCancellation') is True)
        before=read()['stats'][-1]['bytesSent'];control({'hide':True});time.sleep(4);after=read()['stats'][-1]['bytesSent']
        check('隐藏原生窗口后语音继续传输',after>before);result['metrics']['backgroundBytes']=after-before
        control({'mode':'ptt'});wait(lambda:read().get('states',[])[-1].get('mode')=='ptt')
        check('回到按键模式立即静音',read()['states'][-1].get('transmitting') is False)
        result['nativeReport']=str(NATIVE)
    except Exception as error:
        result['error']=str(error);result['lastNativeStates']=read().get('states',[])[-3:]
        raise
    finally:
        control({'echoCancellation':True});page.evaluate('voice.stop()');browser.close()
        OUT.parent.mkdir(parents=True,exist_ok=True);OUT.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=False))
