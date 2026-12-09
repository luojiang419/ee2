#!/usr/bin/env python3
"""执行一次不提交生产数据的镜像恢复通道端到端验证。"""

from __future__ import annotations

import json
import re
from pathlib import Path

import paramiko


WORKSPACE = Path(__file__).resolve().parents[1]
BACKUP_PATTERN = re.compile(r"^data-\d{8}T\d{6}Z-[0-9a-f]{8}$")


def connect() -> paramiko.SSHClient:
    values = [
        line.split("：", 1)[1].strip()
        for line in (WORKSPACE / "DOC" / "本地镜像服务器.md")
        .read_text(encoding="utf-8-sig")
        .splitlines()
        if "：" in line
    ]
    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(values[0], port=int(values[3]), username=values[1], password=values[2], timeout=15)
    return client


def run(client: paramiko.SSHClient, command: str, timeout: int = 180) -> str:
    _, stdout, stderr = client.exec_command(command, timeout=timeout)
    output = stdout.read().decode("utf-8", "replace")
    error = stderr.read().decode("utf-8", "replace")
    status = stdout.channel.recv_exit_status()
    if status != 0:
        raise RuntimeError(f"命令失败 exit={status}: {command}\n{error.strip()}\n{output.strip()}")
    return output


def main() -> None:
    client = connect()
    try:
        channel_command = (
            "ssh -i /etc/ee2x-mirror/channel_key -o BatchMode=yes "
            "-o IdentitiesOnly=yes -o StrictHostKeyChecking=yes "
            "-o UserKnownHostsFile=/etc/ee2x-mirror/known_hosts "
            "root@115.231.35.105 status"
        )
        initial_status = json.loads(run(client, channel_command))
        for restore_id in initial_status.get("active_restores", []):
            if not re.fullmatch(r"restore-\d{8}T\d{6}Z-[0-9a-f]{8}", str(restore_id)):
                raise RuntimeError(f"云端返回非法 restore_id：{restore_id}")
            run(
                client,
                "/usr/bin/python3 /opt/ee2x-mirror-admin/restore.py "
                f"--abort-id '{restore_id}'",
            )
        backup_name = run(
            client,
            "find /var/backups/ee2x-mirror -mindepth 1 -maxdepth 1 -type d "
            "-name 'data-*' -printf '%f\n' | sort -r | head -n 1",
        ).strip()
        if not BACKUP_PATTERN.fullmatch(backup_name):
            raise RuntimeError("没有可验证的增量恢复点")
        unit = f"ee2x-mirror-restore-check@{backup_name}.service"
        run(client, f"systemctl reset-failed '{unit}' 2>/dev/null || true")
        try:
            run(client, f"systemctl start '{unit}'", timeout=1800)
        except Exception:
            print(
                run(
                    client,
                    f"journalctl -u '{unit}' -n 120 --no-pager",
                )
            )
            raise
        state = json.loads(run(client, "cat /var/lib/ee2x-mirror/state.json"))
        if state.get("status") != "success" or state.get("operation") != "restore-check":
            raise RuntimeError(f"预恢复验证未成功：{state}")
        exporter_status = json.loads(run(client, channel_command))
        if exporter_status.get("active_restores"):
            raise RuntimeError(f"预恢复验证后仍残留云端暂存：{exporter_status}")
        print(
            json.dumps(
                {
                    "ok": True,
                    "backup": backup_name,
                    "unit": unit,
                    "state": state,
                    "cloud_channel": exporter_status,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
    finally:
        client.close()


if __name__ == "__main__":
    main()
