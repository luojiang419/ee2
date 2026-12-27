"""生产前端更新入口/导入交互与隔离自更新回归；IPC为明确的测试替身。"""
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import json
from pathlib import Path
import re
import threading
from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output/game-v2-ui"
OUT.mkdir(parents=True, exist_ok=True)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args): pass


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT / "dist")))
threading.Thread(target=server.serve_forever, daemon=True).start()
bridge = make_bridge(ROOT, "") + r"""
const originalInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 if(command==='check_updates' && window.__unifiedTest.delayCheck) await new Promise(resolve=>window.__unifiedTest.releaseCheck=resolve);
 if(command==='plugin:dialog|open'){window.__unifiedTest.calls.push(command);return 'D:/isolated/game-update-source.json';}
 if(command==='import_game_update_source'){
  window.__unifiedTest.calls.push(command);
  config.gameUpdateV2={repoId:'test-owner/a-long-isolated-game-update-test-repository',trustedPublicKey:'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',baseVersion:'0.0.11'};
  return {...config};
 }
 return originalInvoke(command,args);
};
"""
checks, errors = [], []
with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel="chrome", headless=True)
    page = browser.new_page(viewport={"width": 1280, "height": 800})
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.add_init_script(bridge)
    page.route(re.compile(r"^https?://(?!127\.0\.0\.1[:/])"), lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
    page.goto(f"http://127.0.0.1:{server.server_port}")
    expect(page.get_by_role("button", name="更新中心", exact=True)).to_be_visible(timeout=20000)
    page.get_by_role("button", name="更新中心", exact=True).click()
    expect(page.get_by_text("隔离验收已禁用启动器安装包自更新。", exact=True)).to_be_visible()
    checks.append({"name": "原先不可达更新中心已有首页可访问入口", "passed": True})
    page.get_by_role("button", name="重新检查并下载", exact=True).click()
    assert page.get_by_role("button", name="立即安装已下载更新", exact=True).is_disabled()
    page.get_by_role("button", name="导入游戏更新源", exact=True).click()
    expect(page.locator(".section-subtitle", has_text="已连接更新工坊")).to_be_visible()
    calls = page.evaluate("window.__unifiedTest.calls")
    assert "import_game_update_source" in calls and "plugin:dialog|open" in calls
    assert not any(command.startswith("plugin:updater|") for command in calls)
    checks.append({"name": "原生文件选择与导入返回配置已接回生产界面", "passed": True})
    checks.append({"name": "隔离启动完全没有调用正式updater插件", "passed": True})
    expect(page.get_by_text("当前游戏版本", exact=True)).to_be_visible()
    expect(page.get_by_text("启动器安装包自更新", exact=True)).to_have_count(0)
    page.evaluate("window.__unifiedTest.delayCheck=true")
    page.get_by_role("button", name="检查更新", exact=True).click()
    for name in ("检查更新", "导入游戏更新源", "一键强制更新", "自动更新当前游戏版本链"):
        expect(page.get_by_role("button", name=name, exact=True)).to_be_disabled()
    page.evaluate("window.__unifiedTest.delayCheck=false;window.__unifiedTest.releaseCheck()")
    expect(page.get_by_role("button", name="自动更新当前游戏版本链", exact=True)).to_be_enabled()
    checks.append({"name": "检查尚未完成时两种更新和导入均禁用，完成后恢复", "passed": True})
    for width, height in ((960, 540), (1280, 800), (1920, 1080)):
        page.set_viewport_size({"width": width, "height": height})
        for name in ("导入游戏更新源", "检查更新", "返回首页"):
            button = page.get_by_role("button", name=name, exact=True)
            expect(button).to_be_visible()
            box = button.bounding_box()
            assert box and box["x"] >= 0 and box["x"] + box["width"] <= width + 1
            assert box["y"] >= 0 and box["y"] + box["height"] <= height + 1
        page.screenshot(path=str(OUT / f"updates-{width}x{height}.png"))
        checks.append({"name": f"更新中心{width}x{height}入口与按钮可见", "passed": True})
    assert not errors, errors
    calls = page.evaluate("window.__unifiedTest.calls")
    assert not any(command.startswith("plugin:updater|") for command in calls)
    checks.append({"name": "手动检查也不调用正式updater且无前端异常", "passed": True})
    browser.close()
server.shutdown()
(OUT / "report.json").write_text(json.dumps({"passed": True, "checks": checks, "errors": errors, "ipc": "isolated-test-double"}, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"passed": True, "cases": len(checks), "output": str(OUT)}, ensure_ascii=False))
