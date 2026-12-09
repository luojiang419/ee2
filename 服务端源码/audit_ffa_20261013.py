"""只读核对线上混战收包；仅保存比赛字段，排除认证信息。"""
import hashlib
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '临时验收/20261013-自由混战积分'
DB = '/www/APP/yuanhang-data/users.db'

def main():
    OUT.mkdir(parents=True, exist_ok=True)
    client = connect(ROOT / 'DOC/服务器.md')
    def query(sql):
        return json.loads(run(client, 'sqlite3 -readonly -json -cmd ".timeout 5000" ' + shlex.quote(DB) + ' ' + shlex.quote(sql)) or '[]')
    try:
        result = {'health': run(client, 'systemctl is-active ee2x-user-admin.service')}
        result['matches'] = query("SELECT match_fingerprint,observed_at,duration_seconds,verification_status,score_error,ranking_mode,scored_at FROM probe_matches WHERE ranking_mode='free_for_all' OR verification_status LIKE 'ffa_%' ORDER BY observed_at DESC LIMIT 20")
        result['recent'] = query("SELECT observed_at,duration_seconds,verification_status,ranking_mode FROM probe_matches ORDER BY observed_at DESC LIMIT 12")
        result['settlements'] = query('SELECT fingerprint,status,reason,updated_at FROM ffa_settlements ORDER BY updated_at DESC LIMIT 20')
        result['ledgerCount'] = query('SELECT COUNT(*) n FROM ffa_transactions')
        fields = ('probeSchemaVersion','durationSeconds','observedAt','players','initialParticipants','teamOutcomes','outcomeSource','probe','finalPlacements','placements','placementSource')
        for match in result['matches'][:8]:
            fp = "'" + match['match_fingerprint'].replace("'", "''") + "'"
            rows = query(f'SELECT raw_payload FROM probe_matches WHERE match_fingerprint={fp}')
            raw = json.loads(rows[0]['raw_payload'])
            match['payload'] = {k: raw[k] for k in fields if k in raw}
            match['payloadKeys'] = list(raw)
            match['participants'] = query(f'SELECT slot,game_name,resolved_user_id,team_id,initial_team_id,defeated,identity_status,presence_status,stats_json FROM probe_match_participants WHERE match_fingerprint={fp}')
            match['events'] = query(f'SELECT submitted_by_user_id,local_slot,received_at,payload_json FROM probe_match_submission_events WHERE match_fingerprint={fp} ORDER BY received_at LIMIT 20')
            for event in match['events']:
                raw = json.loads(event.pop('payload_json'))
                event['payload'] = {k:raw[k] for k in fields if k in raw}
        for name in ('identity-routes.js','ffa-rating.cjs'):
            with client.open_sftp() as sftp:
                with sftp.open('/opt/ee2x/ee2x_user-admin/'+name,'rb') as stream:
                    data=stream.read()
            (OUT/(name+'.before')).write_bytes(data)
            result[name]={'sha256':hashlib.sha256(data).hexdigest(),'matchesLocal':data==(ROOT/'服务端源码/user-admin'/name).read_bytes()}
        (OUT/'audit-before.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in result.items() if k!='matches'},ensure_ascii=False,indent=2))
        print(json.dumps([{k:v for k,v in m.items() if k not in ('payload','events','participants')} for m in result['matches']],ensure_ascii=False,indent=2))
    finally:
        client.close()

if __name__ == '__main__':
    main()
