"""完整生产App的单房主与间歇性详情缺失回归；原生IPC和玩家为隔离夹具。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json,threading
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/房间详情恢复验收';OUT.mkdir(parents=True,exist_ok=True)
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'checks':[],'errors':[],'scope':'生产App，隔离IPC及合成房间，不修改生产房间'}
def check(name,value):
    report['checks'].append({'name':name,'passed':bool(value)});assert value,name
prelude='''
window.__roomFixture={rooms:[{id:'6AF0749745557D3B',name:'单房主验收',details:false,members:[],updatedAt:Date.now()}]};
const roomInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args)=>command==='fetch_lobby_rooms'
 ?{rooms:structuredClone(window.__roomFixture.rooms),connected:true,localFresh:false,liveSessions:[]}
 :roomInvoke(command,args);
'''
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True)
        for width,height in [(960,540),(1280,800)]:
            page=browser.new_page(viewport={'width':width,'height':height})
            page.on('pageerror',lambda error:report['errors'].append(str(error)))
            page.add_init_script(make_bridge(ROOT,'')+prelude)
            page.goto(f'http://127.0.0.1:{server.server_port}')
            page.get_by_role('button',name='游戏大厅',exact=True).click()
            card=page.locator('.lobby-room-list article').first
            card.get_by_text('成员人数待同步',exact=True).wait_for()
            check(f'{width}未知人数不误报0人','0 位玩家' not in card.inner_text())
            check(f'{width}同步提示不重复',card.locator('.lobby-room-pending').count()==1)
            page.evaluate('''Object.assign(window.__roomFixture.rooms[0],{details:true,members:[{slot:1,name:'单房主',kind:'human'}],gameType:'征服',mapType:'平原',mapWidth:200,mapHeight:400,epochStart:14,epochEnd:15,updatedAt:Date.now()})''')
            card.get_by_text('1 位玩家 · 0 个电脑 · 0 位观战',exact=True).wait_for(timeout=10000)
            check(f'{width}单房主详情完整','14 至 15' in card.inner_text() and '200 × 400' in card.inner_text())
            page.evaluate('window.__roomFixture.rooms=[{id:"6AF0749745557D3B",name:"单房主验收",details:false,members:[],updatedAt:Date.now()}]')
            card.get_by_text('详情待更新',exact=True).wait_for(timeout=10000)
            check(f'{width}间歇摘要保留真实人数并标旧','上次同步：1 位玩家' in card.inner_text() and '平原' in card.inner_text())
            page.screenshot(path=str(OUT/f'详情短暂缺失-{width}.png'))
            page.evaluate('''window.__roomFixture.rooms=[{id:'6AF0749745557D3B',name:'单房主验收',details:true,members:[{slot:1,name:'单房主',kind:'human'},{slot:2,name:'来宾',kind:'human'}],gameType:'征服',mapType:'地中海',mapWidth:300,mapHeight:300,epochStart:13,epochEnd:15,updatedAt:Date.now()}]''')
            card.get_by_text('2 位玩家 · 0 个电脑 · 0 位观战',exact=True).wait_for(timeout=10000)
            check(f'{width}详情恢复后新成员地图纪元正常','详情待更新' not in card.inner_text() and '地中海' in card.inner_text() and '13 至 15' in card.inner_text())
            page.evaluate('window.__roomFixture.rooms=[]')
            card.wait_for(state='detached',timeout=10000)
            check(f'{width}明确关房立即消失',True)
            page.close()
        check('无脚本错误',not report['errors']);report['passed']=True;browser.close()
finally:
    (OUT/'界面验证.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close()
print(json.dumps({'passed':report.get('passed',False),'checks':len(report['checks'])},ensure_ascii=False))
