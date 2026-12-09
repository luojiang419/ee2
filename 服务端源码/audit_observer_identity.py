"""只读检查生产源码及观战者的历史身份依据，不输出登录凭证。"""
import hashlib
import json
from pathlib import Path

from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
REMOTE = '/opt/ee2x/ee2x_user-admin'


def main():
    client = connect(ROOT / 'DOC/服务器.md')
    try:
        with client.open_sftp() as sftp:
            with sftp.open(REMOTE + '/identity-routes.js', 'rb') as source:
                remote = source.read()
        local = (ROOT / '服务端源码/user-admin/identity-routes.js').read_bytes()
        output = ROOT / '临时验收/20261001-观战身份恢复'
        output.mkdir(parents=True, exist_ok=True)
        (output / 'identity-routes.before.js').write_bytes(remote)
        print(json.dumps({'productionSha256': hashlib.sha256(remote).hexdigest(),
                          'localSha256': hashlib.sha256(local).hexdigest(), 'same': remote == local}))
        sql = """
        SELECT p.match_fingerprint, p.slot, p.game_name, p.resolved_user_id,
          m.observed_at, m.duration_seconds,
          (SELECT group_concat(s.submitted_by_user_id || ':' || s.lease_id)
            FROM probe_match_submissions s WHERE s.match_fingerprint=p.match_fingerprint
              AND s.local_slot=p.slot) AS direct_claims,
          (SELECT group_concat(l.user_id || ':' || l.lease_id)
            FROM game_identity_leases l WHERE l.normalized_game_name=p.normalized_game_name
              AND l.local_slot=p.slot AND l.status IN ('confirmed','closed')
              AND datetime(l.issued_at)<=datetime(m.observed_at)
              AND datetime(l.expires_at,'+10 minutes')>=datetime(m.observed_at)) AS slot_leases
        FROM probe_match_participants p JOIN probe_matches m USING(match_fingerprint)
        WHERE p.identity_status='observer' AND m.finalized_at IS NOT NULL
        ORDER BY m.observed_at;
        """
        import shlex
        rows = json.loads(run(client, f'sqlite3 -json {REMOTE}/users.db {shlex.quote(sql)}') or '[]')
        (output / 'historical-evidence.json').write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    finally:
        client.close()


if __name__ == '__main__':
    main()
