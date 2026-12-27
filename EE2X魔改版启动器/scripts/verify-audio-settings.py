"""验证生产前端的显示迁移与声音交互；原生IPC、文件选择和Tauri拖放均为隔离替身。"""
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from functools import partial
import base64
import json
import re
import shutil
import subprocess
import threading
import os
import sys
from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'output/声音设置验收'
OUT.mkdir(parents=True, exist_ok=True)
FIXTURE = OUT / 'fixtures/compatible-320k-48k.mp3'
if not FIXTURE.is_file():
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        raise SystemExit('缺少合成MP3试听夹具和现有ffmpeg：' + str(FIXTURE))
    FIXTURE.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run([ffmpeg, '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    'sine=frequency=660:duration=1.25:sample_rate=48000', '-af', 'volume=0.03',
                    '-ac', '2', '-c:a', 'libmp3lame', '-b:a', '320k', '-n', str(FIXTURE)], check=True)

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass

server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Handler, directory=str(ROOT / 'dist')))
threading.Thread(target=server.serve_forever, daemon=True).start()
model_endpoint = ''
if os.environ.get('EE2X_AUDIO_MODEL_TEST_BANK'):
    sys.path.insert(0, str(ROOT / 'model-tools'))
    from display_server import DisplayBank, create_server
    models = create_server(DisplayBank(Path(os.environ['EE2X_AUDIO_MODEL_TEST_BANK'])), 'audio-mouse-qa')
    threading.Thread(target=models.serve_forever, daemon=True).start()
    model_endpoint = f'http://127.0.0.1:{models.server_port}/audio-mouse-qa'

checks, page_errors = [], []
failure = None

def check(name, passed):
    checks.append({'name': name, 'passed': bool(passed)})
    if not passed:
        raise AssertionError(name)

def range_value(locator, value):
    locator.evaluate('''(element, value) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(element, String(value));
        element.dispatchEvent(new Event('input', {bubbles: true}));
        element.dispatchEvent(new Event('change', {bubbles: true}));
    }''', value)

def native_drag(page, event, paths, inside=True):
    if inside:
        page.locator('.audio-drop-zone').scroll_into_view_if_needed()
    return page.evaluate('''({event, paths, inside}) => {
        const zone = document.querySelector('.audio-drop-zone').getBoundingClientRect();
        const position = inside ? {x:(zone.left+zone.width/2)*devicePixelRatio,y:(zone.top+zone.height/2)*devicePixelRatio} : {x:1,y:1};
        let called=0;
        for (const listener of Object.values(window.__unifiedTest.listeners)) {
            if (listener.event === event) { called++; listener.callback({event,id:0,payload:{paths,position}}); }
        }
        return called;
    }''', {'event': event, 'paths': paths, 'inside': inside})

prelude = '''
window.__unifiedTest.budget.enabled=true;
localStorage.setItem('ee2x.background-library.v2',JSON.stringify({
    assets:[{id:'audio-layout-background',kind:'image',name:'声音布局测试图片',source:'local',url:'/backgrounds/default-background.png'}],
    activeId:'audio-layout-background',selectedModel:'game99a',scales:{},presetRevision:2
}));
const baseAudioInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
    if(command==='plugin:dialog|open'){
        const t=window.__unifiedTest;t.calls.push(command);t.audioDialogOptions=args.options;t.audioPickerCalls=(t.audioPickerCalls||0)+1;
        if(t.audioPickerDelayMs)await new Promise(resolve=>setTimeout(resolve,t.audioPickerDelayMs));
        if(t.audioPickerError)throw Error(t.audioPickerError);
        return t.audioPickPaths||[];
    }
    return baseAudioInvoke(command,args);
};
window.__unifiedTest.audioPreviewBase64=PREVIEW;
'''.replace('PREVIEW', json.dumps(base64.b64encode(FIXTURE.read_bytes()).decode('ascii')))

