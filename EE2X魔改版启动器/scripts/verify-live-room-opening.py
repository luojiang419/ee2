"""生产App的直播卡片点击回归；原生打开命令为隔离替身，不打开玩家浏览器。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json,threading
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/直播房间入口验收';OUT.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'checks':[],'errors':[],'scope':'完整生产App，房间/原生IPC为隔离夹具；不代表系统浏览器或实局直播验收'}
def check(name,value):
    report['checks'].append({'name':name,'passed':bool(value)});assert value,name
prelude="""
config.liveSandboxAutoStart=COLLECT;
window.__liveFixture={opened:[],fail:false,sessions:['a','b',null].map((id,index)=>({
 sessionKey:'room-'+index,roundId:id?.repeat(64),gameSeconds:180,observedAt:new Date().toISOString(),receivedAt:new Date().toISOString(),
 players:[{slot:1,name:'房主'+index,teamId:'1',isComputer:false,isObserver:false},{slot:2,name:'来宾'+index,teamId:'2',isComputer:false,isObserver:false}],
 details:{gameType:'征服',mapType:'平原',mapWidth:200,mapHeight:200,epochStart:1,epochEnd:15}}))};
const roomInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 if(command==='fetch_lobby_rooms')return {rooms:[],connected:true,localFresh:false,liveSessions:window.__liveFixture.sessions};
 if(command==='fetch_battle_reports')return {matches:[],tierChanges:[],reports:[],liveSessions:window.__liveFixture.sessions};
 if(command==='open_live_lobby'){window.__liveFixture.opened.push(args);if(window.__liveFixture.fail)throw Error('浏览器启动失败（验收注入）');return true;}
 return roomInvoke(command,args);
};
"""
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True)
        for enabled in [True,False]:
            page=browser.new_page(viewport={'width':1280 if enabled else 960,'height':800 if enabled else 540})
            page.on('pageerror',lambda error:report['errors'].append(str(error)))
            page.add_init_script(make_bridge(ROOT,'')+prelude.replace('COLLECT',str(enabled).lower()))
            page.goto(f'http://127.0.0.1:{server.server_port}')
            page.get_by_role('button',name='游戏大厅',exact=True).click()
            card=page.locator('.lobby-room-list [role="link"]').first
            card.wait_for()
            check(f'采集{enabled}大厅移除直播提示',card.locator('.battle-watch-hint,.battle-live-watermark').count()==0)
            card.click()
            check(f'采集{enabled}点击只打开对应轮次一次',page.evaluate('window.__liveFixture.opened.length===1&&window.__liveFixture.opened[0].roundId==="a".repeat(64)'))
            card.focus();card.press('Enter');card.press('Space')
            check(f'采集{enabled}键盘各打开一次',page.evaluate('window.__liveFixture.opened.length===3'))
            card.dispatch_event('keydown',{'key':'Enter','repeat':True})
            check(f'采集{enabled}长按不重复打开',page.evaluate('window.__liveFixture.opened.length===3'))
            page.get_by_role('button',name='全部房间',exact=True).click()
            dialog=page.get_by_role('dialog',name='全部房间',exact=True)
            dialog.wait_for(state='visible')
            full=dialog.get_by_role('link').first
            full.wait_for(state='visible')
            check(f'采集{enabled}看板移除直播提示',full.locator('.battle-watch-hint,.battle-live-watermark').count()==0)
            page.screenshot(path=str(OUT/f'看板检查-采集{enabled}.png'))
            check(f'采集{enabled}看板卡片填满可点击区域',full.evaluate('(el)=>el.getBoundingClientRect().height>=el.closest(".lobby-board-slot").getBoundingClientRect().height-6'))
            full.click(position={'x':8,'y':max(1,full.bounding_box()['height']-4)})
            check(f'采集{enabled}看板底部点击不丢失不重复',page.evaluate('window.__liveFixture.opened.length===4&&window.__liveFixture.opened[3].roundId==="a".repeat(64)'))
            dialog.get_by_role('link').nth(1).click()
            check(f'采集{enabled}第二个房间不串轮次',page.evaluate('window.__liveFixture.opened.at(-1).roundId==="b".repeat(64)'))
            dialog.get_by_role('link').nth(2).click()
            check(f'采集{enabled}旧房间无轮次回到直播大厅',page.evaluate('window.__liveFixture.opened.at(-1).roundId===null'))
            page.screenshot(path=str(OUT/f'全部房间-采集{enabled}.png'))
            dialog.get_by_role('button',name='关闭看板').click()
            page.get_by_role('button',name='战报',exact=True).click()
            page.locator('.battle-report-list [role="link"]').first.click()
            check(f'采集{enabled}战报入口沿用正确轮次',page.evaluate('window.__liveFixture.opened.at(-1).roundId==="a".repeat(64)'))
            page.evaluate('window.__liveFixture.fail=true')
            page.locator('.battle-report-list [role="link"]').first.click()
            page.get_by_text('浏览器启动失败（验收注入）',exact=False).wait_for()
            check(f'采集{enabled}启动失败可见',True)
            page.close()
        check('无未处理脚本异常',not report['errors']);report['passed']=True;browser.close()
except Exception:
    if 'page' in globals() and not page.is_closed():
        try: page.screenshot(path=str(OUT/'失败现场.png'))
        except Exception: pass
    raise
finally:
    (OUT/'界面验证.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close()
print(json.dumps({'passed':report.get('passed',False),'checks':len(report['checks'])},ensure_ascii=False))
