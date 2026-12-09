"""单次JSON任务入口；由Tauri隐藏启动，标准输出仅传递结构化消息。"""
from __future__ import annotations

import base64
import json
import os
import re
import sys
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

from publishing import (connection, download_update, environment, export_record,
                        history, local_records, pack, publish, scan, release_versions, pack_and_publish)
from withdrawal import preview_withdrawal, withdraw_official
from official_publishing import repair_publication
from package_testing import verify_package, test_update
from self_update import APP_VERSION, check_update, download_update as download_self_update, defer_update, start_install
from receiving import default_receive_dir, offline_apply, receive, receiving_plan, recover
from runtime import (Cancelled, OperationBusy, Context, DEFAULT_EXCLUDES, atomic_json,
                     directory, public_key, read_json, validate_public_key,
                     validate_repo, operation_lock)


def auth_summary(ctx):
    value = ctx.store.get("auth")
    return {"configured": bool(value), "kind": value.get("kind") if value else None}


FIXED_REPO_ID = "wanglili157/ee2x-mod-updates"
REPOSITORY_COMMANDS = {
    "pack", "connection", "publish", "history", "download_update", "export_record",
    "receiver_check", "receive", "preview_withdrawal", "withdraw_official",
    "release_versions", "pack_and_publish", "repair_publication",
}


def save_token(ctx, args):
    if not isinstance(args.get("token"), str):
        raise ValueError("Token必须是字符串文本。")
    value = str(args.get("token", "")).strip()
    kind = args.get("kind", "accessToken")
    if kind not in ("accessToken", "gitToken") or not value or len(value) > 1800 or any(c.isspace() for c in value):
        raise ValueError("请输入正确的魔塔Token文本，不要包含空格或整段说明。")
    if "替换" in value or value.startswith(("YOUR_", "请填写")):
        raise ValueError("这是示例占位文本，请替换成个人中心的真实访问令牌。")
    ctx.secrets.append(value)
    ctx.store.set("auth", {"kind": kind, "value": value, "username": str(args.get("username", "")).strip()})
    return auth_summary(ctx)


def import_token(ctx, args):
    path = Path(args["path"])
    if not path.is_absolute() or not path.is_file() or path.stat().st_size > 65536:
        raise ValueError("请选择小于64KiB的密钥文本或JSON文件。")
    raw = path.read_bytes()
    text = raw.decode("utf-16" if raw.startswith((b"\xff\xfe", b"\xfe\xff")) else "utf-8-sig").strip()
    value, kind, repo, username = text, "accessToken", "", ""
    if text.startswith("{"):
        payload = json.loads(text)
        keys = [k for k in ("accessToken", "apiKey", "api_key", "token", "gitToken") if payload.get(k)]
        if len(keys) != 1:
            raise ValueError("JSON中只填写一个Token字段：accessToken或gitToken。")
        value = payload[keys[0]]
        kind = "gitToken" if keys[0] == "gitToken" else "accessToken"
        repo = str(payload.get("repoId", "")).strip()
        username = str(payload.get("username", "")).strip()
    elif "=" in text and "\n" in text or text.startswith(("MODELSCOPE_API_TOKEN=", "MODELSCOPE_ACCESS_TOKEN=", "MODELSCOPE_GIT_TOKEN=")):
        payload = {}
        for line in text.splitlines():
            if line.strip() and not line.lstrip().startswith("#") and "=" in line:
                name, val = line.split("=", 1)
                payload[name.strip()] = val.strip().strip('"\'')
        keys = [k for k in ("MODELSCOPE_API_TOKEN", "MODELSCOPE_ACCESS_TOKEN", "MODELSCOPE_GIT_TOKEN") if payload.get(k)]
        if len(keys) != 1:
            raise ValueError("密钥文件应包含单个魔塔Token变量。")
        value = payload[keys[0]]
        kind = "gitToken" if keys[0] == "MODELSCOPE_GIT_TOKEN" else "accessToken"
        repo = payload.get("MODELSCOPE_REPO_ID", "")
    repo = ctx.fixed_repo_id or repo
    if repo:
        validate_repo(repo)
    ctx.protect_path(path)
    saved = save_token(ctx, {"token": value, "kind": kind, "username": username})
    if repo:
        ctx.save_settings({"repoId": repo})
    return {**saved, "repoId": repo or ctx.settings.get("repoId", "")}