try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel='chrome', headless=True, args=['--enable-unsafe-swiftshader'])
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        page.on('pageerror', lambda error: page_errors.append(str(error)))
        page.add_init_script(make_bridge(ROOT, model_endpoint) + prelude)
        page.route(re.compile(r'^https?://(?!127\.0\.0\.1[:/])'), lambda route: route.fulfill(status=200, content_type='application/json', body='{}'))
        try:
            page.goto(f'http://127.0.0.1:{server.server_port}')
            page.get_by_role('button', name='游戏设置', exact=True).click(timeout=20000)
            tabs = page.get_by_role('tablist', name='设置分类')
            expected_tabs = ['普通设置', '显示设置', '声音设置', '快捷键', '插件']
            check('五个设置标签顺序正确，声音位于显示右侧', tabs.get_by_role('button').all_inner_texts() == expected_tabs)
            check('普通设置不再显示背景入口和模型调整', page.locator('.display-background-kinds,.model-settings-card,.background-preview-card').count() == 0)
            tabs.get_by_role('button', name='显示设置', exact=True).click()
            page.get_by_role('group', name='背景类型', exact=True).wait_for()
            check('显示页包含三种背景与原游戏显示控件', page.locator('.display-background-kinds button').count() == 3 and page.locator('.display-game-section select').count() == 2)
            check('当前图片背景预览位于显示页', page.get_by_role('region', name='当前背景预览', exact=True).count() == 1)
            tabs.get_by_role('button', name='声音设置', exact=True).click()
            page.get_by_text('游戏原生语音选项', exact=True).click()
            page.get_by_role('slider', name='语音聊天音量', exact=True).wait_for()
            save = page.locator('.settings-top-actions').get_by_role('button', name='保存设置', exact=True)
            expect(save).to_be_disabled()
            cards = page.locator('.audio-track-card')
            source = page.get_by_role('combobox', name='音乐来源筛选', exact=True)
            search = page.get_by_role('searchbox', name='搜索音乐', exact=True)
            check('初次加载显示原配与已有目录音乐，未编辑时保存禁用', cards.count() == 2 and save.is_disabled() and page.locator('[data-track-id="game-1"]').is_visible() and page.locator('[data-track-id="existing-1"]').is_visible())
            check('原配候选默认未加入自选歌单', not page.locator('[data-track-id="game-1"] .audio-track-include input').is_checked() and '已加入 0 首' in page.locator('.audio-library-summary').inner_text())
            check('仅保留语音滑块，不提供游戏音乐和音效音量控件', page.get_by_role('slider').count() == 2 and page.locator('.audio-options-grid input[type=checkbox]').count() == 5 and all(page.get_by_role('slider', name=name, exact=True).count() == 0 for name in ['游戏音乐音量','游戏音效音量','环境音量']))
            check('原配与已有音乐来源标签清楚', page.locator('[data-track-id="game-1"] .audio-source-badge').inner_text() == '游戏原声' and page.locator('[data-track-id="existing-1"] .audio-source-badge').inner_text() == '已有音乐')
            source.select_option('game'); expect(cards).to_have_count(1)
            check('可按来源只查看游戏原声', page.locator('[data-track-id="game-1"]').is_visible())
            search.fill('没有这首曲目'); expect(cards).to_have_count(0)
            check('曲名搜索未匹配显示明确空态', '没有匹配的音乐' in page.locator('.audio-library-empty').inner_text())
            page.get_by_role('button', name='清除音乐搜索', exact=True).click(); expect(cards).to_have_count(1)
            source.select_option('existing'); expect(cards).to_have_count(1)
            check('已有目录音乐可独立筛选', page.locator('[data-track-id="existing-1"]').is_visible())
            source.select_option('all'); expect(cards).to_have_count(2)
            first_card=page.locator('[data-track-id="game-1"]')
            first_card.locator('.audio-track-play').click()
            page.wait_for_function("()=>{const a=document.querySelector('.audio-preview audio');return a&&a.readyState>=1&&Number.isFinite(a.duration)&&a.duration>0;}")
            check('未加入的原配候选也可按ID读取试听', page.evaluate('window.__unifiedTest.audioPreviewed') == 'game-1' and page.locator('.audio-preview audio').get_attribute('src').startswith('blob:'))
            check('试听合成MP3由浏览器实际解码', .5 < page.locator('.audio-preview audio').evaluate('audio=>audio.duration') < 3)
            page.get_by_role('button', name='关闭试听', exact=True).click()
            check('关闭试听移除播放器', page.locator('.audio-preview audio').count() == 0)
            page.evaluate("const t=window.__unifiedTest;Object.assign(t.audio.tracks[0],{duration:0,sampleRate:0,bitRate:0});for(let i=2;i<=123;i++)t.audio.tracks.push({...t.audio.tracks[0],id:'game-'+i,title:'原配曲目 '+String(i).padStart(3,'0'),fileName:'original-'+i+'.mp3'});t.audio.revision='scan-123';")
            page.get_by_role('button',name='重新读取',exact=True).click();expect(cards).to_have_count(124)
            check('大批原配候选可完整呈现', page.evaluate("window.__unifiedTest.audio.tracks.filter(track=>track.origin==='game').length") == 123 and cards.count() == 124)
            metadata=page.locator('[data-track-id="game-1"] .audio-track-copy p').inner_text()
            check('未探测候选不显示伪造时长和码率', '0:00' not in metadata and '加入后验证格式' in metadata)
            voice=page.get_by_role('slider',name='语音聊天音量',exact=True)
            range_value(voice,33);expect(save).to_be_enabled();save.click();expect(save).to_be_disabled()
            check('语音音量由顶部保存调用正式声音IPC', page.evaluate('window.__unifiedTest.audioSaved.values.voiceChatVolume') == .33)
            check('保存请求保留游戏音乐和音效原音量', page.evaluate('window.__unifiedTest.audioSaved.values.musicVolume===.8&&window.__unifiedTest.audioSaved.values.soundVolume===.6'))
            range_value(voice,47)
            picker_before=page.evaluate('window.__unifiedTest.audioPickerCalls||0')
            page.locator('.audio-drop-copy').click()
            page.wait_for_function('window.__unifiedTest.audioPickerCalls>'+str(picker_before))
            check('点击上传区域也能打开选择器',page.evaluate('window.__unifiedTest.audioPickerCalls')==picker_before+1)
            expect(page.locator('.audio-picker-status')).to_contain_text('已取消添加音乐')
            check('取消选择在导入区显示，不被未保存提示遮盖', '已取消添加音乐' in page.locator('.audio-picker-status').inner_text())
            zone=page.locator('.audio-drop-zone');zone.focus();page.keyboard.press('Enter')
            check('上传区域支持Enter键',page.evaluate('window.__unifiedTest.audioPickerCalls')==picker_before+2)
            page.evaluate('window.__unifiedTest.audioPickerDelayMs=300')
            page.get_by_role('button',name='添加音乐',exact=True).click()
            expect(page.get_by_role('button',name='选择文件中…',exact=True)).to_be_disabled()
            zone.dispatch_event('click')
            check('选择期间不重复开启窗口',page.evaluate('window.__unifiedTest.audioPickerCalls')==picker_before+3)
            expect(page.get_by_role('button',name='添加音乐',exact=True)).to_be_enabled()
            page.evaluate("window.__unifiedTest.audioPickerDelayMs=0;window.__unifiedTest.audioPickerError='选择器测试失败'")
            page.get_by_role('button',name='添加音乐',exact=True).click()
            expect(page.locator('.audio-message-error')).to_contain_text('选择器测试失败')
            check('选择器失败可见且按钮恢复',page.get_by_role('button',name='添加音乐',exact=True).is_enabled())
            page.evaluate("window.__unifiedTest.audioPickerError=''")
            page.evaluate("window.__unifiedTest.audioPickPaths=['D:/audio/中文配乐.flac','D:/audio/损坏音频.mp3','D:/audio/原质歌曲.mp3']")
            page.get_by_role('button',name='添加音乐',exact=True).click();expect(cards).to_have_count(2)
            check('原生多选结果完整传入导入入口',page.evaluate('window.__unifiedTest.audioImports.at(-1).length===3'))
            check('混合导入逐项报告坏文件并保留成功歌曲', '损坏音频.mp3' in page.locator('.audio-import-errors').inner_text() and page.evaluate("window.__unifiedTest.audio.tracks.filter(track=>track.origin==='imported').length") == 2)
            check('导入后自动显示我添加的来源',source.input_value() == 'imported' and all(value=='我添加的' for value in page.locator('.audio-source-badge').all_inner_texts()))
            check('导入保留未保存语音音量',voice.input_value() == '47' and page.evaluate('window.__unifiedTest.audio.values.voiceChatVolume') == .33)
            check('导入默认加入自选并准备开局播放',save.is_enabled() and page.get_by_role('checkbox',name='使用自选音乐',exact=True).is_checked() and page.get_by_role('checkbox',name='开局自动播放',exact=True).is_checked() and all(page.locator('.audio-track-include input').nth(i).is_checked() for i in range(cards.count())))
            check('兼容MP3显示保留原音质', '保留原音质' in page.locator('.audio-track-card').nth(1).inner_text())
            page.wait_for_function("Object.values(window.__unifiedTest.listeners).some(listener=>listener.event==='tauri://drag-drop')")
            outside_before=page.evaluate('(window.__unifiedTest.audioImports||[]).length')
            listeners=native_drag(page,'tauri://drag-drop',['D:/audio/区域外.wav'],inside=False);page.wait_for_timeout(100)
            check('音乐区外Tauri拖放被忽略',listeners>0 and page.evaluate('(window.__unifiedTest.audioImports||[]).length') == outside_before)
            native_drag(page,'tauri://drag-enter',['D:/audio/区域内.wav'])
            expect(page.locator('.audio-drop-zone')).to_have_class(re.compile(r'is-dragging'))
            check('区域内拖入显示高亮',page.locator('.audio-drop-zone.is-dragging').count() == 1)
            native_drag(page,'tauri://drag-drop',['D:/audio/区域内.wav']);expect(cards).to_have_count(3)
            check('区域内拖放导入并与已有候选互操作',page.evaluate("window.__unifiedTest.audioImports.at(-1)[0]==='D:/audio/区域内.wav'&&window.__unifiedTest.audio.tracks.length===127"))
            source.select_option('game');expect(cards).to_have_count(123)
            before_calls=page.evaluate('(window.__unifiedTest.audioToggled||[]).length')
            page.get_by_role('button',name='全部加入',exact=True).click()
            expect(page.locator('[data-track-id="game-1"] .audio-track-include input')).to_be_checked()
            check('123首原配通过单个批量RPC全部加入',page.evaluate('(window.__unifiedTest.audioToggled||[]).length') == before_calls+1 and page.evaluate('window.__unifiedTest.audioToggled.at(-1).ids.length') == 123 and page.evaluate('window.__unifiedTest.audio.enabledCount') == 126)
            page.get_by_role('button',name='全部排除',exact=True).click()
            expect(page.locator('[data-track-id="game-1"] .audio-track-include input')).not_to_be_checked()
            check('批量排除只操作当前来源筛选，不影响已导入曲目',page.evaluate('window.__unifiedTest.audio.enabledCount') == 3 and page.evaluate('window.__unifiedTest.audioToggled.at(-1).ids.length') == 123)
            source.select_option('existing');expect(cards).to_have_count(1)
            existing=page.locator('[data-track-id="existing-1"]')
            existing.locator('.audio-track-include input').click();expect(existing.locator('.audio-track-include input')).to_be_checked()
            check('单曲开关调用真实选择RPC',page.evaluate("window.__unifiedTest.audioToggled.at(-1).ids[0]==='existing-1'&&window.__unifiedTest.audioToggled.at(-1).enabled===true"))
            existing.locator('.audio-track-delete').click();expect(cards).to_have_count(0)
            check('已有音乐移除后只隐藏记录，Native保留墓碑',page.evaluate("window.__unifiedTest.audio.tracks.some(track=>track.id==='existing-1'&&track.removed&&!track.enabled)"))
            source.select_option('removed');expect(cards).to_have_count(1)
            check('已移除筛选提供清晰状态和恢复入口',page.locator('.audio-removed-badge').inner_text() == '已移除' and page.get_by_role('button',name='重新加入已有目录音乐',exact=True).is_enabled())
            page.get_by_role('button',name='重新加入已有目录音乐',exact=True).click();expect(cards).to_have_count(0)
            source.select_option('existing');expect(cards).to_have_count(1)
            check('重新加入由Native恢复并启用原有记录',page.locator('[data-track-id="existing-1"] .audio-track-include input').is_checked() and page.evaluate('window.__unifiedTest.audio.removedCount') == 0)
            source.select_option('game');search.fill('主题');expect(cards).to_have_count(1)
            page.locator('[data-track-id="game-1"] .audio-track-delete').click();expect(cards).to_have_count(0)
            check('游戏原配支持列表移除而不删除候选身份',page.evaluate("window.__unifiedTest.audio.tracks.some(track=>track.id==='game-1'&&track.origin==='game'&&track.removed)"))
            source.select_option('removed');expect(cards).to_have_count(1)
            page.get_by_role('button',name='重新加入原配主题音乐',exact=True).click();expect(cards).to_have_count(0)
            page.get_by_role('button',name='清除音乐搜索',exact=True).click();source.select_option('all');expect(cards).to_have_count(127)
            save.click();expect(save).to_be_disabled()
            check('保存同时应用所选歌单与未保存语音音量',page.evaluate('window.__unifiedTest.audio.usingManagedDirectory&&window.__unifiedTest.audioSaved.values.voiceChatVolume===.47&&window.__unifiedTest.audioSaved.values.userMusicEnabled&&window.__unifiedTest.audioSaved.values.userMusicOnStartup&&!window.__unifiedTest.audio.playlistPending'))
            check('歌单操作后的保存仍保留游戏音乐和音效音量',page.evaluate('window.__unifiedTest.audioSaved.values.musicVolume===.8&&window.__unifiedTest.audioSaved.values.soundVolume===.6'))
            page.evaluate("Object.assign(window.__unifiedTest.audio,{usingManagedDirectory:false,playlistPending:true,revision:'external-music-dir'});Object.assign(window.__unifiedTest.audio.values,{userMusicEnabled:true,userMusicOnStartup:true})")
            page.get_by_role('button',name='重新读取',exact=True).click();expect(save).to_be_enabled()
            check('原自选开关已启用时仍按Native歌单待应用状态允许保存', '播放列表有修改' in page.locator('.audio-save-status').inner_text())
            save.click();expect(save).to_be_disabled()
            check('保存后Native歌单待应用状态正确复位',page.evaluate('window.__unifiedTest.audio.usingManagedDirectory&&!window.__unifiedTest.audio.playlistPending') and save.is_disabled())
            page.get_by_text('游戏原生语音选项', exact=True).click()
            for width,height in [(1280,800),(960,640),(1600,960)]:
                page.set_viewport_size({'width':width,'height':height});page.wait_for_timeout(150)
                page.locator('.settings-scroll').evaluate('element=>element.scrollTop=0')
                geometry=page.evaluate("""()=>{
                    const panel=document.querySelector('.audio-settings'),r=panel.getBoundingClientRect(),brand=document.querySelector('.settings-topbar .brand-block').getBoundingClientRect(),actions=document.querySelector('.settings-top-actions').getBoundingClientRect();
                    const cards=[...document.querySelectorAll('.audio-track-card')].map(card=>{const a=card.getBoundingClientRect(),b=card.querySelector('.audio-track-delete').getBoundingClientRect(),c=card.querySelector('.audio-track-include').getBoundingClientRect();return b.right<=a.right+1&&c.right<=b.left+1&&b.left>a.left+a.width/2;});
                    const host=document.querySelector('.settings-scroll'),list=document.querySelector('.audio-track-list'),lr=list.getBoundingClientRect(),toolbar=document.querySelector('.audio-library-toolbar').getBoundingClientRect(),drop=document.querySelector('.audio-drop-zone').getBoundingClientRect();
                    const visible=[...list.querySelectorAll('.audio-track-card')].filter(card=>{const c=card.getBoundingClientRect();return c.top>=lr.top-1&&c.bottom<=lr.bottom+1;}).length;
                    return {visible:r.width>400&&r.height>400,noOverflow:document.documentElement.scrollWidth<=innerWidth&&panel.scrollWidth<=panel.clientWidth+1,header:brand.right<=actions.left,actionsRight:cards.every(Boolean),hostFixed:host.scrollHeight<=host.clientHeight+1,rowsVisible:visible,rowHeight:list.firstElementChild.offsetHeight,columns:getComputedStyle(list).gridTemplateColumns.split(' ').length,viewportFits:lr.bottom<=innerHeight&&toolbar.top>=r.top&&drop.top>=r.top};
                }""")
                check(f'{width}x{height}声音布局和顶部操作无横向溢出',geometry['visible'] and geometry['noOverflow'] and geometry['header'])
                check(f'{width}x{height}卡片开关和移除按钮位于右侧且不越界',geometry['actionsRight'])
                check(f'{width}x{height}固定工具区且曲目区在首屏内',geometry['hostFixed'] and geometry['viewportFits'])
                check(f'{width}x{height}音乐条目紧凑且首屏容量足够',abs(geometry['rowHeight']-55)<1 and geometry['rowsVisible'] >= (4 if width==960 else 8))
                check(f'{width}x{height}曲目栏数按容器适配',geometry['columns']==(1 if width==960 else 2))
                before=page.locator('.audio-library-toolbar').bounding_box()['y']
                page.locator('.audio-track-list').evaluate('element=>element.scrollTop=500')
                check(f'{width}x{height}滚动曲目不移动搜索工具区',abs(page.locator('.audio-library-toolbar').bounding_box()['y']-before)<1)
                page.locator('.audio-track-list').evaluate('element=>element.scrollTop=0')
                page.screenshot(path=str(OUT/f'声音设置-{width}-顶部.png'))
                page.locator('.audio-library').evaluate("element=>element.scrollIntoView({block:'start'})")
                page.screenshot(path=str(OUT/f'声音设置-{width}-列表.png'))
            page.get_by_role('button',name='全部排除',exact=True).click()
            page.wait_for_function('window.__unifiedTest.audio.enabledCount===0')
            check('全部排除清空的是自选歌单，不隐藏原配候选',cards.count() == 127 and page.evaluate('window.__unifiedTest.audio.tracks.length') == 127)
            check('空歌单关闭自选及开局播放，但仍可保存',not page.get_by_role('checkbox',name='使用自选音乐',exact=True).is_checked() and not page.get_by_role('checkbox',name='开局自动播放',exact=True).is_checked() and save.is_enabled())
            save.click();expect(save).to_be_disabled()
            check('空歌单保存不接管音乐目录',page.evaluate('!window.__unifiedTest.audio.usingManagedDirectory&&!window.__unifiedTest.audio.values.userMusicEnabled'))
            source.select_option('imported');expect(cards).to_have_count(3)
            while cards.count():
                before=cards.count();cards.first.locator('.audio-track-delete').click();expect(cards).to_have_count(before-1)
            check('导入曲目也可移除且保留可恢复记录',page.evaluate("window.__unifiedTest.audio.tracks.filter(track=>track.origin==='imported'&&track.removed).length") == 3)
            check('界面明确只管理自选歌单且原曲源文件保留','自选歌单' in page.locator('.audio-quality-note').inner_text() and '源文件均保留' in page.locator('.audio-quality-note').inner_text())
            source.select_option('removed');expect(cards).to_have_count(3)
            page.get_by_role('button',name='全部重新加入',exact=True).click();expect(cards).to_have_count(0)
            source.select_option('imported');expect(cards).to_have_count(3)
            check('已移除曲目支持单个批量RPC全部恢复加入',page.evaluate('window.__unifiedTest.audioToggled.at(-1).ids.length') == 3 and page.evaluate('window.__unifiedTest.audio.enabledCount') == 3 and all(page.locator('.audio-track-include input').nth(i).is_checked() for i in range(cards.count())))
            save.click();expect(save).to_be_disabled()
            page.evaluate('window.__unifiedTest.audio.gameRunning=true')
            page.get_by_role('button',name='重新读取',exact=True).click();expect(page.get_by_role('button',name='添加音乐',exact=True)).to_be_disabled()
            page.get_by_text('游戏原生语音选项', exact=True).click()
            check('游戏运行时禁止原生配置写入及音乐管理',save.is_disabled() and voice.is_disabled() and cards.first.locator('.audio-track-delete').is_disabled() and cards.first.locator('.audio-track-include input').is_disabled() and page.get_by_role('button',name='全部排除',exact=True).is_disabled() and '请先退出游戏' in page.locator('.audio-message-warning').inner_text())
            locked_before=page.evaluate('(window.__unifiedTest.audioImports||[]).length')
            native_drag(page,'tauri://drag-drop',['D:/audio/运行中不导入.wav']);page.wait_for_timeout(100)
            check('游戏运行时区域拖入不触发导入',page.evaluate('(window.__unifiedTest.audioImports||[]).length') == locked_before)
            page.evaluate('window.__unifiedTest.audio.gameRunning=false')
            page.get_by_role('button',name='重新读取',exact=True).click();expect(page.get_by_role('button',name='添加音乐',exact=True)).to_be_enabled()
            check('退出游戏重新读取恢复卡片和语音编辑',voice.is_enabled() and cards.first.locator('.audio-track-delete').is_enabled() and cards.first.locator('.audio-track-include input').is_enabled())
            unknown = page.evaluate('window.__unifiedTest.unknown')
            check('没有未知IPC调用', not unknown)
            check('没有页面脚本异常', not page_errors)
            (OUT / '界面IPC调用.json').write_text(json.dumps({'calls': page.evaluate('window.__unifiedTest.calls'), 'unknown': unknown}, ensure_ascii=False, indent=2), 'utf-8')
        except Exception as error:
            failure = str(error)
            page.screenshot(path=str(OUT / '声音界面失败.png'))
            (OUT / '声音界面失败.json').write_text(json.dumps({'error': failure, 'body': page.locator('body').inner_text()[:18000], 'pageErrors': page_errors}, ensure_ascii=False, indent=2), 'utf-8')
            raise
        finally:
            browser.close()
finally:
    report = {'passed': sum(item['passed'] for item in checks), 'failed': sum(not item['passed'] for item in checks), 'checks': checks, 'pageErrors': page_errors, 'failure': failure,
              'scope': '主项目生产dist；IPC/文件选择/Tauri区域拖入为隔离替身；合成MP3由浏览器实际解码；123首原配候选为模拟条目用于批量交互；未访问真实游戏配置或执行原生转码'}
    (OUT / '界面检查.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), 'utf-8')
    server.shutdown(); server.server_close()
print(json.dumps({'passed': len(checks), 'failed': 0}, ensure_ascii=False))
