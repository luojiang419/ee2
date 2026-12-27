"""验证主项目生产前端：快捷键与模型入口共存；IPC为隔离传输，模型可接真实展示副本。"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import json
import os
import re
import sys
import threading
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'output/统一版本验收'
OUT.mkdir(parents=True, exist_ok=True)
catalog = json.loads((ROOT / 'src/hotkeys/catalog.json').read_text('utf-8'))
config_source = re.search(r'const defaultConfig: AppConfig = (\{.*?\n\});', (ROOT/'src/lib/tauri.ts').read_text('utf-8'), re.S)[1]
bank_path = os.environ.get('EE2X_MODEL_TEST_BANK')
model_server = None
endpoint = ''
if bank_path:
    sys.path.insert(0, str(ROOT/'model-tools'))
    from display_server import DisplayBank, create_server
    model_server = create_server(DisplayBank(Path(bank_path)), 'unified-local-qa')
    threading.Thread(target=model_server.serve_forever, daemon=True).start()
    endpoint = f'http://127.0.0.1:{model_server.server_port}/unified-local-qa'

from unified_test_bridge import make_bridge
bridge = make_bridge(ROOT, endpoint)

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT/'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
checks = []
errors = []
def check(name, passed):
    checks.append({'name': name, 'passed': bool(passed)})
    if not passed: raise AssertionError(name)

try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width':1280, 'height':800})
        page.on('pageerror', lambda error: errors.append(str(error)))
        # 模拟旧版IPC或旧自定义配置重新返回隐藏对象，验证生产组件自身也会过滤。
        hidden_objects=json.loads((ROOT/'src/hotkeys/hidden-objects.json').read_text('utf-8'))
        legacy_rows=[dict(id='key_legacy_ai_'+unit,label='旧版专属'+unit,map='UnitCommand_Citizen',
                          advanced='',simple='',event='UI_StartProduction',arg=f'unit1={unit} num=1',
                          editable=True,extension=True,objectId=unit) for unit in hidden_objects]
        page.add_init_script(bridge+';window.__unifiedTest.catalog.keys.push(...'+json.dumps(legacy_rows)+');'
                             +'for(const key of window.__unifiedTest.catalog.keys.filter(k=>k.id.startsWith("key_legacy_ai_")))window.__unifiedTest.bindings[key.id]="ctrl+alt+F12";')
        page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'), lambda route: route.fulfill(status=200, content_type='application/json', body='{}'))
        page.goto(f'http://127.0.0.1:{server.server_port}')
        try:
            page.get_by_role('button', name='游戏设置', exact=True).wait_for(timeout=20000)
        except Exception:
            (OUT/'启动失败诊断.json').write_text(json.dumps({'body':page.locator('body').inner_text(),'bridge':page.evaluate('window.__unifiedTest'),'errors':errors},ensure_ascii=False,indent=2),encoding='utf-8')
            page.screenshot(path=str(OUT/'启动失败.png'))
            raise
        check('默认打开完整首页',page.locator('.brand-title').inner_text()=='EE2X远航版启动器')
        if endpoint:
            page.get_by_role('button', name='帝国武备库', exact=True).wait_for(timeout=20000)
            check('统一首页包含武备库与背景入口',page.get_by_role('button',name='更换背景',exact=True).is_visible())
        page.get_by_role('button', name='游戏设置', exact=True).click()
        tabs = page.get_by_role('tablist', name='设置分类')
        for name in ['普通设置','显示设置','快捷键','插件']:
            tabs.get_by_role('button', name=name, exact=True).click()
            check(name+'分类可用',tabs.get_by_role('button',name=name,exact=True).get_attribute('class').find('active')>=0)
        tabs.get_by_role('button',name='快捷键',exact=True).click()
        page.locator('[data-key-id="key_mobile_Stop"] .hk-key').wait_for()
        save=page.locator('.settings-top-actions').get_by_role('button',name='保存设置',exact=True)
        check('无修改时禁止重复保存',save.is_disabled())
        check('完整快捷键目录已加载',str(len(catalog['keys'])) in page.locator('.hk-mode').inner_text())
        categories=page.get_by_role('tablist',name='游戏快捷键分类')
        all_tab=categories.get_by_role('tab',name='全部',exact=True)
        title=page.locator('.hk-section-title strong')
        search=page.get_by_role('textbox',name='搜索游戏快捷键')
        for unit in hidden_objects:
            search.fill(unit)
            expected={key['id'] for key in catalog['keys'] if any(unit.lower() in text.lower() for text in
                      [key['label'],key['id'],key['event'],key['arg'],key.get('objectId',''),key.get('hostLabel',''),*key.get('aliases',[])])}
            found=set(page.locator('.hk-row').evaluate_all('(rows)=>rows.map(row=>row.dataset.keyId)'))
            check(unit+'专属对象不出现在搜索结果且正常相似名称保留',found==expected)
        search.fill('火炮')
        page.screenshot(path=str(OUT/'火炮过滤结果.png'))
        check('火炮搜索保留普通火炮并隐藏AI火炮阵地',page.locator('.hk-row').count()>0 and not page.get_by_text('建造火炮阵地',exact=True).count())
        search.fill('')
        check('全部入口位于机动单位左侧并默认选中',categories.get_by_role('tab').first.inner_text()=='全部' and all_tab.get_attribute('aria-selected')=='true')
        check('全部分类显示完整目录数量',title.inner_text()==f'全部快捷键{len(catalog["keys"])} 项')
        seen=set()
        while True:
            seen.update(page.locator('.hk-row').evaluate_all('(rows)=>rows.map(row=>row.dataset.keyId)'))
            next_page=page.get_by_role('button',name='下一页',exact=True)
            if next_page.is_disabled(): break
            next_page.click()
        check('全部分页完整覆盖每个快捷键定义',seen=={key['id'] for key in catalog['keys']})
        categories.get_by_role('tab',name='机动单位',exact=True).click()
        check('原机动单位分类仍准确筛选',title.inner_text()==f'机动单位命令{sum(key["map"]=="UnitCommandMobile" for key in catalog["keys"])} 项')
        search.fill('key_camera_Up')
        check('单分类内搜索仍可找到其他分类',page.locator('[data-key-id="key_camera_Up"]').is_visible())
        all_tab.click()
        check('切换全部清空搜索并回到首页',search.input_value()=='' and page.get_by_role('button',name='上一页',exact=True).is_disabled() and all_tab.get_attribute('aria-selected')=='true')
        check('全部列表标明每项所属分类',all(' · 默认：' in text for text in page.locator('.hk-operation small').all_inner_texts()))
        search.fill('   ')
        check('空白搜索保留全部分类与选中状态',title.inner_text()==f'全部快捷键{len(catalog["keys"])} 项' and all_tab.get_attribute('aria-selected')=='true')
        search.fill('')
        for object_id, word in [('Tavern','小酒馆'),('Bank','银行'),('T99A','T99A')]:
            search.fill(word)
            expected_keys=[key for key in catalog['keys'] if key.get('extension') and key.get('objectId')==object_id]
            check(object_id+'新增对象可按中文或内部ID搜索',bool(expected_keys) and all(page.locator(f'[data-key-id="{key["id"]}"]').is_visible() for key in expected_keys))
        search.fill('中国功臣号坦克')
        check('同一生产类型的时代型号名可检索',any(page.locator(f'[data-key-id="{key["id"]}"]').is_visible() for key in catalog['keys'] if key.get('objectId')=='T99A'))
        tavern=next(key for key in catalog['keys'] if key.get('objectId')=='Tavern' and key['event']=='UI_StartProduction')
        search.fill('小酒馆')
        page.locator(f'[data-key-id="{tavern["id"]}"] .hk-key').click();page.keyboard.press('Control+Alt+F9')
        expect(save).to_be_enabled();save.click()
        expect(save).to_be_disabled()
        check('新增建筑绑定交由正式保存IPC',page.evaluate(f'window.__unifiedTest.bindings[{json.dumps(tavern["id"])}]')=='ctrl+alt+F9')
        check('保存数据排除旧版返回的隐藏绑定',not any(key.startswith('key_legacy_ai_') for key in page.evaluate('window.__unifiedTest.saved.bindings')))
        page.get_by_role('button',name='同步文件',exact=True).click()
        page.get_by_role('button',name='新增对象绑定',exact=True).click()
        check('新增绑定预览是九列生产事件', 'unit1=Tavern num=1' in page.locator('.hk-dialog pre').inner_text() and 'ctrl+alt+F9' in page.locator('.hk-dialog pre').inner_text())
        check('新增绑定预览指向游戏根扩展表',page.locator('.hk-path').inner_text().endswith('myhotkeys.csv'))
        page.get_by_role('button',name='关闭',exact=True).click()
        page.locator(f'[data-key-id="{tavern["id"]}"] .hk-row-actions button').last.click()
        save.click();expect(save).to_be_disabled()
        check('新增建筑支持清除绑定',page.locator(f'[data-key-id="{tavern["id"]}"] .hk-key').inner_text()=='未绑定')
        search.fill('')
        page.locator('[data-key-id="key_mobile_Stop"] .hk-key').click();page.keyboard.press('Control+Alt+F8')
        page.get_by_role('button',name='只看已修改',exact=True).click()
        check('全部分类支持已修改筛选',page.locator('.hk-row').count()==1 and page.locator('[data-key-id="key_mobile_Stop"] .hk-key').inner_text()=='Ctrl + Alt + F8')
        page.get_by_role('button',name='显示全部',exact=True).click()
        expect(save).to_be_enabled();save.click()
        page.wait_for_function('window.__unifiedTest.saved!==null')
        check('组合键通过正式IPC保存',page.evaluate('window.__unifiedTest.saved.bindings.key_mobile_Stop')=='ctrl+alt+F8')
        expect(save).to_be_disabled()
        search=page.get_by_role('textbox',name='搜索游戏快捷键');search.fill('ctrl+alt+F8')
        check('跨分类按组合键搜索',page.locator('.hk-row').count()==1)
        search.fill('');page.locator('[data-key-id="key_mobile_Attack"] .hk-key').click();page.keyboard.press('Shift+E')
        expect(page.get_by_role('dialog',name='快捷键冲突')).to_be_visible()
        page.get_by_role('button',name='解除旧绑定并应用').click();save.click()
        check('冲突替换同时解除旧绑定',page.evaluate('window.__unifiedTest.bindings.key_mobile_AttackMove')=='')
        page.get_by_role('button',name='同步文件',exact=True).click()
        check('同步文件显示真实游戏设置路径',page.locator('.hk-path').inner_text().endswith('settings/hotkeys_remap.csv'))
        page.get_by_role('button',name='关闭',exact=True).click()
        for width,height in [(1280,800),(960,640),(1600,960)]:
            page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(150)
            geometry=page.evaluate("""()=>{const panel=document.querySelector('.hk-panel'),r=panel.getBoundingClientRect(),brand=document.querySelector('.brand-block').getBoundingClientRect(),buttons=document.querySelector('.settings-top-actions').getBoundingClientRect();return {visible:r.height>200,fit:brand.right<=buttons.left,overflow:document.documentElement.scrollWidth>innerWidth,columns:panel.dataset.columns};}""")
            check(f'{width}x{height}设置布局可用',geometry['visible'] and geometry['fit'] and not geometry['overflow'])
            check(f'{width}x{height}全部分类按钮可见且无重叠',all_tab.is_visible() and all_tab.bounding_box()['x']+all_tab.bounding_box()['width']<=categories.get_by_role('tab',name='机动单位',exact=True).bounding_box()['x'])
            if width==1280:
                check('宽屏双栏快捷键',geometry['columns']=='2');page.screenshot(path=str(OUT/'快捷键设置.png'))
        page.get_by_role('button',name='返回首页',exact=True).click()
        if endpoint:
            page.locator('.tank-background-host[data-ready="true"]').wait_for(timeout=60000)
            check('真实99A背景首帧完成',True);page.screenshot(path=str(OUT/'统一首页.png'))
            page.get_by_role('button',name='帝国武备库',exact=True).click()
            page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=60000)
            check('真实武备库模型可加载',True);page.screenshot(path=str(OUT/'武备库.png'))
            page.evaluate('window.__unifiedTest.suspend(true)')
            page.wait_for_function('window.__modelContexts.length>0&&window.__modelContexts.every(context=>context.isContextLost())')
            check('游戏预算休眠释放全部WebGL上下文',True)
            page.evaluate('window.__unifiedTest.suspend(false)')
            page.locator('canvas[data-native-ready="true"]').first.wait_for(timeout=60000)
            check('退出休眠后武备库恢复',True)
        unknown=page.evaluate('window.__unifiedTest.unknown')
        (OUT/'IPC调用.json').write_text(json.dumps({'calls':page.evaluate('window.__unifiedTest.calls'),'unknown':unknown},ensure_ascii=False,indent=2),encoding='utf-8')
        check('没有意外原生命令：'+str(unknown),not unknown)
        check('没有页面脚本异常',not errors)
        browser.close()
finally:
    (OUT/'前端验收.json').write_text(json.dumps({'checks':checks,'errors':errors,'scope':'主项目生产前端；原生IPC和预算为测试替身；可选真实模型副本；未启动游戏'},ensure_ascii=False,indent=2),encoding='utf-8')
    server.shutdown();server.server_close()
    if model_server: model_server.shutdown();model_server.server_close()
print(json.dumps({'passed':len(checks),'failed':0},ensure_ascii=False))
