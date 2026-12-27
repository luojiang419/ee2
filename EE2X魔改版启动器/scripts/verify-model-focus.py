"""焦点/隐藏/游戏预算回归：生产前端与真实资源，IPC为隔离替身。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import json,os,sys,threading,time
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/焦点与055验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
bank=Path(os.environ['EE2X_MODEL_TEST_BANK'])
models=create_server(DisplayBank(bank),'focus-qa');threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/focus-qa'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'scope':'生产前端、真实GLB/PNG；焦点和游戏预算通过隔离IPC驱动，未启动游戏','checks':[],'errors':[],'focusRounds':[]}
def check(name,value):
    report['checks'].append({'name':name,'passed':bool(value)});assert value,name
instrument="""
const nativeInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args)=>{if(command==='read_cached_model'&&!window.__delayedRead){window.__delayedRead=true;await new Promise(r=>setTimeout(r,1800));}return nativeInvoke(command,args);};
const original=HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext=function(kind,...args){const gl=original.call(this,kind,...args);if(gl&&['webgl','webgl2'].includes(kind)&&!gl.__focusTracked){gl.__focusTracked=true;gl.__draws=0;for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced'])if(gl[key]){const draw=gl[key].bind(gl);gl[key]=(...v)=>{gl.__draws++;return draw(...v);};}}return gl;};
window.__setHidden=value=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>value});document.dispatchEvent(new Event('visibilitychange'));};
"""
def retain(page,selector,label,rounds=3):
    page.evaluate('(s)=>{window.__keptCanvas=document.querySelector(s);}',selector)
    baseline=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_model").length')
    for index in range(rounds):
        before_box=page.get_by_role('button',name='开始游戏',exact=True).bounding_box() if label=='首页' else None
        page.evaluate('window.__unifiedTest.focus(false)');page.wait_for_timeout(100)
        before=page.evaluate('window.__keptCanvas.getContext("webgl2").__draws');page.wait_for_timeout(200)
        after=page.evaluate('window.__keptCanvas.getContext("webgl2").__draws')
        check(f'{label}失焦第{index+1}轮停止绘制',after==before)
        check(f'{label}失焦第{index+1}轮保留上下文',page.evaluate('!window.__keptCanvas.getContext("webgl2").isContextLost()'))
        if label=='首页':
            check(f'失焦第{index+1}轮入口布局固定',page.get_by_role('button',name='开始游戏',exact=True).bounding_box()==before_box and page.get_by_role('button',name='更换背景',exact=True).is_visible() and page.get_by_role('button',name='帝国武备库',exact=True).is_visible())
            page.screenshot(path=str(OUT/'055失焦保留画面.png')) if index==0 else None
        started=time.perf_counter();page.evaluate('window.__unifiedTest.focus(true)')
        page.wait_for_function('window.__keptCanvas.getContext("webgl2").__draws>'+str(after))
        same=page.evaluate('(s)=>window.__keptCanvas===document.querySelector(s)',selector)
        check(f'{label}恢复第{index+1}轮使用同一画布',same)
        report['focusRounds'].append({'view':label,'resumeMs':(time.perf_counter()-started)*1000,'drawsWhilePaused':after-before,'sameCanvas':same})
    check(f'{label}焦点往返不重新读取模型',page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_model").length')==baseline)
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1600,'height':1000});page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.add_init_script(make_bridge(ROOT,endpoint)+instrument)
        model=os.environ.get('EE2X_FOCUS_MODEL','type055');report['model']=model
        page.goto(f'http://127.0.0.1:{server.server_port}/?preview={model}')
        page.wait_for_function('window.__delayedRead===true')
        page.evaluate('window.__unifiedTest.focus(false)')
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        check('加载中失焦仍完成模型准备',page.evaluate('window.__unifiedTest.phases.filter(p=>p.phase==="mount").length')==1)
        check('加载中失焦不显示失败提示',page.locator('.tank-preview-notice').count()==0)
        page.evaluate('window.__unifiedTest.focus(true)');page.wait_for_timeout(300)
        page.wait_for_function('Number(document.querySelector(".tank-background-host canvas").getContext("webgl2").__draws)>0')
        page.screenshot(path=str(OUT/'055前台模型.png'))
        retain(page,'.tank-background-host canvas','首页',5)
        page.evaluate('window.__setHidden(true)');page.wait_for_timeout(100)
        before=page.evaluate('window.__keptCanvas.getContext("webgl2").__draws');page.wait_for_timeout(200)
        check('文档隐藏不释放场景且停止绘制',page.evaluate('!window.__keptCanvas.getContext("webgl2").isContextLost()&&window.__keptCanvas.getContext("webgl2").__draws==='+str(before)))
        page.evaluate('window.__setHidden(false)')
        page.wait_for_function('window.__keptCanvas.getContext("webgl2").__draws>'+str(before))
        page.get_by_role('button',name='更换背景',exact=True).click()
        page.wait_for_function('document.querySelector(".model-preview canvas")?.dataset.previewReady==="true"&&Number(document.querySelector(".model-preview canvas").dataset.triangles)>0',timeout=60000)
        retain(page,'.model-preview canvas','背景库预览',3)
        page.get_by_role('button',name='关闭背景库',exact=True).click()
        page.get_by_role('button',name='帝国武备库',exact=True).click()
        try:page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=15000)
        except Exception:
            report['diagnostic']={'text':page.locator('.armory-dialog').inner_text()[-1800:],'calls':page.evaluate('window.__unifiedTest.calls'),'armoryPhases':page.evaluate('window.__unifiedTest.armoryPhases'),'contexts':page.evaluate('window.__modelContexts.map(gl=>gl.isContextLost())'),'canvas':page.locator('.armory-canvas-wrap').inner_html()};raise
        retain(page,'canvas[data-native-ready="true"]','武备库',3)
        before=page.evaluate('window.__unifiedTest.calls.length');page.evaluate('window.__unifiedTest.suspend(true)')
        page.wait_for_function('window.__modelContexts.every(gl=>gl.isContextLost())')
        for focused in [False,True,False,True]:page.evaluate('(v)=>window.__unifiedTest.focus(v)',focused)
        page.wait_for_timeout(200)
        check('游戏期间焦点变化不能恢复模型',page.evaluate('window.__modelContexts.every(gl=>gl.isContextLost())'))
        check('游戏期间没有新增模型任务',not page.evaluate('window.__unifiedTest.calls.slice('+str(before)+').filter(c=>["read_cached_model","read_cached_armory_catalog","read_cached_armory_asset","read_cached_armory_asset_tag","prepare_model_resource","start_model_resource_service"].includes(c))'))
        page.evaluate('window.__unifiedTest.suspend(false)');page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=60000)
        check('游戏结束后武备库恢复',True)
        report['phases']=page.evaluate('window.__unifiedTest.phases')
        check('无脚本错误',not report['errors']);report['passed']=True;browser.close()
finally:
    if not report.get('passed'):
        try:
            report['diagnostic']={'text':page.locator('.armory-dialog').inner_text()[-1400:],'calls':page.evaluate('window.__unifiedTest.calls'),'errors':report['errors']}
        except Exception:pass
    (OUT/'焦点回归.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close();models.shutdown();models.server_close()
print(json.dumps({'passed':report.get('passed',False),'checks':len(report['checks']),'focusRounds':report['focusRounds']},ensure_ascii=False))
