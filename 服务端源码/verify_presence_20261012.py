"""只读回读修复后的真实客户端记录及公网同源接口。"""
import json
import shlex
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '临时验收/20261012-大厅战报积分修复'
DB = '/www/APP/yuanhang-data/users.db'
DIAG = '/www/APP/yuanhang-data/diagnostic-events.db'
IDS = '5,82,176,468,678'


def main():
    client = connect(ROOT / 'DOC/服务器.md')
    result = {'checkedAt': datetime.now(timezone.utc).isoformat()}
    def query(sql, db=DB):
        return json.loads(run(client, 'sqlite3 -readonly -json -cmd ".timeout 5000" ' + shlex.quote(db) + ' ' + shlex.quote(sql)) or '[]')
    try:
        result['health'] = run(client, 'systemctl show ee2x-user-admin.service -p ActiveState -p NRestarts')
        result['leases'] = query(f"SELECT user_id,game_name,local_slot,status,issued_at,confirmed_at,closed_at,exe_hash,game_exe_hash FROM game_identity_leases WHERE user_id IN ({IDS}) AND issued_at=(SELECT MAX(g.issued_at) FROM game_identity_leases g WHERE g.user_id=game_identity_leases.user_id) ORDER BY user_id")
        result['diagnostics'] = query(f"SELECT created_at,user_id,category,action,outcome,details_json FROM diagnostic_events WHERE user_id IN ({IDS}) AND created_at >= '2026-10-12T10:30:00' ORDER BY id DESC LIMIT 40", DIAG)
        result['tail678'] = query("SELECT created_at,category,action,outcome,details_json FROM diagnostic_events WHERE user_id=678 ORDER BY id DESC LIMIT 8", DIAG)
        result['dailyRejects'] = query(f"SELECT user_id,action,outcome,json_extract(details_json,'$.responseCode') code,COUNT(*) count,MAX(created_at) latest FROM diagnostic_events WHERE user_id IN ({IDS}) AND created_at >= '2026-10-12' GROUP BY user_id,action,outcome,code", DIAG)
        result['matches'] = query("SELECT observed_at,duration_seconds,verification_status,scored_at FROM probe_matches ORDER BY observed_at DESC LIMIT 8")
        result['ledger'] = query("SELECT user_id,result,points_change,created_at FROM rating_transactions WHERE created_at >= '2026-10-12' ORDER BY id DESC LIMIT 12")
        for port in (3001, 4002):
            for name, route in [('online', '/api/user/online/list'), ('live', '/api/live-match/sessions')]:
                data = json.loads(run(client, f'curl -fsS --max-time 15 http://127.0.0.1:{port}{route}'))
                result[f'{port}-{name}'] = data
        for port in (3001, 4002):
            with urllib.request.urlopen(f'http://115.231.35.105:{port}/api/live-match/sessions', timeout=15) as response:
                result[f'public-{port}-live'] = json.load(response)
        playing_ids = [row['id'] for row in result['3001-online'] if row.get('launcher_status') == '游戏中']
        result['playingEvidence'] = []
        for user_id in playing_ids:
            account = next(row for row in result['3001-online'] if row['id'] == user_id)
            result['playingEvidence'].append({
                'userId': user_id, 'username': account['username'],
                'streams': query(f"SELECT s.game_seconds,s.observed_at,s.received_at,s.closed_at,g.status,g.expires_at,g.local_slot,g.game_name FROM live_match_streams s JOIN game_identity_leases g ON g.lease_id=s.lease_id WHERE s.reporter_user_id={user_id} ORDER BY s.observed_at DESC LIMIT 3"),
                'events': query(f"SELECT created_at,category,action,outcome,details_json FROM diagnostic_events WHERE user_id={user_id} ORDER BY id DESC LIMIT 5", DIAG)
            })
        stamp = datetime.now(timezone.utc).strftime('%H%M%S')
        (OUT / f'verification-{stamp}.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        summary = {key: result[key] for key in ['checkedAt', 'health', 'playingEvidence', 'ledger']}
        summary['recentEvents'] = [{k: row[k] for k in ['created_at', 'user_id', 'action', 'outcome']}
            for row in result['diagnostics'] if row['created_at'] >= '2026-10-12T10:35:11']
        for port in (3001, 4002):
            summary[f'public-{port}'] = [{'seconds': s['gameSeconds'], 'stale': s['stale'],
                'players': [{'name': p['name'], 'account': p['accountName'], 'identity': p['identityStatus']} for p in s['players']]}
                for s in result[f'public-{port}-live']['sessions']]
        print(json.dumps(summary, ensure_ascii=False, indent=2))
    finally:
        client.close()


if __name__ == '__main__':
    main()
