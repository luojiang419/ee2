"""真实生产前端/模型测量；界面路由为真，游戏预算及IPC为隔离传输。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import json
import os
import sys
import threading
import time
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/模型性能验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
bank=Path(os.environ['EE2X_MODEL_TEST_BANK'])
models=create_server(DisplayBank(bank),'navigation-local-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/navigation-local-qa'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
label=os.environ.get('EE2X_PERF_LABEL','navigation')
report={'scope':'真实前端/GLB；IPC和游戏预算为替身；不是游戏FPS','label':label,'cases':[],'errors':[]}
instrument='''const observe=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){const gl=observe.call(this,kind,...args);if(gl&&['webgl','webgl2'].includes(kind)&&!gl.__qaTracked){gl.__qaTracked=true;gl.__qaDraws=0;for(const method of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced'])if(gl[method]){const original=gl[method].bind(gl);gl[method]=(...values)=>{gl.__qaDraws++;return original(...values);};}}return gl;};'''
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1280,'height':800})
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.add_init_script(make_bridge(ROOT,endpoint)+instrument)
        started=time.perf_counter();page.goto(f'http://127.0.0.1:{server.server_port}')
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        report['initialReadyMs']=(time.perf_counter()-started)*1000
        page.evaluate('window.__initialCanvas=document.querySelector(".tank-background-host canvas")')
        categories=['普通设置','快捷键','显示设置','插件','快捷键']*int(os.environ.get('EE2X_PERF_ROUNDS','1'))
        reads_before_pages=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_model").length')
        for index,category in enumerate(categories):
            if index%5==0:
                width,height=[(1280,800),(960,640),(1600,960)][(index//5)%3];page.set_viewport_size({'width':width,'height':height})
            page.get_by_role('button',name='游戏设置',exact=True).click()
            page.get_by_role('tablist',name='设置分类').get_by_role('button',name=category,exact=True).click()
            page.wait_for_timeout(100)
            before=page.evaluate('window.__initialCanvas.getContext("webgl2").__qaDraws')
            page.wait_for_timeout(200)
            after=page.evaluate('window.__initialCanvas.getContext("webgl2").__qaDraws')
            started=time.perf_counter();page.get_by_role('button',name='返回首页',exact=True).click()
            clicked=time.perf_counter()
            page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
            report['cases'].append({'page':category,'resumeMs':(time.perf_counter()-started)*1000,'modelWaitAfterClickMs':(time.perf_counter()-clicked)*1000,'sameCanvas':page.evaluate('window.__initialCanvas===document.querySelector(".tank-background-host canvas")'),'drawsWhileSettings':after-before})
        report['modelReadsAddedByPages']=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_model").length')-reads_before_pages
        page.get_by_role('button',name='展开背景调校',exact=True).click()
        quality=page.get_by_role('combobox',name='背景渲染画质');quality.select_option('high')
        page.wait_for_function('document.querySelector(".tank-background-host").dataset.quality==="high"')
        quality.select_option('balanced')
        page.wait_for_function('document.querySelector(".tank-background-host").dataset.quality==="balanced"')
        report['qualityControlsPreserved']=True
        page.get_by_role('button',name='展开背景调校',exact=True).click()
        before_game=page.evaluate('window.__unifiedTest.calls.length')
        page.evaluate('window.__unifiedTest.suspend(true)')
        page.wait_for_function('window.__modelContexts.every(gl=>gl.isContextLost())')
        page.wait_for_timeout(250)
        report['gameReleasedAllContexts']=page.evaluate('window.__modelContexts.every(gl=>gl.isContextLost())')
        report['callsDuringGame']=page.evaluate('window.__unifiedTest.calls.slice('+str(before_game)+').filter(c=>["start_model_resource_service","read_cached_model","read_cached_armory_catalog","read_cached_armory_asset","read_cached_armory_asset_tag","prepare_model_resource"].includes(c))')
        resume_started=time.perf_counter()
        page.evaluate('window.__unifiedTest.suspend(false)')
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        report['restoredAfterGame']=True
        report['gameResumeMs']=(time.perf_counter()-resume_started)*1000
        report['phases']=page.evaluate('window.__unifiedTest.phases')
        report['mounts']=page.evaluate('window.__unifiedTest.phases.filter(p=>p.phase==="mount").length')
        if os.environ.get('EE2X_PERF_EXPECT_RETAINED')=='1':
            assert all(c['sameCanvas'] and c['drawsWhileSettings']==0 and c['modelWaitAfterClickMs']<100 and c['resumeMs']<1000 for c in report['cases']),report['cases']
            assert report['gameReleasedAllContexts'] and not report['callsDuringGame']
            assert report['modelReadsAddedByPages']==0
            assert not report['errors'],report['errors']
        report['completed']=True
        browser.close()
finally:
    (OUT/(label+'.json')).write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close();models.shutdown();models.server_close()
print(json.dumps(report,ensure_ascii=False,indent=2))
