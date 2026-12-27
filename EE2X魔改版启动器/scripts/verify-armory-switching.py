"""六类真实模型切换、展台/解析缓存复用、快速取消与游戏硬释放。IPC为隔离传输。"""
from pathlib import Path
from functools import partial
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
import json,sys,threading,time
from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'output/武备库第二轮性能验收'
rows=json.loads((OUT/'样本.json').read_text('utf-8'))
bank=next((OUT/'before-appdata/model-bank/v2').iterdir())
sys.path.insert(0,str(ROOT/'model-tools'))
from display_server import DisplayBank,create_server
models=create_server(DisplayBank(bank),'switching-qa');threading.Thread(target=models.serve_forever,daemon=True).start()
endpoint=f'http://127.0.0.1:{models.server_port}/switching-qa'
class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),partial(Handler,directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever,daemon=True).start()
report={'scope':'六类真实模型、生产前端、独立展示库；IPC/游戏预算为替身，非实局FPS','checks':[],'cases':[],'errors':[]}
def check(name,value):report['checks'].append({'name':name,'passed':bool(value)});assert value,name

try:
    with sync_playwright() as p:
        browser=p.chromium.launch(channel='chrome',headless=True,args=['--enable-unsafe-swiftshader'])
        page=browser.new_page(viewport={'width':1600,'height':1000});page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.add_init_script(make_bridge(ROOT,endpoint))
        page.goto(f'http://127.0.0.1:{server.server_port}/?preview=type055')
        page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
        page.get_by_role('button',name='帝国武备库',exact=True).click()
        page.locator('canvas[data-native-ready="true"]').wait_for(timeout=30000)
        page.evaluate('window.__keptStage=document.querySelector("canvas[data-native-ready=true]")')
        initial_contexts=page.evaluate('window.__modelContexts.length')
        stage_id=page.locator('canvas[data-native-ready="true"]').get_attribute('data-stage-id')
        def choose(row):
            started=time.perf_counter();page.get_by_label('搜索武备库单位').fill(row['model'])
            card=page.locator('[data-unit-id="'+row['id']+'"]')
            for _ in range(12):
                if card.count():break
                more=page.locator('.armory-more')
                if not more.count():break
                more.first.click()
            card.click()
            page.wait_for_function('(row)=>{const c=document.querySelector("canvas[data-native-ready=true]");return c?.dataset.readyEntry===row.id+":"&&c.dataset.nativeModel===row.model;}',arg=row,timeout=30000)
            return (time.perf_counter()-started)*1000
        cycle_memory=[]
        for round_index in range(3):
            before=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_armory_asset").length')
            for row in rows:
                elapsed=choose(row)
                state=page.locator('canvas[data-native-ready="true"]').evaluate('(c)=>({...c.dataset,sameCanvas:c===window.__keptStage})')
                phases=page.evaluate('(id)=>window.__unifiedTest.armoryPhases.filter(p=>p.id===id)',row['id'])
                ready=next(item for item in reversed(phases) if item['phase']=='ready')
                check(f'{row["name"]}第{round_index+1}轮复用展台',state['sameCanvas'] and state['stageId']==stage_id)
                check(f'{row["name"]}第{round_index+1}轮完成真实绘制',int(state['nativeTriangles'])>0 and state['nativeModel']==row['model'])
                report['cases'].append({'round':round_index+1,'name':row['name'],'category':row['category'],'interactionMs':elapsed,'requestToReadyMs':ready['milliseconds'],'shaderMs':float(state['shaderWaitMs']),'stageId':state['stageId']})
                if round_index==0:page.screenshot(path=str(OUT/(row['category']+'-'+row['name']+'.png')))
            cycle_memory.append(page.locator('canvas[data-native-ready="true"]').evaluate('(c)=>({geometries:c.dataset.gpuGeometries,textures:c.dataset.gpuTextures})'))
            reads=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_armory_asset").length')-before
            if round_index==1:check('第二轮只验证来源，不重读/解压模型数据',reads==0)
        report['cycleMemory']=cycle_memory;check('环境预热后没有累积模型几何体或贴图',all((c['geometries'],c['textures'])==(cycle_memory[0]['geometries'],cycle_memory[0]['textures']) for c in cycle_memory))
        check('跨六类模型不增加WebGL上下文',page.evaluate('window.__modelContexts.length')==initial_contexts)
        # 旧模型还未完成时立即换选，不能显示旧请求结果或排队转换已离开的单位。
        for row in rows*2:
            page.get_by_label('搜索武备库单位').fill(row['model'])
            page.locator('[data-unit-id="'+row['id']+'"]').evaluate('(button)=>button.click()')
        page.wait_for_function('(row)=>document.querySelector("canvas[data-native-ready=true]")?.dataset.readyEntry===row.id+":"',arg=rows[-1],timeout=30000)
        check('连续快速切换最终模型正确',page.locator('canvas[data-native-ready="true"]').get_attribute('data-native-model')==rows[-1]['model'])
        check('快速切换仍复用展台',page.locator('canvas[data-native-ready="true"]').get_attribute('data-stage-id')==stage_id)
        catalog=json.loads((bank/'public/armory/catalog.json').read_text('utf-8'))
        probe=next(row for row in catalog['entries'] if row['model'] and row['definitionStatus']=='technology' and row['unitId']!='LightInfantry' and row['id'] not in {item['id'] for item in rows})
        before_probe=page.evaluate('window.__unifiedTest.calls.length')
        page.get_by_label('搜索武备库单位').fill(probe['model']);page.locator('[data-unit-id="'+probe['id']+'"]').first.evaluate('(button)=>button.click()')
        page.wait_for_function('(n)=>window.__unifiedTest.calls.slice(n).includes("read_cached_armory_asset")',arg=before_probe)
        choose(rows[0]);page.wait_for_timeout(250)
        check('离开未缓存单位后不启动多余转换',not page.evaluate('window.__unifiedTest.calls.slice('+str(before_probe)+').includes("prepare_model_resource")'))
        # 相同ID的来源修订变化时，内存缓存必须失效并重新读取。
        page.evaluate("""(id)=>{const invoke=window.__TAURI_INTERNALS__.invoke;window.__TAURI_INTERNALS__.invoke=(c,a)=>c==='read_cached_armory_asset_tag'&&a.id===id?Promise.resolve('changed-source-tag'):invoke(c,a);}""",rows[-1]['id'])
        before_changed=page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_armory_asset").length')
        choose(rows[-1])
        check('来源版本变化会重新读取模型',page.evaluate('window.__unifiedTest.calls.filter(c=>c==="read_cached_armory_asset").length')>before_changed)
        before_game=page.evaluate('window.__unifiedTest.calls.length')
        page.evaluate('window.__unifiedTest.suspend(true)')
        page.wait_for_function('window.__modelContexts.every(gl=>gl.isContextLost())')
        check('游戏运行释放全部上下文',True)
        check('游戏暂停不重新请求资源',not page.evaluate('window.__unifiedTest.calls.slice('+str(before_game)+').filter(c=>["read_cached_armory_asset","read_cached_armory_asset_tag","prepare_model_resource"].includes(c))'))
        page.evaluate('window.__unifiedTest.suspend(false)')
        page.wait_for_function('(id)=>document.querySelector("canvas[data-native-ready=true]")?.dataset.readyEntry===id+":"',arg=rows[-1]['id'],timeout=30000)
        check('恢复后重建新展台',page.locator('canvas[data-native-ready="true"]').get_attribute('data-stage-id')!=stage_id)
        stage=page.locator('canvas[data-native-ready="true"]');stage.evaluate('(c)=>window.__closingStage=c')
        page.get_by_role('button',name='关闭帝国武备库',exact=True).click()
        check('关闭武备库释放展台',page.evaluate('window.__closingStage.getContext("webgl2").isContextLost()'))
        check('无脚本错误',not report['errors']);report['passed']=True;browser.close()
finally:
    if not report.get('passed'):
        try:report['diagnostic']={'text':page.locator('body').inner_text()[-1600:],'calls':page.evaluate('window.__unifiedTest.calls')}
        except Exception:pass
    (OUT/'switching.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();models.shutdown()
print(json.dumps(report,ensure_ascii=False,indent=2))
