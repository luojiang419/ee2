"""启动器专用接收入口：无发布操作、Token或签名私钥依赖。"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from receiving import receive, receiving_plan, recover
from runtime import (Cancelled, Context, directory, operation_lock, safe_join,
                     validate_public_key, validate_repo)


class NoCredentials:
    def get(self, name):
        raise ValueError("游戏更新接收端不读取任何发布凭据。")

    set = delete = get


def dispatch(ctx, command, args):
    if command not in ("check", "receive", "recover"):
        raise ValueError("启动器接收端不支持此操作。")
    validate_repo(args["repoId"])
    validate_public_key(args["trustedPublicKey"])
    # 信任仅来自宿主显式配置，不能由历史settings或远端声明替换。
    ctx.settings["trustedPublicKey"] = args["trustedPublicKey"]
    target = directory(args["targetPath"])
    pending = recover(ctx, target)
    if any(item["status"] == "需要处理" for item in pending):
        raise ValueError("更新事务尚未恢复，禁止启动或继续更新：" + str(pending))
    if command == "recover":
        return {"recovery": pending}
    if command == "check":
        return receiving_plan(ctx, args)
    result = receive(ctx, args)
    # 成功后仅回收本次已完成版本的两类下载文件；失败保留断点和恢复现场。
    for version in result["appliedVersions"]:
        folder = safe_join(ctx.root / "downloads" / args["repoId"].replace("/", "__"), version)
        for name in ("manifest.json", "game-update.zip"):
            path = safe_join(folder, name)
            path.unlink(missing_ok=True)
        try:
            folder.rmdir()
        except OSError:
            pass
    return result


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    ctx = None
    try:
        request = json.loads(sys.stdin.buffer.readline(1024 * 1024).decode("utf-8"))
        ctx = Context(request["appDataPath"], store=NoCredentials())
        ctx.parent_pid = request.get("parentPid")
        with operation_lock(ctx.root):
            result = dispatch(ctx, request["command"], request["args"])
        ctx.emit_callback({"type": "result", "value": result})
    except Exception as error:
        message = ctx.redact(str(error)) if ctx else "无法初始化游戏更新接收引擎。"
        print(json.dumps({"type": "error", "message": message, "cancelled": isinstance(error, Cancelled)}, ensure_ascii=False), flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
