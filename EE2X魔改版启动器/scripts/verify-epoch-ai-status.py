"""完整App的纪元四列、人机战斗和在线状态隔离浏览器验收。
需先以 npm run dev -- --port 1428 --strictPort 启动Vite；不访问真实账号或语音服务。
使用合成会话与统一IPC夹具，不代表真实游戏采集或原生运行验收。
"""
from pathlib import Path
import json, re, sys, argparse
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/纪元范围界面验收/ai-status';OUT.mkdir(parents=True,exist_ok=True)
parser=argparse.ArgumentParser();parser.add_argument('--url',default='http://127.0.0.1:1428');args=parser.parse_args()
checks=[]
def check(name,value,detail=None):
 checks.append({'name':name,'passed':bool(value),'detail':detail})
 if not value:raise AssertionError(name)
def player(slot,name,computer=False,observer=False):
 return {'slot':slot,'name':name,'teamId':str(slot-1),'isComputer':computer,'isObserver':observer,'identityStatus':'computer' if computer else 'pending'}
def session(key,players,stale=False):
 return {'sessionKey':key,'roundId':None,'gameSeconds':32,'observedAt':'2026-11-08T06:00:00Z','receivedAt':'2026-11-08T06:00:00Z','players':players,'details':{'gameType':'征服','mapType':'平原','mapWidth':400,'mapHeight':400,'epochStart':14,'epochEnd':14},'stale':stale}
