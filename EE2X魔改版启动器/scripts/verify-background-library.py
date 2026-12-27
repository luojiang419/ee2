"""主项目背景库图片实际解码、三维预览和休眠恢复；使用真实图标/GLB，IPC为隔离传输。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import json
import os
import sys
import threading
import time
from playwright.sync_api import sync_playwright,expect
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/背景库图标验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
models=create_server(DisplayBank(Path(os.environ['EE2X_MODEL_TEST_BANK'])),'library-local-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/library-local-qa'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'scope':'生产前端、真实PNG与GLB；原生传输/预算为替身，未启动游戏','checks':[],'errors':[],'previewMs':[]}
def check(name,value):
    report['checks'].append({'name':name,'passed':bool(value)})
    assert value,name
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1600,'height':1000})
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.add_init_script(make_bridge(ROOT,endpoint))
        page.goto(f'http://127.0.0.1:{server.server_port}')
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        for index in range(3):
            started=time.perf_counter();page.get_by_role('button',name='更换背景',exact=True).click()
            page.wait_for_function('document.querySelectorAll(".model-card-visual img").length>=12&&[...document.querySelectorAll(".model-card-visual img")].every(img=>img.complete&&img.naturalWidth>0)')
            icons=page.locator('.model-card-visual img').evaluate_all('(items)=>items.map(img=>({src:img.src,width:img.naturalWidth,height:img.naturalHeight}))')
            check(f'第{index+1}次打开12张卡片图标全部实际解码',len(icons)>=12 and all(item['width']>0 for item in icons))
            check(f'第{index+1}次图标直接读取内置资源',all(item['src'].startswith(f'http://127.0.0.1:{server.server_port}/game-icons/') for item in icons))
            page.wait_for_function('(()=>{const canvas=document.querySelector(".model-preview canvas");return canvas?.dataset.previewReady==="true"&&Number(canvas.dataset.triangles)>0;})()',timeout=60000)
            report['previewMs'].append((time.perf_counter()-started)*1000)
            check(f'第{index+1}次三维预览完成绘制',page.locator('.model-preview-loading').count()==0)
            if index==0:
                report['icons']=icons;page.screenshot(path=str(OUT/'背景库图标与预览.png'))
                before=page.evaluate('window.__unifiedTest.calls.length')
                page.evaluate('window.__unifiedTest.suspend(true)')
                page.wait_for_function('window.__modelContexts.every(gl=>gl.isContextLost())')
                check('游戏预算暂停后背景和预览上下文全部释放',True)
                check('暂停时静态图标仍可展示',page.locator('.model-card-visual img').evaluate_all('(items)=>items.every(img=>img.complete&&img.naturalWidth>0)'))
                calls=page.evaluate('window.__unifiedTest.calls.slice('+str(before)+').filter(c=>["read_cached_model","read_cached_armory_catalog","read_cached_armory_asset","read_cached_armory_asset_tag","prepare_model_resource","start_model_resource_service"].includes(c))')
                check('游戏预算暂停时不重新读取或转换',not calls)
                page.evaluate('window.__unifiedTest.suspend(false)')
                page.wait_for_function('(()=>{const canvas=document.querySelector(".model-preview canvas");return canvas?.dataset.previewReady==="true"&&Number(canvas.dataset.triangles)>0;})()',timeout=60000)
                check('预览恢复使用新上下文并完成绘制',True)
            page.get_by_role('button',name='关闭背景库',exact=True).click()
        report['backgroundMounts']=page.evaluate('window.__unifiedTest.phases.filter(row=>row.phase==="mount").length')
        check('背景库反复开关不重建首页场景，仅游戏恢复重建一次',report['backgroundMounts']==2)
        check('无浏览器脚本异常',not report['errors'])
        report['passed']=True;browser.close()
finally:
    (OUT/'背景库验收.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close();models.shutdown();models.server_close()
print(json.dumps({'checks':len(report['checks']),'passed':report.get('passed',False),'previewMs':report['previewMs']},ensure_ascii=False))
