"""仅依赖 Python 标准库的智能体 API 客户端；密钥从环境变量读取。"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import time
import uuid
from urllib.error import HTTPError
from urllib.request import ProxyHandler, Request, build_opener


class WorkshopAPI:
    @classmethod
    def ensure_service(cls, engine_path, data_dir, *, port=None):
        """无头启动或复用本机服务，密钥仅捕获到内存，不打开GUI。"""
        engine, data = Path(engine_path), Path(data_dir)
        if not engine.is_absolute() or not engine.is_file() or not data.is_absolute():
            raise ValueError("engine_path 应是有效的引擎绝对路径，data_dir 应是资料目录绝对路径。")
        command = [str(engine), "--api-start", "--data-dir", str(data), "--show-token"]
        if port is not None:
            command += ["--port", str(port)]
        result = subprocess.run(command, capture_output=True, timeout=30,
                                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
        try:
            info = json.loads(result.stdout.decode("utf-8"))
        except (ValueError, UnicodeError):
            raise RuntimeError("无法读取引擎启动结果，请确认使用支持智能体 API 的新版引擎。") from None
        if result.returncode or not info.get("running"):
            raise RuntimeError(info.get("error", {}).get("message", "API 启动失败。"))
        api = cls(info["baseUrl"], info["token"])
        api.request("GET", "/v1/health")
        return api

    def __init__(self, base_url=None, token=None):
        self.base_url = (base_url or os.environ.get("EE2X_STUDIO_API_URL", "http://127.0.0.1:1439")).rstrip("/")
        self.token = token or os.environ.get("EE2X_STUDIO_API_TOKEN", "")
        if not self.token:
            raise ValueError("请先设置 EE2X_STUDIO_API_TOKEN。")
        self.http = build_opener(ProxyHandler({}))

    def request(self, method, path, body=None, key=None):
        headers = {"Authorization": "Bearer " + self.token, "Content-Type": "application/json"}
        if key:
            headers["Idempotency-Key"] = key
        request = Request(self.base_url + path, data=json.dumps(body or {}).encode("utf-8") if method == "POST" else None,
                          headers=headers, method=method)
        try:
            with self.http.open(request, timeout=15) as response:
                return json.load(response)
        except HTTPError as error:
            value = json.loads(error.read())
            raise RuntimeError(f'HTTP {error.code}: {value["error"]["message"]}') from None

    def submit(self, command, args=None, key=None):
        # 如需重试同一次发布，调用方必须保存并传回同一个 key，不能生成新键重放。
        return self.request("POST", "/v1/jobs", {"command": command, "args": args or {}}, key=key or uuid.uuid4().hex)

    def wait(self, job_id, *, timeout=3600, interval=1):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            job = self.request("GET", "/v1/jobs/" + job_id)
            if job["status"] in ("succeeded", "failed", "cancelled", "interrupted"):
                if job["status"] != "succeeded":
                    raise RuntimeError(json.dumps({"id": job_id, "status": job["status"], "error": job["error"]}, ensure_ascii=False))
                return job["result"]
            time.sleep(interval)
        raise TimeoutError(f"等待超时，任务可能仍在运行；请查询 {job_id}，不要直接重复提交。")


def main():
    parser = argparse.ArgumentParser(description="调用远航更新工坊智能体 API")
    parser.add_argument("command", nargs="?", help="命令名，或 health / commands / jobs / status / cancel")
    parser.add_argument("--args-file", help="UTF-8 参数 JSON 文件；不要把密钥写进命令行")
    parser.add_argument("--job-id")
    parser.add_argument("--key", help="重试时使用原 Idempotency-Key")
    parser.add_argument("--wait", action="store_true")
    parser.add_argument("--engine", help="无头模式：自动拉起服务的 studio-engine.exe 绝对路径")
    parser.add_argument("--data-dir", help="无头模式：与工坊共用的资料目录绝对路径")
    parser.add_argument("--port", type=int, help="无头模式端口；省略则沿用上次端口")
    args = parser.parse_args()
    engine = args.engine or os.environ.get("EE2X_STUDIO_ENGINE")
    data_dir = args.data_dir or os.environ.get("EE2X_STUDIO_DATA_DIR")
    if engine:
        if not data_dir:
            parser.error("无头模式需要 --data-dir 或 EE2X_STUDIO_DATA_DIR")
        api = WorkshopAPI.ensure_service(engine, data_dir, port=args.port)
    else:
        api = WorkshopAPI()
    if args.command in ("health", "commands", "jobs"):
        result = api.request("GET", "/v1/" + args.command)
    elif args.command in ("status", "cancel"):
        if not args.job_id:
            parser.error("status/cancel 需要 --job-id")
        result = api.request("POST" if args.command == "cancel" else "GET",
                             "/v1/jobs/" + args.job_id + ("/cancel" if args.command == "cancel" else ""))
    else:
        if not args.command:
            parser.error("请指定命令")
        payload = {}
        if args.args_file:
            with open(args.args_file, encoding="utf-8-sig") as source:
                payload = json.load(source)
        key = args.key or uuid.uuid4().hex
        job = api.submit(args.command, payload, key=key)
        # 先输出任务 ID 和幂等键，再等待；终端断开后可继续查找同一个任务。
        print(json.dumps({"jobId": job["id"], "idempotencyKey": key}, ensure_ascii=False), flush=True)
        result = api.wait(job["id"]) if args.wait else job
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
