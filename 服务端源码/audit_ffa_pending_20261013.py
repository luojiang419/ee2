"""只读解释历史待确认的具体缺口。"""
import json,shlex
from deploy_mirror_admin import connect,run
from audit_ffa_20261013 import ROOT,OUT
SCRIPT=r'''
import sqlite3,json
db=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True);db.row_factory=sqlite3.Row
result=[]
for m in db.execute("SELECT match_fingerprint FROM probe_matches WHERE verification_status='ffa_pending' ORDER BY observed_at DESC"):
    fp=m[0]
    rows=[dict(r) for r in db.execute('SELECT p.slot,p.game_name,p.resolved_user_id,p.identity_status,p.initial_team_id,p.lease_id,r.team_id,r.is_observer,l.status lease_status,l.local_slot,l.game_exe_hash,s.round_id,s.room_fingerprint FROM probe_match_participants p LEFT JOIN probe_match_roster r ON r.match_fingerprint=p.match_fingerprint AND r.slot=p.slot LEFT JOIN game_identity_leases l ON l.lease_id=p.lease_id LEFT JOIN live_match_streams s ON s.lease_id=p.lease_id WHERE p.match_fingerprint=?',(fp,))]
    result.append({'fingerprint':fp,'rows':rows})
print(json.dumps(result,ensure_ascii=False))
'''
if __name__=='__main__':
    c=connect(ROOT/'DOC/服务器.md')
    try:
        result=json.loads(run(c,'python3 -c '+shlex.quote(SCRIPT)))
        (OUT/'pending-audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps(result,ensure_ascii=False,indent=2))
    finally:c.close()
