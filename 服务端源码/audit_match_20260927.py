"""Read-only audit of the 2026-09-27 22:38 CST repeated settlement."""
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
DB = '/www/APP/yuanhang-data/users.db'

def query(client, sql):
    return json.loads(run(client, f"sqlite3 -readonly -json -cmd '.timeout 5000' {shlex.quote(DB)} {shlex.quote(sql)}") or '[]')

def main():
    client = connect(ROOT / 'DOC' / '服务器.md')
    try:
        print('service', run(client, 'systemctl is-active ee2x-user-admin.service').strip())
        print('source_hash', run(client, 'sha256sum /opt/ee2x/ee2x_user-admin/identity-routes.js').split()[0])
        matches = query(client, """SELECT match_fingerprint, observed_at, duration_seconds, verification_status,
          scored_at, match_id, json_extract(raw_payload,'$.matchEvidence.room.rooms[0].id') room_id,
          json_extract(raw_payload,'$.leaseId') lease_id FROM probe_matches
          WHERE observed_at >= '2026-09-27T14:25:00' AND observed_at < '2026-09-27T14:45:00'
          ORDER BY observed_at""")
        for match in matches:
            fp = match['match_fingerprint']
            payload = json.loads(query(client, f"SELECT raw_payload FROM probe_matches WHERE match_fingerprint='{fp}'")[0]['raw_payload'])
            match['initialParticipants'] = payload.get('initialParticipants')
            match['players'] = [{k: p.get(k) for k in ('playerId','gameName','teamId','defeated','isComputer','isObserver')} for p in payload.get('players', [])]
            match['gameInstance'] = payload.get('gameInstance')
            match['submissions'] = query(client, f"SELECT submitted_by_user_id,local_slot,created_at FROM probe_match_submissions WHERE match_fingerprint='{fp}'")
            match['transactions'] = query(client, f"SELECT user_id,result,points_change,points_after,created_at FROM rating_transactions WHERE match_fingerprint='{fp}'")
        print(json.dumps(matches, ensure_ascii=False, indent=2))
    finally:
        client.close()

if __name__ == '__main__':
    main()
