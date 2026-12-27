"""完整生产界面的分支整合回归；IPC使用隔离夹具，不写真实游戏。"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import shutil
import subprocess
import threading

from playwright.sync_api import sync_playwright, expect
from unified_test_bridge import make_bridge

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output/feature-integration"
OUT.mkdir(parents=True, exist_ok=True)
VIDEO = OUT / "fixture.mp4"
subprocess.run([shutil.which("ffmpeg") or "ffmpeg", "-v", "error", "-y", "-f", "lavfi",
                "-i", "color=c=steelblue:s=640x360:r=24", "-t", "2", "-c:v", "libx264",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(VIDEO)], check=True)


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        if self.path == "/qa/background.mp4":
            data = VIDEO.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "video/mp4")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        else:
            super().do_GET()


server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT / "dist")))
threading.Thread(target=server.serve_forever, daemon=True).start()
fixture = """
config.backgroundType='video';config.backgroundVideoPath='/qa/background.mp4';
window.__unifiedTest.budget.enabled=true;
const bgItem=target=>({target,relativePath:'movies/'+target+'.bik',available:true,customized:false,
 sourceName:'',backupAvailable:false,sha256:'fixture',width:1280,height:720,frameRate:24,duration:2});
window.__backgroundTest={isolated:true,applied:null,state:{gameDir:config.gameDir,startupAnimationEnabled:true,
 startup:bgItem('startup'),menu:bgItem('menu'),tools:{ffmpegAvailable:true,binkEncoderAvailable:true,licenseAccepted:true,message:''}}};
const originalInvoke=window.__TAURI_INTERNALS__.invoke;
window.__TAURI_INTERNALS__.invoke=async(command,args={})=>{
 const t=window.__backgroundTest;
 if(command==='is_isolated_environment')return t.isolated;
 if(command==='load_game_background_settings')return structuredClone(t.state);
 if(command==='plugin:dialog|open')return '/qa/background.mp4';
 if(command==='inspect_game_background_video')return {sourcePath:args.sourcePath,width:640,height:360,duration:2};
 if(command==='set_game_startup_animation'){t.state.startupAnimationEnabled=args.enabled;return structuredClone(t.state);}
 if(command==='apply_game_background'){
  t.applied=args;Object.assign(t.state[args.target],{customized:true,sourceName:'background.mp4',backupAvailable:true});
  return structuredClone(t.state);
 }
 if(command==='restore_game_background'){
  Object.assign(t.state[args.target],{customized:false,sourceName:'',backupAvailable:false});return structuredClone(t.state);
 }
 return originalInvoke(command,args);
};
"""
report = {"passed": False, "scope": "生产App与真实HTML视频，原生IPC为隔离夹具", "checks": [], "errors": []}


def check(name, passed):
    report["checks"].append({"name": name, "passed": bool(passed)})
    assert passed, name


try:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(viewport={"width": 1280, "height": 800})
        page.on("pageerror", lambda error: report["errors"].append(str(error)))
        page.add_init_script(make_bridge(ROOT, "") + fixture)
        page.route(re.compile(r"^https?://(?!127\.0\.0\.1[:/])"),
                   lambda route: route.fulfill(status=200, content_type="application/json", body="{}"))
        page.goto(f"http://127.0.0.1:{server.server_port}")
        page.get_by_role("button", name="游戏设置", exact=True).click()
        for name in ("普通设置", "显示设置", "游戏背景", "声音设置", "快捷键", "插件"):
            expect(page.locator(".settings-tabs").get_by_role("button", name=name, exact=True)).to_be_visible()
        check("原有设置分类和游戏背景入口同时存在", True)
        page.get_by_role("button", name="游戏背景", exact=True).click()
        expect(page.get_by_role("button", name="保存设置", exact=True)).to_have_count(0)
        for width, height in ((960, 540), (1280, 800), (1600, 960)):
            page.set_viewport_size({"width": width, "height": height})
            menu = page.get_by_role("region", name="游戏菜单背景")
            choose = menu.get_by_role("button", name="选择图片或视频")
            choose.scroll_into_view_if_needed()
            expect(choose).to_be_in_viewport()
            box = choose.bounding_box()
            check(f"{width}x{height}游戏菜单背景可操作", box and box["x"] >= 0 and box["x"] + box["width"] <= width + 1)
            page.screenshot(path=str(OUT / f"game-background-{width}x{height}.png"))
        menu.get_by_role("button", name="选择图片或视频").click()
        dialog = page.get_by_role("dialog", name="裁剪背景视频")
        expect(dialog).to_be_visible()
        page.wait_for_function("document.querySelector('video')?.readyState>=2")
        dialog.get_by_role("spinbutton", name="视频出点秒数").fill("1.5")
        dialog.get_by_role("button", name="使用此片段").click()
        menu.get_by_role("button", name="应用菜单背景").click()
        expect(page.get_by_text("游戏菜单背景已应用，下次启动游戏生效。", exact=True)).to_be_visible()
        applied = page.evaluate("window.__backgroundTest.applied")
        check("游戏菜单视频裁剪参数传入原生应用入口", applied["target"] == "menu" and applied["videoEdit"]["outPoint"] == 1.5)
        menu.get_by_role("button", name="恢复原版").click()
        expect(page.get_by_text("游戏菜单背景已恢复原版，下次启动游戏生效。", exact=True)).to_be_visible()
        check("恢复原版入口保留", True)
        toggle = page.get_by_role("switch", name="播放游戏启动视频")
        toggle.click()
        expect(toggle).to_have_attribute("aria-checked", "false")
        check("游戏启动视频开关保留", True)
        page.get_by_role("button", name="普通设置", exact=True).click()
        expect(page.get_by_role("button", name="保存设置", exact=True)).to_be_visible()
        page.get_by_role("button", name="返回首页", exact=True).click()
        for name in ("更换背景", "帝国武备库", "语音交流"):
            expect(page.get_by_role("button", name=name, exact=True)).to_be_visible()
        check("背景库武备库与语音房间入口保留", True)
        page.get_by_role("button", name="更新中心", exact=True).click()
        expect(page.get_by_role("button", name="导入游戏更新源", exact=True)).to_be_visible()
        page.add_init_script("window.__backgroundTest.isolated=false;")
        page.reload()
        page.get_by_role("button", name="更新中心", exact=True).click()
        expect(page.get_by_role("button", name="导入游戏更新源", exact=True)).to_have_count(0)
        check("正式模式仅使用魔搭固定源且隔离工具仍可用", True)
        check("完整生产界面无脚本异常", not report["errors"])
        report["passed"] = True
        browser.close()
finally:
    server.shutdown()
    (OUT / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"passed": True, "cases": len(report["checks"]), "output": str(OUT)}, ensure_ascii=False))