def use_local_token(ctx, args):
    path = Path.home() / ".modelscope/credentials/git_token"
    if not path.is_file():
        raise ValueError("没有检测到本机魔塔登录凭据，请填写Token或导入密钥文件。")
    ctx.protect_path(path)
    return save_token(ctx, {"token": path.read_text(encoding="utf-8").strip(), "kind": "gitToken"})


def write_new_json(path, value):
    path = Path(path)
    if not path.is_absolute() or path.exists():
        raise ValueError("请选择不存在的文件名，已有文件不会被覆盖。")
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        json.dump(value, output, ensure_ascii=False, indent=2)
        output.write("\n")


def export_public(ctx, args):
    value = {"algorithm": "Ed25519", "publicKey": public_key(ctx)}
    if ctx.settings.get("repoId"):
        value.update({"schemaVersion": 2, "protocol": "ee2x-game-v2",
                      "repoId": validate_repo(ctx.settings["repoId"]),
                      "baseVersion": ctx.settings.get("baseVersion", "")})
    write_new_json(args["path"], value)
    return {"path": args["path"], "publicKey": public_key(ctx)}


def import_public(ctx, args):
    path = Path(args["path"])
    if not path.is_file() or path.stat().st_size > 65536:
        raise ValueError("请选择有效的更新公钥文件。")
    text = path.read_text(encoding="utf-8-sig").strip()
    value = json.loads(text).get("publicKey", "") if text.startswith("{") else text
    ctx.save_settings({"trustedPublicKey": value})
    return {"publicKey": value}


def backup_signing(ctx, args):
    key = ctx.signer()
    saved = ctx.store.get("signing")
    ctx.protect_path(args["path"])
    write_new_json(args["path"], {"algorithm": "Ed25519", "publicKey": public_key(ctx), "privateKey": saved["privateKey"]})
    return {"path": args["path"]}


def import_signing(ctx, args):
    path = Path(args["path"])
    if not path.is_file() or path.stat().st_size > 65536:
        raise ValueError("请选择有效的签名密钥备份。")
    value = read_json(path)
    private = value.get("privateKey", "")
    ctx.secrets.append(private)
    try:
        raw = base64.b64decode(private, validate=True)
        if len(raw) != 32:
            raise ValueError()
        Ed25519PrivateKey.from_private_bytes(raw)
    except Exception:
        raise ValueError("签名私钥备份格式无效。") from None
    previous = ctx.store.get("signing")
    if previous:
        ctx.store.set("signing.previous", previous)
    ctx.protect_path(path)
    ctx.store.set("signing", {"privateKey": private})
    key = public_key(ctx)
    ctx.save_settings({"trustedPublicKey": key})
    return {"publicKey": key}


def bootstrap(ctx, args, *, readonly=False):
    key = public_key(ctx) if not readonly or ctx.store.get("signing") else ""
    defaults = {"repoId": ctx.fixed_repo_id or "", "oldPath": "", "newPath": "", "outputDir": args.get("defaultOutputDir", str(ctx.root / "updates")), "exclude": DEFAULT_EXCLUDES, "baseVersion": "0.0.0", "version": "0.0.1", "notes": "", "gitPath": "", "targetPath": "", "targetBaseVersion": "", "trustedPublicKey": key}
    ctx.settings = {**defaults, **ctx.settings}
    if not ctx.settings.get("outputDir"):
        ctx.settings["outputDir"] = str(ctx.root / "updates")
    if not readonly and "outputDir" not in (read_json(ctx.root / "settings.json") if (ctx.root / "settings.json").exists() else {}):
        directory(ctx.settings["outputDir"], create=True)
    if not readonly:
        atomic_json(ctx.root / "settings.json", ctx.settings)
    receive_dir = ctx.root / "received" if readonly else default_receive_dir(ctx)
    recovery = [] if readonly else recover(ctx)
    history = [] if ctx.fixed_repo_id else local_records(ctx)
    return {"appVersion": APP_VERSION, "settings": {k: v for k, v in ctx.settings.items() if k != "protectedPaths"}, "credential": auth_summary(ctx), "publicKey": key, "environment": environment(ctx), "history": history, "recovery": recovery, "dataDir": str(ctx.root), "defaultReceiveDir": str(receive_dir), "localLoginAvailable": (Path.home() / ".modelscope/credentials/git_token").is_file(), "deferredRecovery": readonly, "engineBuild": "20261126-self-update", "signatureVerification": False}


