"""Read-only production verification after the 2026-09-27 correction."""
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
DB = '/www/APP/yuanhang-data/users.db'
PREFIXES = ('d1c404106985', '92279d9e5705', '65ab8f84cca8', '7e7fb25a3fcb')
USERS = (2, 4, 10, 82, 128, 478)

def query(client, sql):
    return json.loads(run(client, f"sqlite3 -readonly -json {shlex.quote(DB)} {shlex.quote(sql)}") or '[]')

def main():
    client = connect(ROOT / 'DOC/服务器.md')
    try:
        print('service', run(client, 'systemctl is-active ee2x-user-admin.service').strip())
        print('source_hash', run(client, 'sha256sum /opt/ee2x/ee2x_user-admin/identity-routes.js').split()[0])
        print('integrity', run(client, f'sqlite3 -readonly {DB} "PRAGMA integrity_check"').strip())
        print('matches', json.dumps(query(client, "SELECT substr(match_fingerprint,1,12) fp,verification_status,score_error FROM probe_matches WHERE observed_at BETWEEN '2026-09-27T14:36:00' AND '2026-09-27T14:39:00' ORDER BY observed_at"), ensure_ascii=False))
        print('users', json.dumps(query(client, f"SELECT id,combat_power,rank_wins,rank_losses FROM users WHERE id IN ({','.join(map(str, USERS))}) ORDER BY id"), ensure_ascii=False))
        print('corrections', json.dumps(query(client, "SELECT substr(duplicate_fingerprint,1,12) fp, COUNT(*) count,SUM(points_change) points FROM rating_corrections WHERE reason='same_room_long_match_duplicate' GROUP BY duplicate_fingerprint"), ensure_ascii=False))
        with client.open_sftp() as sftp:
            with sftp.open('/opt/ee2x/ee2x_user-admin/data/history.json', 'r') as stream:
                history = json.loads(stream.read().decode('utf-8'))
        reports = [item for item in history.get('matches', []) if str(item.get('matchFingerprint','')).startswith(PREFIXES)]
        print('global_reports', json.dumps([item.get('matchFingerprint', '')[:12] for item in reports]))
        for user_id in USERS:
            profile = json.loads(run(client, f'curl -fsS http://127.0.0.1:3001/api/players/{user_id}/profile'))
            matches = [item for item in profile.get('matches', []) if str(item.get('fingerprint','')).startswith(PREFIXES)]
            print('profile', user_id, 'matched_reports', len(matches), 'fingerprints', [item.get('fingerprint','')[:12] for item in matches])
    finally:
        client.close()

if __name__ == '__main__':
    main()
