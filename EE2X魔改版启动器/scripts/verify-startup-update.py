"""在构建后的启动器界面验证启动检查，隔离原生 IPC 和外部网络。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import threading

from playwright.sync_api import sync_playwright
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def verify(browser, url, edition, pending, retry=False):
    page = browser.new_page()
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.route(re.compile(r"^https?://(?!127\.0\.0\.1:)"), lambda route: route.abort())
    page.add_init_script(make_bridge(ROOT, "", pending) + f"""
        config.edition = '{edition}';
        let failOnce = {str(retry).lower()};
    """ + """
        const invoke = window.__TAURI_INTERNALS__.invoke;
        const versions = {yuanhang:'1.0.78', mod:gameVersion};
        window.steps = [];
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
            if (cmd === 'select_edition') {
                versions[config.edition] = gameVersion;
                config.edition = args.id;
                gameVersion = versions[args.id];
                steps.push([cmd, args.id]);
                return {...await invoke('bootstrap_state'), bundled:true};
            }
            if (cmd === 'bootstrap_state') return {...await invoke(cmd,args), bundled:true};
            if (cmd === 'check_updates' || cmd === 'run_update') {
                steps.push([cmd, args.force]);
                if (failOnce) { failOnce = false; throw Error('isolated offline'); }
            }
            return invoke(cmd,args);
        };
    """)
    page.goto(url)
    if retry:
        page.get_by_role("button", name="重试同步").click(timeout=6000)
    check = ["check_updates", False]
    expected = [check] * (2 if retry else 1)
    if pending:
        expected.extend([["run_update", False], check])
    page.wait_for_function("n => window.steps?.length >= n", arg=len(expected), timeout=6000)
    page.get_by_text("同步游戏版本", exact=True).wait_for(state="hidden", timeout=6000)
    if pending:
        page.get_by_text("游戏版本已同步到 1.0.79").wait_for()
    else:
        for target in ("yuanhang", "mod"):
            page.locator(".edition-select").click()
            page.locator(".edition-card." + target).click()
            page.get_by_role("button", name="设为默认版本").click()
            expected.extend([["select_edition", target], check])
            if target == "yuanhang":
                expected.extend([["run_update", False], check])
                page.get_by_role("button", name="关闭更新日志").click()
            page.wait_for_function("n => steps.length >= n", arg=len(expected))
            page.get_by_text("同步游戏版本", exact=True).wait_for(state="hidden")
    assert page.evaluate("steps") == expected and not errors, (page.evaluate("steps"), errors)
    print(edition, expected)
    page.close()


def verify_installer(browser, url, mode):
    page = browser.new_page()
    page.route(re.compile(r"^https?://(?!127\.0\.0\.1:)"), lambda route: route.abort())
    page.add_init_script(make_bridge(ROOT, "") + f"const mode='{mode}';" + """
        config.edition = 'mod';
        const invoke = window.__TAURI_INTERNALS__.invoke;
        window.installerSteps = [];
        window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
            if (cmd === 'bootstrap_state')
                return {...await invoke(cmd,args), bundled:true, libraryInstall:mode==='library'};
            if (cmd === 'is_isolated_environment') return mode === 'isolated';
            if (cmd.startsWith('plugin:updater|')) {
                installerSteps.push(cmd.split('|')[1]);
                if (cmd.endsWith('|check')) return {rid:41,currentVersion:'2.2.4',version:'2.2.8'};
                if (cmd.endsWith('|download')) return 42;
                if (cmd.endsWith('|install')) return new Promise(() => {});
            }
            return invoke(cmd,args);
        };
    """)
    page.goto(url)
    expected = ['check', 'download', 'install'] if mode == 'paths' else []
    if expected:
        page.wait_for_function("installerSteps.includes('install')", timeout=8000)
    else:
        page.wait_for_function("__unifiedTest.calls.includes('fetch_online_players')", timeout=8000)
    assert page.evaluate("installerSteps") == expected
    print(mode, expected)
    page.close()


with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT / "dist"))) as server:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="msedge", headless=True)
        url = f"http://127.0.0.1:{server.server_port}"
        for mode in ("paths", "library", "isolated"):
            verify_installer(browser, url, mode)
        verify(browser, url, "mod", False)
        verify(browser, url, "mod", True)
        verify(browser, url, "mod", True, retry=True)
        verify(browser, url, "yuanhang", True)
        browser.close()
    server.shutdown()
