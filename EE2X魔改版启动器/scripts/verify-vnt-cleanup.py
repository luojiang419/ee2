"""在 Windows 隔离启动器中，以本机模拟账号和真实 VNT 验收测试资源回收。"""
import argparse
import hashlib
import json
import os
import socket
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.request import ProxyHandler, build_opener

import psutil
from playwright.sync_api import expect, sync_playwright


class Account(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, value):
        body = json.dumps(value).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.reply({"success": True, "players": [], "matches": [], "reports": [], "history": []})

    def do_POST(self):
        self.rfile.read(int(self.headers.get("Content-Length", 0)))
        self.reply({"success": True, "user": {"id": 142, "username": "vnt-qa", "avatar": ""},
                    "token": "local-fixture", "sessionId": "vnt-qa-session"})


def wait_until(predicate, description, seconds=15):
    deadline = time.monotonic() + seconds
    while not predicate():
        if time.monotonic() >= deadline:
            raise AssertionError(description)
        time.sleep(0.15)


def port_free(port):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        try:
            sock.bind(("127.0.0.1", port))
        except OSError:
            return False
        return True


def connection(page, launcher, runtime):
    state = page.evaluate("()=>window.__TAURI_INTERNALS__.invoke('ensure_network')")
    nic, ip = state["adapterName"], state["virtualIp"]
    assert state["connected"] and nic.startswith(f"ee2x-qa-{launcher.pid}-"), state
    assert any(address.address == ip for address in psutil.net_if_addrs()[nic])
    port = int((runtime / "env/command-port").read_text())
    assert not port_free(port)
    worker = next(proc for proc in psutil.process_iter(["exe"])
                  if proc.info["exe"] and Path(proc.info["exe"]) == runtime / "vnt-cli.exe")
    return worker, port, nic


def check_released(resources):
    worker, port, nic = resources
    wait_until(lambda: not worker.is_running(), f"测试进程 {worker.pid} 仍在运行")
    wait_until(lambda: port_free(port), f"测试端口 {port} 仍在使用")
    wait_until(lambda: nic not in psutil.net_if_addrs(), f"测试网卡 {nic} 仍然存在")


class TestInterrupted(AssertionError):
    """模拟已连接后验收断言失败。"""


def verify(exe, output, mode, endpoint):
    profile, game = output / "profile", output / "game"
    profile.mkdir(parents=True)
    game.mkdir()
    (game / "EE2X.exe").write_bytes(b"MZ-local-fixture")
    settings = {"setupCompleted": True, "setupPendingAuth": True, "gameDir": str(game),
                "gameExePath": str(game / "EE2X.exe"), "autoConnect": mode == "kill",
                "liveSandboxAutoStart": False, "liveFormalLaunchMigrated": True,
                "liveDefaultEnabledMigrated": True, "optionalPluginsMigrated": True,
                "userServerUrl": endpoint, "matchmakingUrl": endpoint, "settlementServerUrl": endpoint}
    (profile / "config.json").write_text(json.dumps(settings), encoding="utf-8")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    env = {**os.environ, "EE2X_MOD_LAUNCHER_APPDATA_DIR_OVERRIDE": str(profile),
           "EE2X_GAME_UPDATE_DEBUG_PORT": str(port), "WEBVIEW2_USER_DATA_FOLDER": str(output / "webview")}
    startup = subprocess.STARTUPINFO()
    startup.dwFlags |= subprocess.STARTF_USESHOWWINDOW
    launcher = subprocess.Popen([str(exe)], cwd=exe.parent, env=env, startupinfo=startup)
    local = build_opener(ProxyHandler({}))

    def webview_ready():
        assert launcher.poll() is None, "测试启动器提前退出"
        try:
            with local.open(url + "/json/version", timeout=1) as response:
                return response.status == 200
        except OSError:
            return False

    try:
        wait_until(webview_ready, "测试 WebView2 未就绪", 35)
        with sync_playwright() as pw:
            page = pw.chromium.connect_over_cdp(url).contexts[0].pages[0]
            page.locator(".launcher-auth-actions").get_by_role("button", name="注册", exact=True).click()
            form = page.locator(".wizard-auth-card")
            form.get_by_placeholder("用户名", exact=True).fill("vnt-qa")
            form.get_by_placeholder("密码", exact=True).fill("1234")
            form.get_by_role("button", name="注册并登陆", exact=True).click()
            expect(page.locator(".user-pill")).to_contain_text("vnt-qa")
            runtime = profile / "runtime/vnt"
            if mode == "kill":
                wait_until(lambda: page.evaluate("()=>window.__TAURI_INTERNALS__.invoke('network_status')")["connected"],
                           "开启自动联机后没有建立连接", 45)
            else:
                page.wait_for_function("async()=>!(await window.__TAURI_INTERNALS__.invoke('bootstrap_state')).config.setupPendingAuth")
                page.wait_for_timeout(1500)
                assert not (runtime / "vnt-tun.yaml").exists(), "注册忽略了关闭自动联机的设置"
            resources = connection(page, launcher, runtime)
            if mode == "normal":
                page.evaluate("()=>window.__TAURI_INTERNALS__.invoke('stop_network')")
                check_released(resources)
                previous_nic = resources[2]
                resources = connection(page, launcher, runtime)
                assert resources[2] != previous_nic
                page.evaluate("()=>{void window.__TAURI_INTERNALS__.invoke('exit_app')}")
                assert launcher.wait(timeout=20) == 0
            elif mode == "kill":
                launcher.kill()
                launcher.wait(timeout=10)
            else:
                raise TestInterrupted()
    except TestInterrupted:
        assert mode == "assertion"
    finally:
        if launcher.poll() is None:
            launcher.terminate()
            launcher.wait(timeout=10)
    check_released(resources)
    with exe.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    report = {"passed": True, "released": True, "mode": mode, "testPid": resources[0].pid,
              "port": resources[1], "nic": resources[2], "exeSHA256": digest}
    (output / "report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("exe", type=Path)
    parser.add_argument("output", type=Path, help="本次验收使用的新目录")
    parser.add_argument("mode", choices=["normal", "assertion", "kill"])
    args = parser.parse_args()
    with ThreadingHTTPServer(("127.0.0.1", 0), Account) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            verify(args.exe.resolve(), args.output.resolve(), args.mode, f"http://127.0.0.1:{server.server_port}")
        finally:
            server.shutdown()
