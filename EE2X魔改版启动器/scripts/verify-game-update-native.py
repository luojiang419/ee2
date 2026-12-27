"""最终release的真实WebView2/IPC/游戏更新与启动验收；仅使用自建隔离夹具。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import time
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.request import build_opener, ProxyHandler
from playwright.sync_api import sync_playwright, expect

cli = argparse.ArgumentParser()
cli.add_argument("--run-root", required=True)
cli.add_argument("--fixture-root", required=True)
args = cli.parse_args()
ROOT = Path(__file__).resolve().parents[1]
RUN = Path(args.run_root).resolve()
FIXTURES = Path(args.fixture_root).resolve()
RUN.mkdir(parents=True, exist_ok=False)
INSTALL = RUN / "launcher"
shutil.copytree(ROOT / "output/统一启动器", INSTALL)
GAME = RUN / "game-fixture"
shutil.copytree(FIXTURES / "live/snapshots/0.0.11", GAME)
shutil.copy2(FIXTURES / "gui-client/EE2X.exe", GAME / "EE2X.exe")
(GAME / "UnofficialVersionConfig.txt").write_text("isolated native game fixture\n", encoding="utf-8")
(GAME / "Saves/最终用户存档.sav").write_text("KEEP-NATIVE-SAVE", encoding="utf-8")
source = json.loads((FIXTURES / "live/game-update-source.json").read_text(encoding="utf-8"))
PROFILE = INSTALL / "isolated-profile"
PROFILE.mkdir()
config = json.loads((FIXTURES / "gui-profile/config.json").read_text(encoding="utf-8"))


class AccountFixture(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        value = {"success": False, "message": "isolated-account-fixture"}
        if self.path == "/api/login":
            value = {"success": True, "user": {"id": 1, "username": "隔离游戏更新验收", "avatar": ""}, "token": "local-synthetic-only", "sessionId": ""}
        self.respond(value)

    def do_GET(self):
        self.respond({"success": True, "players": [], "history": [], "matches": [], "reports": [], "user": None})

    def respond(self, value):
        body = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


account = ThreadingHTTPServer(("127.0.0.1", 0), AccountFixture)
threading.Thread(target=account.serve_forever, daemon=True).start()
config.update({"gameDir": str(GAME), "gameExePath": str(GAME / "EE2X.exe"),
               "userServerUrl": f"http://127.0.0.1:{account.server_port}",
               "settlementServerUrl": f"http://127.0.0.1:{account.server_port}",
               "matchmakingUrl": f"http://127.0.0.1:{account.server_port}",
               "gameUpdateV2": {"repoId": source["repoId"], "trustedPublicKey": source["publicKey"], "baseVersion": "0.0.11"}})
(PROFILE / "config.json").write_text(json.dumps(config, ensure_ascii=False, indent=2), encoding="utf-8")
(INSTALL / "launcher-profile.json").write_text('{"isolatedGameUpdate":true}', encoding="utf-8")
checks, errors = [], []
succeeded = False
hash_file = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
formal = Path(os.environ["LOCALAPPDATA"]) / "Programs/EE2X魔改版启动器/ee2x_mod_launcher.exe"
formal_before = hash_file(formal) if formal.is_file() else None
env = {**os.environ, "WEBVIEW2_USER_DATA_FOLDER": str(RUN / "webview"),
       "EE2X_GAME_UPDATE_DEBUG_PORT": "19061",
       "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS": "--remote-debugging-address=127.0.0.1 --remote-debugging-port=19061"}
env.pop("EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE", None)  # 确认目录标记可独立生效。
startup = subprocess.STARTUPINFO()
startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
startup.wShowWindow = 0
log = (RUN / "native.log").open("w", encoding="utf-8")
process = subprocess.Popen([str(INSTALL / "ee2x_mod_launcher.exe")], cwd=INSTALL, env=env, startupinfo=startup, stdout=log, stderr=log)
(RUN / "process.json").write_text(json.dumps({"pid": process.pid, "exe": str(INSTALL / "ee2x_mod_launcher.exe"), "profile": str(PROFILE)}), encoding="utf-8")


def record(name, **details):
    checks.append({"name": name, "passed": True, **details})
    print(json.dumps(checks[-1], ensure_ascii=False), flush=True)


try:
    deadline = time.monotonic() + 45
    while True:
        try:
            with build_opener(ProxyHandler({})).open("http://127.0.0.1:19061/json/version", timeout=1) as response:
                if response.status == 200: break
        except Exception:
            if process.poll() is not None: raise RuntimeError("隔离候选提前退出")
            if time.monotonic() > deadline: raise TimeoutError("原生WebView2调试口未就绪")
            time.sleep(.2)
    with sync_playwright() as playwright:
        browser = playwright.chromium.connect_over_cdp("http://127.0.0.1:19061")
        page = next(p for c in browser.contexts for p in c.pages if "tauri" in p.url)
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.get_by_role("button", name="开始游戏", exact=True).wait_for(timeout=60000)
        expect(page.get_by_text("游戏版本已同步到 0.0.14", exact=True)).to_be_visible(timeout=90000)
        assert (GAME / ".ee2x-game-update-v2.json").is_file()
        assert json.loads((GAME / ".ee2x-game-update-v2.json").read_text(encoding="utf-8"))["version"] == "0.0.14"
        assert (GAME / "Saves/最终用户存档.sav").read_text(encoding="utf-8") == "KEEP-NATIVE-SAVE"
        assert (GAME / "启动器链路/版本.txt").read_text(encoding="utf-8") == "0.0.14"
        record("最终release真实启动自动完成游戏跨三版更新", versions=["0.0.12", "0.0.13", "0.0.14"], userSavePreserved=True)
        page.screenshot(path=str(RUN / "native-game-update-complete.png"))
        assert page.evaluate("window.__TAURI_INTERNALS__.invoke('is_isolated_environment')") is True
        record("直接启动目录标记自动隔离应用资料", profile=str(PROFILE))
        disabled = page.evaluate("""async()=>{try{await window.__TAURI_INTERNALS__.invoke('plugin:updater|check',{});return false;}catch(error){return String(error).includes('not found') || String(error).includes('not allowed');}}""")
        assert disabled, "隔离候选仍可调用正式安装包updater"
        record("隔离进程未注册正式安装包更新插件")
        # 账号为本机合成服务，VPN命令为隔离替身；游戏更新和启动全部走真实原生IPC。
        page.evaluate("""()=>{const original=window.__TAURI_INTERNALS__.invoke;window.__TAURI_INTERNALS__.invoke=(cmd,args)=>cmd==='ensure_network'?Promise.resolve({connected:false,status:'隔离测试',mode:'fixture',virtualIp:'',adapterName:''}):original(cmd,args);} """)
        auth = page.locator(".auth-login-modal")
        auth.get_by_placeholder("用户名").fill("隔离游戏更新验收")
        auth.get_by_placeholder("密码", exact=True).fill("local-synthetic-only")
        auth.get_by_role("button", name="登录", exact=True).click()
        expect(auth).not_to_be_visible(timeout=15000)
        page.get_by_role("button", name="已阅", exact=True).click()
        page.get_by_role("button", name="更新中心", exact=True).click()
        expect(page.get_by_text("游戏更新中心", exact=True)).to_be_visible()
        expect(page.get_by_text("当前游戏版本", exact=True)).to_be_visible()
        expect(page.get_by_text("启动器安装包自更新", exact=True)).to_have_count(0)
        record("真实原生界面进入游戏更新中心")
        exported = str(FIXTURES / "live/exported-game-update-source.json")
        imported = page.evaluate("path=>window.__TAURI_INTERNALS__.invoke('import_game_update_source',{path})", exported)
        assert imported["gameUpdateV2"]["repoId"] == source["repoId"]
        record("候选工坊导出的源由真实原生IPC导入")
        page.get_by_role("button", name="检查更新", exact=True).click()
        page.get_by_role("button", name="自动更新当前游戏版本链", exact=True).click()
        expect(page.get_by_text("游戏版本已同步到 0.0.14", exact=True)).to_be_visible(timeout=60000)
        page.get_by_role("button", name="已阅", exact=True).click()
        record("真实按钮重复执行游戏更新保持最新版")
        proof = GAME / "game-launch-proof.txt"
        page.get_by_role("button", name="开始游戏", exact=True).click()
        deadline = time.monotonic() + 15
        while not proof.exists() and time.monotonic() < deadline: time.sleep(.1)
        assert proof.is_file(), "真实开始游戏按钮未启动隔离EXE"
        record("真实开始游戏按钮启动隔离EXE且工作目录正确", proof=str(proof), fixtureOnly=True)
        page.screenshot(path=str(RUN / "native-after-game-launch.png"))
        assert process.poll() is None, "候选不应被正式安装器替换或退出"
        assert formal_before == (hash_file(formal) if formal.is_file() else None)
        record("最终隔离验收期间正式安装程序哈希保持不变", sha256=formal_before)
        assert not errors, errors
        browser.close()
        succeeded = True
finally:
    if process.poll() is None:
        process.terminate()
    process.wait(timeout=20)
    log.close()
    account.shutdown()
    (RUN / "report.json").write_text(json.dumps({"passed": succeeded, "checks": checks, "errors": errors, "realNativeIPC": True,
        "gameFixtureOnly": True, "account": "local-synthetic-server", "vpn": "test-double", "formalExeBefore": formal_before, "formalExeAfter": hash_file(formal) if formal.is_file() else None}, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({"passed": True, "checks": len(checks), "runRoot": str(RUN)}, ensure_ascii=False))