sessions=[session('qa-ai',[player(1,'人机验收玩家'),player(2,'人机验收电脑',True)]),session('qa-pvp',[player(1,'对战验收玩家甲'),player(2,'对战验收玩家乙'),player(3,'观战电脑',True,True)]),session('qa-computers',[player(1,'电脑验收甲',True),player(2,'电脑验收乙',True),player(3,'观战玩家',False,True)]),session('qa-stale',[player(1,'过期验收玩家'),player(2,'过期验收电脑',True)],True)]
status_names=[('Z游戏','游戏中'),('D待确认','状态待确认'),('A人机','人机局'),('C在线','在线'),('B房间','房间内'),('A大厅','大厅')]
online=[{'username':name,'launcherStatus':status,'avatar':'','combatPower':123,'rankTier':'1','wins':2,'losses':1,'lastLogin':'','lastSeen':'','totalRuntimeSeconds':100} for name,status in status_names]
prelude=r'''
window.__epochAiFixture={sessions:SESSIONS,online:ONLINE,network:[]};
const fixtureInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 const f=window.__epochAiFixture;
 if(command==='fetch_online_players')return structuredClone(f.online);
 if(command==='fetch_lobby_rooms')return {rooms:[],connected:true,localFresh:true,liveSessions:structuredClone(f.sessions)};
 if(command==='fetch_battle_reports')return {matches:[],tierChanges:[],reports:[],liveSessions:structuredClone(f.sessions)};
 const value=await fixtureInvoke(command,args);
 if(command==='bootstrap_state')value.defaultBackgroundPath='/src-tauri/resources/default-background.png';
 return value;
};
'''.replace('SESSIONS',json.dumps(sessions,ensure_ascii=False)).replace('ONLINE',json.dumps(online,ensure_ascii=False))
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(channel='chrome',headless=True)
  for width,height in [(960,540),(1280,800)]:
   context=browser.new_context(viewport={'width':width,'height':height},device_scale_factor=1)
   page=context.new_page();errors=[]
   page.on('pageerror',lambda error:errors.append(str(error)))
   page.add_init_script(make_bridge(ROOT,'')+prelude)
   page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'),lambda route:route.fulfill(status=200,content_type='application/json',body='{}'))
   page.goto(args.url);page.locator('.board-table .board-row:not(.board-head)').first.wait_for(timeout=30000)
   page.wait_for_timeout(250)
   board=page.locator('.board-table .board-row:not(.board-head)')
   names=board.locator('.board-user-name').all_text_contents()
   check(f'{width}首页在线状态排序',names==['A大厅','B房间','C在线','A人机','Z游戏','D待确认'],names)
   ai=board.filter(has_text='A人机').locator('span').last
   check(f'{width}首页人机局状态',ai.inner_text()=='人机局' and 'launcher-status-ai' in (ai.get_attribute('class') or ''))
   color=ai.evaluate('e=>getComputedStyle(e).color')
   check(f'{width}首页人机局实际蓝色',color=='rgb(125, 211, 252)',color)
   page.screenshot(path=str(OUT/f'在线列表-{width}x{height}.png'))
   page.get_by_role('button',name='全部',exact=True).click();page.locator('.players-row').first.wait_for()
   full=page.locator('.players-row')
   check(f'{width}全部玩家状态排序',full.locator('.players-user').all_text_contents()==names,full.locator('.players-user').all_text_contents())
   ai=full.filter(has_text='A人机').locator('span').last
   check(f'{width}全部玩家人机局状态和颜色',ai.inner_text()=='人机局' and ai.evaluate('e=>getComputedStyle(e).color')=='rgb(125, 211, 252)')
   check(f'{width}全部玩家列表无横向溢出',page.locator('.players-table').evaluate('e=>e.scrollWidth<=e.clientWidth'))
   page.screenshot(path=str(OUT/f'全部玩家-{width}x{height}.png'))
   page.get_by_role('button',name='返回首页',exact=True).click();page.get_by_role('button',name='游戏大厅',exact=True).click()
   page.locator('.battle-card-live').first.wait_for();cards=page.locator('.battle-card-live')
   check(f'{width}完整大厅显示四场合成会话',cards.count()==4,cards.count())
   for who,expected in [('人机验收玩家','人机局进行中'),('对战验收玩家甲','正在进行中'),('电脑验收甲','正在进行中'),('过期验收玩家','状态待确认')]:
    card=cards.filter(has_text=who)
    check(f'{width}{who}战斗状态',card.locator('.battle-card-live-meta').inner_text().startswith(expected),card.locator('.battle-card-live-meta').inner_text())
    labels=card.locator('.lobby-room-settings > div > span').all_text_contents()
    check(f'{width}{who}纪元四列顺序',labels==['游戏模式','地图类型','纪元范围','地图尺寸'],labels)
    check(f'{width}{who}纪元范围值',card.locator('.lobby-room-settings > div').nth(2).locator('strong').inner_text()=='14 至 14')
    layout=card.locator('.lobby-room-settings').evaluate('e=>({client:e.clientWidth,scroll:e.scrollWidth,ys:[...e.children].map(c=>c.getBoundingClientRect().y)})')
    check(f'{width}{who}四列同排无横向溢出',layout['client']>=layout['scroll'] and len(set(layout['ys']))==1,layout)
   check(f'{width}电脑观战不计为参战电脑',cards.filter(has_text='对战验收玩家甲').locator('.lobby-room-counts').inner_text()=='2 位玩家 · 0 个电脑 · 1 位观战')
   check(f'{width}人类观战不计为参战玩家',cards.filter(has_text='电脑验收甲').locator('.lobby-room-counts').inner_text()=='0 位玩家 · 2 个电脑 · 1 位观战')
   check(f'{width}完整App无页面横向溢出',page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
   page.screenshot(path=str(OUT/f'人机战斗卡-{width}x{height}.png'))
   page.get_by_role('button',name='全部房间',exact=True).click();page.locator('.lobby-fullscreen[open]').wait_for();page.wait_for_timeout(350)
   check(f'{width}全屏看板纪元仍为四列',page.locator('.lobby-fullscreen .lobby-room-settings').count()==4)
   fullLayout=page.locator('.lobby-fullscreen-grid').evaluate('e=>({scroll:e.scrollWidth,client:e.clientWidth,rect:e.getBoundingClientRect().toJSON()})')
   page.screenshot(path=str(OUT/f'人机全屏看板-{width}x{height}.png'))
   check(f'{width}全屏看板无横向溢出',fullLayout['scroll']<=fullLayout['client'],fullLayout)
   page.screenshot(path=str(OUT/f'人机全屏看板-{width}x{height}.png'))
   check(f'{width}无JavaScript运行错误',not errors,errors)
   context.close()
  browser.close()
finally:
 OUT.joinpath('result.json').write_text(json.dumps({'scope':'合成IPC完整App浏览器渲染，不代表真实游戏采集/原生状态','checks':checks},ensure_ascii=False,indent=2),encoding='utf-8')
print(f'PASS: {len(checks)}完整App浏览器检查')
