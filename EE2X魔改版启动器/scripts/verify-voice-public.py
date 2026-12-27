"""显式公网SFU验收：合成音、隔离房间，凭据仅内存，不录音。需独立原生代理与Vite1423。"""
from pathlib import Path
import os, sys, json, time, secrets, wave, math, struct
from playwright.sync_api import sync_playwright

ROOT=Path(os.environ['EE2X_WORKSPACE_ROOT'])
OUT=ROOT/'临时验收/20261107-语音公网部署'
sys.path.insert(0,str(ROOT/'服务端源码'))
from deploy_mirror_admin import connect,run,write_remote
url=Path(os.environ['EE2X_VOICE_SIGNAL_PROBE']).read_text().strip()
nonce=secrets.token_hex(8);room='voice-public-qa-'+nonce
remote='/opt/ee2x/voice/deployment/public-qa-'+nonce+'.cjs'
script="""const fs=require('fs'); const sdk=require('../node_modules/livekit-server-sdk');
const env=Object.fromEntries(fs.readFileSync('/etc/ee2x-voice.env','utf8').trim().split(/\\r?\\n/).map(s=>[s.slice(0,s.indexOf('=')),s.slice(s.indexOf('=')+1)]));
const room=process.argv[2];
(async()=>{if(process.argv[3]==='delete'){try{await new sdk.RoomServiceClient(env.EE2X_VOICE_INTERNAL_URL,env.EE2X_VOICE_API_KEY,env.EE2X_VOICE_API_SECRET).deleteRoom(room);}catch(e){if(e.status!==404)throw e;}return;}
let tokens=[];for(const identity of ['qa-a','qa-b']){const token=new sdk.AccessToken(env.EE2X_VOICE_API_KEY,env.EE2X_VOICE_API_SECRET,{identity,ttl:300});token.addGrant({roomJoin:true,room,canPublish:true,canPublishSources:[2],canSubscribe:true,canPublishData:false});tokens.push(await token.toJwt());}console.log(JSON.stringify(tokens));})();"""
fixture=OUT/'public-continuous-microphone.wav'
with wave.open(str(fixture),'wb') as wav:
 wav.setnchannels(1);wav.setsampwidth(2);wav.setframerate(48000)
 wav.writeframes(b''.join(struct.pack('<h',int(5000*math.sin(2*math.pi*330*i/48000))) for i in range(96000)))
ssh=connect(ROOT/'DOC/服务器.md');checks=[];metrics={}
def check(name,passed):
 checks.append({'name':name,'passed':bool(passed)})
 if not passed:raise AssertionError(name)
def stats(page):return page.evaluate('voiceStats()')
def energy(rows):return sum(r.get('totalAudioEnergy',0) for r in rows if r['type']=='inbound-rtp')
try:
 write_remote(ssh,remote,script,0o600)
 tokens=json.loads(run(ssh,f'node {remote} {room}',15))
 with sync_playwright() as p:
  browser=p.chromium.launch(channel='chrome',headless=True,args=['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required','--mute-audio',f'--use-file-for-fake-audio-capture={fixture}'])
  try:
   for relay in [False,True]:
    label='TURN-UDP' if relay else '默认ICE'
    ctxs=[browser.new_context(permissions=['microphone']) for _ in range(2)]
    pages=[c.new_page() for c in ctxs]
    try:
     for page in pages:page.goto('http://127.0.0.1:1423/scripts/voice-public-qa.html');page.wait_for_function('typeof connectVoice === "function"')
     a,b=pages
     b.evaluate('connectVoice',{'url':url,'token':tokens[1],'relay':relay,'publish':False})
     a.evaluate('connectVoice',{'url':url,'token':tokens[0],'relay':relay,'publish':True})
     check(label+'双端加入实际公网SFU',all(page.evaluate('room.state==="connected"') for page in pages))
     b.wait_for_function('[...room.remoteParticipants.values()].some(p=>[...p.audioTrackPublications.values()].some(pub=>pub.track))',timeout=20000)
     before=stats(b);time.sleep(3);after=stats(b)
     check(label+'远端非零音频能量持续增长',energy(after)>energy(before)+0.001)
     check(label+'协商Opus',any('opus' in r.get('mimeType','').lower() for r in after))
     initial=stats(a);time.sleep(3);final=stats(a)
     sent=lambda rows:sum(r.get('bytesSent',0) for r in rows if r['type']=='outbound-rtp')
     bitrate=(sent(final)-sent(initial))*8/3000
     metrics[label]={'activeRtpPayloadKbps':round(bitrate,3)}
     check(label+'含RED冗余音频负载低于80kbps',0<bitrate<80)
     candidates=[r for r in final+after if r['type'] in ['local-candidate','remote-candidate']]
     pairs=[r for r in final+after if r['type']=='candidate-pair' and r.get('state')=='succeeded' and r.get('nominated')]
     selected=[]
     for pair in pairs:
      selected.append({'rttMs':round(pair.get('currentRoundTripTime',0)*1000,2),'local':next(({k:r.get(k) for k in ['candidateType','protocol','relayProtocol']} for r in candidates if r['id']==pair.get('localCandidateId')),None),'remote':next(({k:r.get(k) for k in ['candidateType','protocol']} for r in candidates if r['id']==pair.get('remoteCandidateId')),None)})
     if relay:check('强制relay实际使用TURN候选',any(s['local'] and s['local']['candidateType']=='relay' for s in selected))
     a.evaluate('mic.mediaStreamTrack.enabled=false');time.sleep(1);silent0=stats(b);time.sleep(2);silent1=stats(b)
     check(label+'关闭轨道后远端停止有效语音',energy(silent1)-energy(silent0)<0.001)
     metrics[label]={'activeRtpPayloadKbps':round(bitrate,3),'selectedPairs':selected,'receivedEnergyDelta':energy(after)-energy(before)}
    finally:
     for c in ctxs:c.close()
   context=browser.new_context(permissions=['microphone'])
   try:
    page=context.new_page();page.goto('http://127.0.0.1:1423/scripts/voice-public-qa.html');page.wait_for_function('typeof verifyMicrophoneWait === "function"')
    result=page.evaluate('verifyMicrophoneWait',{'url':url,'token':tokens[0],'room':room,'kind':'lobby','label':'隔离麦克风等待验收'})
    check('麦克风等待时明确提示可收听',result['pendingStatus'])
    check('麦克风未响应时立即切换仅收听',result['connected'])
    check('取消后迟到采集轨自动释放',result['lateCaptureStopped'])
   finally:context.close()
  finally:browser.close()
finally:
 try:run(ssh,f'node {remote} {room} delete',15)
 finally:
  run(ssh,f'rm -- {remote}',10);ssh.close()
  result={'checks':checks,'metrics':metrics,'syntheticAudio':True,'recording':False}
  (OUT/'公网双端实传.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
  print(json.dumps(result,ensure_ascii=False))
