"""核验真实账本、个人逐局积分与两个公开入口。"""
import concurrent.futures
import hashlib
import json
import shlex
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, 'G:/EE2XYH/服务端源码')
from deploy_mirror_admin import connect, run
ROOT=Path('G:/EE2XYH');OUT=ROOT/'临时验收/20261110-最近对局积分'

def main():
    sys.stdout.reconfigure(encoding='utf-8')
    receipt=json.loads((OUT/'production-repair.json').read_text())
    receipt+=json.loads((OUT/'older/production-repair.json').read_text())
    c=connect(ROOT/'DOC/服务器.md')
    try:
        script=r'''
import sqlite3,json,hashlib
c=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True);c.row_factory=sqlite3.Row
def q(s):return [dict(r) for r in c.execute(s)]
out={'integrity':q('pragma integrity_check'),'users':q('select id,username,combat_power,rank_tier,rank_wins,rank_losses from users where id in (2,5,49,82,128,478,486,720,742) order by id'),
'newLedger':q('select * from rating_transactions where id>1015 order by id'),
'matches':q("select match_fingerprint,verification_status,score_error,scored_at,report_synced_at from probe_matches where observed_at>='2026-11-10T12:45' order by observed_at"),
'existingLedger':hashlib.sha256(repr([tuple(r) for r in c.execute('select * from rating_transactions where id<=1015 order by id')]).encode()).hexdigest()}
print(json.dumps(out,ensure_ascii=False))
'''
        data=json.loads(run(c,'python3 -c '+shlex.quote(script)))
        deployment=json.loads((OUT/'deployment.json').read_text())
        assert data['existingLedger']==deployment['before']['existingLedger']
        assert len(data['newLedger'])==20
        assert data['integrity']==[{'integrity_check':'ok'}]
        expected={(m['fingerprint'],row['user_id']):row for m in receipt for row in m['ledger']}
        def fetch(item):
            port,uid=item
            with urllib.request.urlopen(f'http://115.231.35.105:{port}/api/players/{uid}/profile',timeout=20) as response:p=json.load(response)
            matched=[]
            for (fp,user),row in expected.items():
                if user!=uid:continue
                rows=[m for m in p['matches'] if m['fingerprint']==fp];assert len(rows)==1
                m=rows[0];assert m['points']['status']=='settled'
                assert m['points']['source']=='rating_transactions'
                assert m['points']['delta']==row['points_change']
                assert m['points']['before']==row['points_before'] and m['points']['after']==row['points_after']
                matched.append({'fingerprint':fp,'delta':m['points']['delta']})
            aliases={a for m in receipt for a in m['aliases']}
            assert not any(m['fingerprint'] in aliases for m in p['matches'])
            return {'port':port,'userId':uid,'verifiedMatches':matched}
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            data['publicProfiles']=list(pool.map(fetch,[(port,uid) for port in (3001,4002) for uid in (2,5,49,82,128,478,486,720,742)]))
        data['health']=run(c,'systemctl show ee2x-user-admin.service -p ActiveState -p NRestarts -p MainPID')
        data['sourceSha256']=run(c,'sha256sum /opt/ee2x/ee2x_user-admin/identity-routes.js').split()[0]
        assert data['sourceSha256']==json.loads((OUT/'older/deployment.json').read_text())['sourceSha256']
        data['newErrors']=run(c,"journalctl -u ee2x-user-admin.service --since '2026-11-10 14:56:25 UTC' --no-pager | grep -Ei 'SQLITE_|unhandled|exception|\\[Identity\\].*Error' || true")
        assert not data['newErrors'].strip()
        (OUT/'verification.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({'health':data['health'],'newLedger':len(data['newLedger']),'publicProfiles':len(data['publicProfiles']),'users':data['users'],'newErrors':data['newErrors']},ensure_ascii=False,indent=2))
    finally:c.close()

if __name__=='__main__':main()
