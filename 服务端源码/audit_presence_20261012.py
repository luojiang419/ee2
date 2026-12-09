"""只读排查大厅、身份及战报；不输出令牌、密码或完整原始载荷。"""
import hashlib
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '临时验收/20261012-大厅战报积分修复'
DB = '/www/APP/yuanhang-data/users.db'
DIAG = '/www/APP/yuanhang-data/diagnostic-events.db'


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    client = connect(ROOT / 'DOC/服务器.md')
    result = {}
    def query(sql, db=DB):
        return json.loads(run(client, 'sqlite3 -readonly -json -cmd ".timeout 5000" ' + shlex.quote(db) + ' ' + shlex.quote(sql)) or '[]')
    try:
        result['health'] = run(client, 'systemctl show ee2x-user-admin.service -p ActiveState -p NRestarts -p ActiveEnterTimestamp')
        for port in (3001, 4002):
            for name, route in [('online', '/api/user/online/list'), ('live', '/api/live-match/sessions')]:
                data = json.loads(run(client, f'curl -fsS --max-time 15 http://127.0.0.1:{port}{route}'))
                result[f'{port}-{name}'] = data
        result['tables'] = query("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE '%lobby%' OR name LIKE '%probe%' OR name LIKE '%rating%')")
        result['users'] = query("SELECT id,username,last_seen,launcher_version FROM users WHERE username IN ('大尾巴雕','大元帅','土豆','JGHJG','Triumph')")
        ids = ','.join(str(row['id']) for row in result['users']) or '0'
        result['leases'] = query(f"SELECT user_id,game_name,local_slot,game_pid,status,issued_at,expires_at,confirmed_at,closed_at FROM game_identity_leases WHERE user_id IN ({ids}) AND issued_at >= '2026-10-11' ORDER BY issued_at DESC LIMIT 40")
        result['streams'] = query(f"SELECT reporter_user_id,sequence,game_seconds,observed_at,received_at,closed_at FROM live_match_streams WHERE reporter_user_id IN ({ids}) ORDER BY received_at DESC LIMIT 15")
        result['matches'] = query("SELECT observed_at,duration_seconds,verification_status,scored_at FROM probe_matches ORDER BY observed_at DESC LIMIT 15")
        result['diagnostics'] = query(f"SELECT created_at,user_id,category,action,outcome,details_json FROM diagnostic_events WHERE user_id IN ({ids}) AND created_at >= '2026-10-12' ORDER BY id DESC LIMIT 75", DIAG)
        for name in ('identity-routes.js', 'server.js'):
            with client.open_sftp() as sftp:
                with sftp.open('/opt/ee2x/ee2x_user-admin/' + name, 'rb') as stream:
                    data = stream.read()
            (OUT / (name + '.before')).write_bytes(data)
            result[name + '-matches-local'] = data == (ROOT / '服务端源码/user-admin' / name).read_bytes()
            result[name + '-sha256'] = hashlib.sha256(data).hexdigest()
        (OUT / 'audit-before.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        client.close()


if __name__ == '__main__':
    main()
