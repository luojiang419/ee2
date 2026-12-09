"""只读核对头像与连续对局的身份错配，排除密码与令牌。"""
import json
import shlex
from datetime import datetime, timezone
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '临时验收/20261012-大厅战报积分修复'
DB = '/www/APP/yuanhang-data/users.db'
DIAG = '/www/APP/yuanhang-data/diagnostic-events.db'


def main():
    client = connect(ROOT / 'DOC/服务器.md')
    result = {'checkedAt': datetime.now(timezone.utc).isoformat()}
    def query(sql, database=DB):
        return json.loads(run(client, 'sqlite3 -readonly -json ' + shlex.quote(database) + ' ' + shlex.quote(sql)) or '[]')
    try:
        result['users'] = query("SELECT id,username,avatar,launcher_status,last_seen,combat_power FROM users WHERE id IN (5,176)")
        result['names'] = query("SELECT user_id,name,normalized_name,is_current,verified_by,last_seen_at FROM user_name_history WHERE user_id IN (5,176) AND name_type='game' ORDER BY last_seen_at DESC")
        result['leases'] = query("SELECT lease_id,user_id,device_id,local_game_pid,game_name,normalized_game_name,game_exe_hash,local_slot,status,issued_at,confirmed_at,closed_at FROM game_identity_leases WHERE user_id IN (5,176) AND issued_at >= '2026-10-12' ORDER BY issued_at DESC LIMIT 35")
        result['streams'] = query("SELECT s.room_fingerprint,s.lease_id,s.reporter_user_id,s.game_seconds,s.received_at,s.closed_at,s.players_json FROM live_match_streams s WHERE s.reporter_user_id IN (5,176) AND s.observed_at >= '2026-10-12' ORDER BY s.observed_at DESC")
        result['events'] = query("SELECT created_at,user_id,category,action,outcome,details_json FROM diagnostic_events WHERE user_id IN (5,176) AND created_at >= '2026-10-12T10:48:00' ORDER BY id DESC LIMIT 55", DIAG)
        (OUT / 'avatar-identity-before.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps({key: result[key] for key in ('checkedAt','users','names','streams')}, ensure_ascii=False, indent=2))
    finally:
        client.close()


if __name__ == '__main__':
    main()
