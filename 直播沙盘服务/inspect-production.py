"""只读检查现有直播服务，凭据从本机服务器文档读取。"""

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "服务端源码"))
from deploy_mirror_admin import connect, run

client = connect(ROOT / "DOC" / "服务器.md")
try:
    print(run(client, "systemctl is-active ee2x-live-isolated.service"), end="")
    print(run(client, "systemctl cat ee2x-live-isolated.service | grep -E '^(WorkingDirectory|ExecStart|EnvironmentFile|User)='"), end="")
    print(run(client, "find /www/APP/ee2-live -maxdepth 2 -type f -printf '%P %s bytes\\n' | sort | head -45"), end="")
    print(run(client, "node --version; test -f /var/lib/ee2x-live/frames.sqlite && echo 'database exists'"), end="")
finally:
    client.close()
