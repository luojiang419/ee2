from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import os,json,sys,threading,time
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
sys.path.insert(0,str(ROOT/'scripts'));from unified_test_bridge import make_bridge
sys.path.insert(0,str(ROOT/'model-tools'));from display_server import DisplayBank,create_server
bank=Path(os.environ['APPDATA'])/'com.ee2x.yuanhanglauncher.modelcandidate.modelpreview/model-bank/v2/798c1c9be8d0410eedb6036a027f10827bb35373efe8b32bfe6297089d85ceec'
models=create_server(DisplayBank(bank),'armory-before');threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/armory-before'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')));threading.Thread(target=server.serve_forever,daemon=True).start()
report={'checks':[],'rounds':[],'scope':'完整5508条本机真实目录，生产前端，IPC为隔离替身，展示服务已准备','errors':[]}
try:
 with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
    page=browser.new_page(viewport={'width':1600,'height':1000});page.on('pageerror',lambda e:report['errors'].append(str(e)))
    page.add_init_script(make_bridge(ROOT,endpoint))
    page.goto(f'http://127.0.0.1:{server.server_port}/?preview=type055')
    page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
    def check(name,value):
        report['checks'].append({'name':name,'passed':bool(value)});assert value,name
    for index in range(3):
        started=time.perf_counter();page.get_by_role('button',name='帝国武备库',exact=True).click()
        page.wait_for_function('document.querySelectorAll(".armory-unit-card").length>0',timeout=15000)
        catalog_ms=(time.perf_counter()-started)*1000
        try:page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=10000)
        except Exception:
            print(page.locator('.armory-dialog').inner_text()[-2300:],flush=True);print(page.evaluate('window.__unifiedTest.calls'),flush=True);page.screenshot(path=str(ROOT/'output/武备库性能验收/failure.png'));raise
        stage_ms=(time.perf_counter()-started)*1000
        check(f'第{index+1}次完整目录快速显示',catalog_ms<2500)
        check(f'第{index+1}次单位完成绘制',stage_ms<10000)
        check(f'第{index+1}次显示真实图标',page.locator('.armory-unit-icon img').first.evaluate('(img)=>img.complete&&img.naturalWidth>0'))
        report['rounds'].append({'catalogMs':catalog_ms,'stageMs':stage_ms,'cards':page.locator('.armory-unit-card').count()})
        if index==0:
            page.screenshot(path=str(ROOT/'output/武备库性能验收/完整武备库.png'))
        page.get_by_role('button',name='关闭帝国武备库',exact=True).click()
    calls=page.evaluate('window.__unifiedTest.calls');report['calls']=calls
    check('缓存命中不启动展示服务或准备任务',not any(c in ['start_model_resource_service','prepare_model_resource'] for c in calls))
    check('首次打开不请求背景收藏目录',page.evaluate('performance.getEntriesByType("resource").filter(r=>r.name.includes("/game-library/catalog.json")).length')==0)
    check('目录只通过一次原生读取',calls.count('read_cached_armory_catalog')==1)
    page.reload();page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
    started=time.perf_counter();page.get_by_role('button',name='帝国武备库',exact=True).click()
    page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=30000)
    report['reloadStageMs']=(time.perf_counter()-started)*1000
    check('重启页面仍使用已准备缓存',report['reloadStageMs']<10000)
    check('重启页面不启动展示服务',page.evaluate('window.__unifiedTest.calls.filter(c=>c==="start_model_resource_service").length')==0)
    for mode in ['cold','failure','game']:
        extra=browser.new_page(viewport={'width':1280,'height':800});extra.on('pageerror',lambda e:report['errors'].append(str(e)))
        override="""const originalInvoke=window.__TAURI_INTERNALS__.invoke;window.__qaMode=MODE;window.__qaMiss=true;window.__qaRecovered=false;window.__TAURI_INTERNALS__.invoke=async(c,a)=>{if(c==='read_cached_armory_catalog'&&((window.__qaMode==='cold'&&window.__qaMiss)||(window.__qaMode==='failure'&&!window.__qaRecovered))){window.__qaMiss=false;throw Error('缓存未命中');}if(c==='prepare_model_resource'&&a.path==='/armory/catalog.json'){window.__unifiedTest.calls.push(c);if(window.__qaMode==='failure'&&!window.__qaRecovered)throw Error('资源库暂不可读取');await new Promise(r=>setTimeout(r,400));return {};}return originalInvoke(c,a);};""".replace('MODE',json.dumps(mode))
        extra.add_init_script(make_bridge(ROOT,endpoint)+override);extra.goto(f'http://127.0.0.1:{server.server_port}/?preview=type055')
        try:extra.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=20000)
        except Exception:
            report['diagnostic']={'case':mode,'text':extra.locator('body').inner_text()[-1200:],'phases':extra.evaluate('window.__unifiedTest?.phases'),'calls':extra.evaluate('window.__unifiedTest?.calls')};raise
        if mode=='game':extra.evaluate('window.__unifiedTest.suspend(true)')
        extra.get_by_role('button',name='帝国武备库',exact=True).click()
        if mode=='failure':
            extra.get_by_role('button',name='重新读取档案',exact=True).wait_for(timeout=10000)
            check('准备失败显示原因与重试入口','资源库暂不可读取' in extra.locator('.background-library-error').inner_text())
            extra.evaluate('window.__qaRecovered=true');extra.get_by_role('button',name='重新读取档案',exact=True).click()
        if mode=='game':
            extra.wait_for_timeout(250);check('游戏运行时不开新目录读取',extra.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_armory_catalog").length')==0)
            extra.evaluate('window.__unifiedTest.suspend(false)')
        try:extra.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=15000)
        except Exception:
            report['diagnostic']={'case':mode,'text':extra.locator('body').inner_text()[-1800:],'phases':extra.evaluate('window.__unifiedTest?.armoryPhases'),'calls':extra.evaluate('window.__unifiedTest?.calls'),'canvas':extra.locator('.armory-canvas-wrap').inner_html()};raise
        check(mode+'路径最终档案与单位可用',True);extra.close()
    check('无脚本异常',not report['errors'])
    report['passed']=True;print(json.dumps({k:v for k,v in report.items() if k!='calls'},ensure_ascii=False),flush=True)
    browser.close()
finally:
 (ROOT/'output/武备库性能验收/after.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 server.shutdown();models.shutdown()
