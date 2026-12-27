"""本机合成麦克风与真实SFU防回放回归；异常用例仅注入隔离客户端，不录音。"""
from pathlib import Path
import json
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'output/语音防回放验收/验收.json'
checks = []

def check(name, value):
    checks.append({'name': name, 'passed': bool(value)})
    if not value:
        raise AssertionError(name)

with sync_playwright() as p:
    browser = p.chromium.launch(channel='chrome', headless=True, args=[
        '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
        '--autoplay-policy=no-user-gesture-required', '--mute-audio'])
    pages = [browser.new_page(permissions=['microphone']) for _ in range(2)]
    try:
        a, b = pages
        a.goto('http://127.0.0.1:1421/scripts/voice-qa.html?user=1')
        a.click('#start'); a.wait_for_function('voice.state.connected')
        a.evaluate('voice.input(true)')
        check('独自在房间按T发送时没有任何自身播放器', a.evaluate('''
          voice.state.transmitting && voice.room.remoteParticipants.size === 0
          && voice.audio.size === 0 && document.querySelectorAll('audio,video').length === 0
          && voice.mic.attachedElements.length === 0'''))
        a.evaluate('voice.input(false)')
        b.goto('http://127.0.0.1:1421/scripts/voice-qa.html?user=2')
        b.click('#open'); b.click('#start'); b.wait_for_function('voice.state.transmitting')
        a.wait_for_function('voice.audio.size === 1')
        check('双端只播放其他参与者的轨道', a.evaluate('''
          [...voice.audio.values()].every(({track,element}) =>
            track.mediaStreamTrack.id !== voice.mic.mediaStreamTrack.id
            && [...voice.room.remoteParticipants.values()].some(p =>
              [...p.audioTrackPublications.values()].some(pub => pub.track === track))
            && element.srcObject.getAudioTracks().every(t => t.id !== voice.mic.mediaStreamTrack.id))'''))
        result = a.evaluate('''async () => {
          const {VoiceClient} = await import('/src/voice/VoiceClient.ts');
          const {track} = [...voice.audio.values()][0];
          const room = voice.room;
          const peer = [...room.remoteParticipants.values()][0];
          const key = track.sid || track.mediaStreamTrack.id;
          const count = voice.audio.size;
          voice.attach(room, voice.mic, room.localParticipant);
          voice.attach(room, track, {...peer, identity:room.localParticipant.identity});
          voice.attach({...room}, track, peer);
          const selfRejected = voice.audio.size === count && voice.mic.attachedElements.length === 0;
          voice.attach(room, track, peer);
          const deduplicated = voice.audio.size === 1 && track.attachedElements.length === 1;
          voice.setDeafened(true);
          let starts = 0;
          const originalStart = room.startAudio;
          room.startAudio = async () => { starts++; for (const e of track.attachedElements) e.muted = false; };
          await voice.resumeAudio();
          const mutePreserved = starts === 0 && [...voice.audio.values()].every(v => v.element.muted);
          voice.setDeafened(false);
          room.startAudio = async () => {throw Error('隔离播放失败');};
          await voice.resumeAudio(); await voice.refresh();
          const playbackErrorPersists = voice.state.connected && voice.state.error.includes('恢复声音');
          room.startAudio = async () => {};
          await voice.resumeAudio();
          const recovered = voice.state.error === '';
          room.startAudio = originalStart;

          // 旧轨道的失败晚于新连接，不能关闭新连接或占住新轨道的同步锁。
          const client = new VoiceClient({authorize:async()=>({}),arm:async()=>{}},()=>{});
          client.update({enabled:true,connected:true,mode:'open'});
          client.channel = {kind:'lobby'}; client.authorizedAt = Date.now();
          let rejectOld;
          const old = {isMuted:true,mediaStreamTrack:{enabled:false},unmute:()=>new Promise((_,r)=>rejectOld=r),stop:()=>{}};
          client.mic = old; client.gate(); client.disconnectMedia();
          const current = {isMuted:true,mediaStreamTrack:{enabled:false},unmute:async()=>{current.isMuted=false;},stop:()=>{}};
          client.mic = current; client.channel = {kind:'lobby'}; client.update({connected:true}); client.gate();
          rejectOld(Error('旧轨道失败')); await new Promise(r=>setTimeout(r,0));
          const staleMuteIgnored = client.mic === current && client.state.connected && current.mediaStreamTrack.enabled && !current.isMuted;
          client.disconnectMedia();

          // 旧start的原生arm拒绝，不能停止后续已开始的会话。
          let rejectArm, armCalls = 0;
          const startup = new VoiceClient({authorize:async()=>({}),arm:()=>++armCalls === 1 ? new Promise((_,r)=>rejectArm=r) : Promise.resolve()},()=>{});
          startup.refresh = async()=>{};
          const pendingStart = startup.start();
          while (!rejectArm) await new Promise(r=>setTimeout(r,0));
          await startup.stop(); await startup.start();
          rejectArm(Error('旧arm失败')); await pendingStart;
          const staleStartIgnored = startup.state.enabled;
          await startup.stop();

          voice.detach(key);
          const detached = voice.audio.size === 0 && track.attachedElements.length === 0
            && document.querySelectorAll('[data-ee2x-voice]').length === 0;
          return {selfRejected,deduplicated,mutePreserved,playbackErrorPersists,recovered,staleMuteIgnored,staleStartIgnored,detached};
        }''')
        for key, label in {
            'selfRejected': '拒绝本机轨道、自身身份和旧房间事件',
            'deduplicated': '重复订阅不产生重复播放或SDK残留元素',
            'mutePreserved': '全部静音时恢复声音不会触发外放',
            'playbackErrorPersists': '播放失败保持连接且提示不被授权心跳抹除',
            'recovered': '恢复播放成功清除错误提示',
            'staleMuteIgnored': '旧麦克风异步失败不关闭新连接或阻塞新开麦',
            'staleStartIgnored': '旧启动失败不停止后续新会话',
            'detached': '释放播放器同时移除SDK引用和DOM节点',
        }.items():
            check(label, result[key])
    finally:
        for page in pages:
            if not page.is_closed():
                page.evaluate('voice?.stop()')
        browser.close()
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(json.dumps({'checks': checks, 'scope': '合成设备、本机真实SFU与隔离异常注入；不代表物理声学回声消除'}, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'passed': len(checks), 'report': str(OUT)}, ensure_ascii=False))