def clear_token(ctx, args):
    ctx.store.delete("auth")
    return auth_summary(ctx)


def dispatch(ctx, command, args):
    if command.startswith("api_"):
        from agent_api import api_start, api_status, api_stop, api_token, api_rotate_token
        controls = {"api_start": api_start, "api_status": api_status, "api_stop": api_stop,
                    "api_token": api_token, "api_rotate_token": api_rotate_token}
        if command not in controls:
            raise ValueError("未知 API 管理操作。")
        return controls[command](ctx, args)
    if ctx.fixed_repo_id and command in REPOSITORY_COMMANDS:
        requested = args.get("repoId")
        if requested and requested != ctx.fixed_repo_id:
            raise ValueError(f"仓库已固定为 {ctx.fixed_repo_id}。")
        args = {**args, "repoId": ctx.fixed_repo_id}
    commands = {
        "bootstrap": bootstrap, "save_settings": lambda c, a: c.save_settings(a),
        "save_token": save_token, "import_token": import_token, "use_local_token": use_local_token,
        "clear_token": clear_token, "export_public": export_public, "import_public": import_public,
        "backup_signing": backup_signing, "import_signing": import_signing,
        "scan": scan, "pack": pack, "connection": connection, "publish": publish,
        "release_versions": release_versions,
        "pack_and_publish": pack_and_publish,
        "repair_publication": repair_publication,
        "self_update_check": check_update, "self_update_download": download_self_update,
        "self_update_defer": defer_update, "self_update_install": start_install,
        "verify_package": verify_package, "test_update": test_update,
        "history": history, "download_update": download_update, "export_record": export_record,
        "receiver_check": receiving_plan, "receive": receive, "offline_apply": offline_apply,
        "preview_withdrawal": preview_withdrawal, "withdraw_official": withdraw_official,
        "recover": lambda c, a: recover(c, a.get("targetPath")),
    }
    if command not in commands:
        raise ValueError("未知操作。")
    return commands[command](ctx, args)


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ctx = None
    try:
        request = json.loads(sys.stdin.buffer.readline(16 * 1024 * 1024).decode("utf-8"))
        ctx = Context(request["appDataPath"], request.get("cancelPath"), fixed_repo_id=FIXED_REPO_ID)
        ctx.parent_pid = request.get("parentPid")
        if request["command"].startswith("api_"):
            result = dispatch(ctx, request["command"], request.get("args", {}))
        else:
            try:
                with operation_lock(ctx.root):
                    if ctx.settings.get("repoId") != FIXED_REPO_ID:
                        ctx.save_settings({"repoId": FIXED_REPO_ID})
                    result = dispatch(ctx, request["command"], request.get("args", {}))
            except OperationBusy:
                if request["command"] != "bootstrap":
                    raise
                result = bootstrap(ctx, request.get("args", {}), readonly=True)
        # 启动 HTTP 服务前释放操作锁，避免服务与桌面初始化互相等待。
        if request["command"] == "bootstrap" and request.get("args", {}).get("startAgentAPI") is True:
            from agent_api import autostart_api
            result.update(autostart_api(ctx))
        ctx.emit_callback({"type": "result", "value": result})
    except Cancelled as error:
        print(json.dumps({"type": "error", "cancelled": True, "message": str(error)}, ensure_ascii=False), flush=True)
        return 2
    except Exception as error:
        message = ctx.redact(str(error)) if ctx else "无法初始化处理引擎，请检查工作目录和请求格式。"
        print(json.dumps({"type": "error", "message": message}, ensure_ascii=False), flush=True)
        return 1
    return 0


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--install-self-update":
        from self_update import install_session
        sys.exit(install_session(sys.argv[2]))
    if len(sys.argv) > 1:
        from agent_api import cli
        if hasattr(sys.stdout, "reconfigure"):
            sys.stdout.reconfigure(encoding="utf-8")
        sys.exit(cli(sys.argv[1:]))
    sys.exit(main())
