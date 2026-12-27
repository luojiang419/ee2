"""完整生产前端画质回归：真实模型、真实WebGL；原生焦点/游戏事件使用隔离IPC。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json, os, sys, threading
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/模型画质恢复验收';OUT.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
bank=Path(os.environ['EE2X_MODEL_TEST_BANK'])
models=create_server(DisplayBank(bank),'quality-qa')
threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/quality-qa'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'scope':'完整生产前端、真实GLB/武备库缓存/WebGL；IPC隔离，不启动真实游戏','checks':[],'errors':[],'samples':[]}
instrument=r'''
window.__unifiedTest.budget.maxDpr=2;
window.__qualityContexts=[];
const getContext=HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext=function(kind,...args){
 const gl=getContext.call(this,kind,...args);
 if(gl&&['webgl','webgl2'].includes(kind)&&!gl.__qualityTracked){
  gl.__qualityTracked=true;gl.__draws=0;gl.__samples=[];
  window.__qualityContexts.push(gl);
  for(const key of ['drawElements','drawArrays','drawElementsInstanced','drawArraysInstanced']){
   const original=gl[key].bind(gl);gl[key]=(...args)=>{gl.__draws++;return original(...args);};
  }
  const original=gl.renderbufferStorageMultisample.bind(gl);
  gl.renderbufferStorageMultisample=(target,samples,format,...args)=>{
   gl.__samples.push({samples,format});return original(target,samples,format,...args);
  };
 }
 return gl;
};
'''
def check(name,value):
    report['checks'].append({'name':name,'passed':bool(value)})
    assert value,name
def ready(page):
    page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=90000)
    page.wait_for_function('document.querySelector(".tank-background-host canvas")?.getContext("webgl2").__draws>0',timeout=30000)
def sample(page):
    result=page.locator('.tank-background-host').evaluate('''host=>{
      const c=host.querySelector('canvas'),gl=c.getContext('webgl2'),r=c.getBoundingClientRect();
      return {quality:host.dataset.quality,dpr:c.width/r.width,width:c.width,height:c.height,
        antialias:gl.getContextAttributes().antialias,maxSamples:gl.getParameter(gl.MAX_SAMPLES),
        buffers:gl.__samples,shadows:host.dataset.shadows,shadowSize:host.dataset.shadowSize,
        hdr:host.dataset.postprocessHdr,glError:gl.getError()};}''')
    report['samples'].append(result);return result
def quality(page,value):
    page.get_by_role('combobox',name='背景渲染画质').select_option(value)
    page.wait_for_timeout(300)
    return sample(page)
def paused(page,selector,label):
    page.evaluate('(s)=>window.__qualityCanvas=document.querySelector(s)',selector)
    page.evaluate('window.__unifiedTest.focus(false)');page.wait_for_timeout(150)
    before=page.evaluate('window.__qualityCanvas.getContext("webgl2").__draws')
    page.wait_for_timeout(200)
    check(label+'失焦停止绘制并保留上下文',page.evaluate('window.__qualityCanvas.getContext("webgl2").__draws==='+str(before)+'&&!window.__qualityCanvas.getContext("webgl2").isContextLost()'))
    page.evaluate('window.__unifiedTest.focus(true)')
    page.wait_for_function('window.__qualityCanvas.getContext("webgl2").__draws>'+str(before),timeout=30000)
    check(label+'恢复复用同一画布',page.evaluate('(s)=>document.querySelector(s)===window.__qualityCanvas',selector))
try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
        report['browser']=browser.version
        context=browser.new_context(viewport={'width':1280,'height':800},device_scale_factor=2)
        context.add_init_script(make_bridge(ROOT,endpoint)+instrument)
        page=context.new_page()
        page.on('pageerror',lambda error:report['errors'].append(str(error)))
        page.on('console',lambda msg:report['errors'].append(msg.text) if msg.type=='error' and any(s in msg.text for s in ['THREE.WebGLProgram','GL_INVALID','Framebuffer is incomplete']) else None)
        page.goto(f'http://127.0.0.1:{server.server_port}/?preview=game99a&inspect=1&assembly=1');ready(page)
        page.get_by_role('button',name='展开背景调校',exact=True).click()
        s=sample(page)
        check('默认精细恢复DPR1.5和2048阴影',s['quality']=='high' and s['dpr']==1.5 and s['shadows']=='true' and s['shadowSize']=='2048')
        check('首页开启原生抗锯齿',s['antialias'])
        check('后处理实际分配半浮点4倍MSAA缓冲',s['hdr']=='true' and any(v['samples']==min(4,s['maxSamples']) and v['format']==34842 for v in s['buffers']))
        page.get_by_role('button',name='暂停背景自动旋转',exact=True).click()
        quality(page,'balanced');page.screenshot(path=str(OUT/'99A-性能优先.png'))
        s=quality(page,'high');page.screenshot(path=str(OUT/'99A-恢复精细.png'))
        check('切回精细无WebGL错误',s['glError']==0)
        s=quality(page,'ultra');page.screenshot(path=str(OUT/'99A-极致.png'))
        check('极致实际DPR2及4096阴影',s['dpr']==2 and s['shadowSize']=='4096' and s['glError']==0)
        page.reload();ready(page)
        check('重启页面保留极致选择',sample(page)['quality']=='ultra')
        paused(page,'.tank-background-host canvas','精细背景')
        page.evaluate('window.__unifiedTest.suspend(true)')
        page.wait_for_function('window.__qualityContexts.every(gl=>gl.isContextLost())')
        check('游戏休眠释放全部高画质上下文',True)
        page.evaluate('window.__unifiedTest.suspend(false)');ready(page)
        check('游戏结束恢复极致画质',sample(page)['quality']=='ultra' and sample(page)['dpr']==2)
        page.get_by_role('button',name='展开背景调校',exact=True).click()
        quality(page,'high')
        page.get_by_role('button',name='更换背景',exact=True).click()
        page.wait_for_function('document.querySelector(".model-preview canvas")?.dataset.previewReady==="true"',timeout=60000)
        check('背景预览恢复DPR1.5',page.locator('.model-preview canvas').evaluate('c=>Math.abs(c.width/c.getBoundingClientRect().width-1.5)<.01'))
        paused(page,'.model-preview canvas','背景预览')
        page.screenshot(path=str(OUT/'背景库预览.png'))
        page.get_by_role('button',name='关闭背景库',exact=True).click()
        page.get_by_role('button',name='帝国武备库',exact=True).click()
        page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=60000)
        check('武备库恢复DPR1.5',page.locator('canvas[data-native-ready="true"]').first.evaluate('c=>Math.abs(c.width/c.getBoundingClientRect().width-1.5)<.01'))
        paused(page,'canvas[data-native-ready="true"]','武备库')
        page.screenshot(path=str(OUT/'武备库精细.png'))
        page.evaluate('window.__unifiedTest.suspend(true)')
        page.wait_for_function('window.__qualityContexts.every(gl=>gl.isContextLost())')
        check('武备库游戏休眠释放上下文',True)
        page.evaluate('window.__unifiedTest.suspend(false)')
        page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=60000)
        check('武备库休眠后恢复精细清晰度',page.locator('canvas[data-native-ready="true"]').first.evaluate('c=>Math.abs(c.width/c.getBoundingClientRect().width-1.5)<.01'))
        page.close()
        for model in ['tu160','j20','type055']:
            page=context.new_page()
            page.on('pageerror',lambda error:report['errors'].append(str(error)))
            page.goto(f'http://127.0.0.1:{server.server_port}/?preview={model}&inspect=1&assembly=1');ready(page)
            page.wait_for_timeout(500)
            s=sample(page)
            check(model+'精细模型首帧及WebGL有效',s['quality']=='high' and s['dpr']==1.5 and s['glError']==0)
            if model in ['tu160','j20']:
                page.get_by_role('button',name='展开背景调校',exact=True).click()
                page.get_by_role('button',name='切换飞机浅景深',exact=True).click()
                page.wait_for_function('document.querySelector(".tank-background-host").dataset.depthOfField==="true"',timeout=30000)
                check(model+'HDR景深保持主体保护',page.locator('.tank-background-host').get_attribute('data-dof-strategy')=='subject-protected-background')
            page.screenshot(path=str(OUT/f'{model}-恢复精细.png'))
            page.close()
        context.close()
        context=browser.new_context(viewport={'width':1280,'height':800},device_scale_factor=1)
        context.add_init_script(make_bridge(ROOT,endpoint)+instrument)
        page=context.new_page();page.on('pageerror',lambda error:report['errors'].append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}/?preview=game99a&inspect=1&assembly=1');ready(page)
        check('普通DPR1屏幕保持原生分辨率',sample(page)['dpr']==1)
        check('无渲染和脚本错误',not report['errors'])
        report['passed']=True;browser.close()
finally:
    (OUT/'画质回归.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close();models.shutdown();models.server_close()
print(json.dumps({'passed':report.get('passed',False),'checks':len(report['checks']),'errors':report['errors']},ensure_ascii=False))
