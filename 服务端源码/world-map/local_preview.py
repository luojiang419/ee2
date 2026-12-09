"""仅本地运行；通过既有 SSH 凭据只读查询当前在线玩家，不上传或改动服务器。"""
from pathlib import Path
import json
import os
import sys
import threading
import time

ROOT = Path(os.environ.get('EE2X_WORKSPACE_ROOT', Path(__file__).resolve().parents[2]))
os.environ.setdefault('WORLD_MAP_STATE', str(ROOT / '临时验收/20261113-在线世界地图/local-state'))
os.environ.setdefault('WORLD_MAP_HOST', '127.0.0.1')
os.environ.setdefault('WORLD_MAP_PORT', '4013')
sys.path.insert(0, str(ROOT / '服务端源码'))
from deploy_mirror_admin import connect, run
import server

QUERY = """python3 - <<'PY'
import json,sqlite3
from datetime import datetime,timedelta,timezone
c=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True,timeout=3)
c.execute('PRAGMA query_only=ON');c.row_factory=sqlite3.Row
cutoff=(datetime.now(timezone.utc)-timedelta(seconds=300)).isoformat(timespec='milliseconds').replace('+00:00','Z')
rows=[dict(r) for r in c.execute('SELECT id,username,ip,launcher_status,last_seen,avatar,rank_tier,combat_power,rank_wins,rank_losses FROM users WHERE is_online=1 AND last_seen>? ORDER BY id',(cutoff,))]
c.close();print(json.dumps(rows))
PY"""


class RemoteOnline:
    def __init__(self):
        self.client = None
        self.lock = threading.Lock()
        self.at, self.rows = 0, []

    def __call__(self, *_args, **_kwargs):
        with self.lock:
            if time.monotonic()-self.at < 3:
                return self.rows
            try:
                if not self.client or not self.client.get_transport() or not self.client.get_transport().is_active():
                    self.client = connect(ROOT / 'DOC/服务器.md')
                self.rows = json.loads(run(self.client, QUERY, 15))
                self.at = time.monotonic()
                return self.rows
            except Exception:
                if self.client:
                    self.client.close()
                self.client = None
                raise OSError('在线数据只读连接暂不可用') from None


if __name__ == '__main__':
    server.online_users = RemoteOnline()
    print('本地测试地址：http://127.0.0.1:' + os.environ['WORLD_MAP_PORT'] + '/world-map/', flush=True)
    server.main()
