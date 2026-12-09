"""核验部署、自然恢复入账、普通资料保护及双公网逐局积分。"""
import concurrent.futures
import json
import shlex
import sys
import urllib.request
from pathlib import Path

ROOT=Path('G:/EE2XYH');OUT=ROOT/'临时验收/20261112-未结算复查'
sys.path.insert(0,str(ROOT/'服务端源码'))
from deploy_mirror_admin import connect,run,write_remote
STAGE='/opt/ee2x/backup/ffa-partial-20261112'
SCRIPT=r'''
import sqlite3,json,hashlib,subprocess,os
from pathlib import Path
stage=Path('/opt/ee2x/backup/ffa-partial-20261112')
pid=subprocess.check_output(['systemctl','show','ee2x-user-admin.service','-p','MainPID','--value'],text=True).strip()
env=dict(x.split('=',1) for x in Path('/proc/'+pid+'/environ').read_bytes().decode().split('\0') if '=' in x)
c=sqlite3.connect('file:'+env['EE2X_USER_DB_PATH']+'?mode=ro',uri=True);c.row_factory=sqlite3.Row
b=sqlite3.connect('file:'+str(stage/'users.before.db')+'?mode=ro',uri=True);b.row_factory=sqlite3.Row
queries=['select id,username,avatar,combat_power,rank_tier,rank_wins,rank_losses,battle_history from users order by id',
 'select * from rating_transactions order by id']
before=[[tuple(r) for r in b.execute(s)] for s in queries];after=[[tuple(r) for r in c.execute(s)] for s in queries]
assert before==after,'普通积分/胜负/头像/历史/流水发生变化'
changes=[]
for user in b.execute('select * from users'):
    current=c.execute('select * from users where id=?',(user['id'],)).fetchone()
    cols=[k for k in user.keys() if user[k]!=current[k]]
    if cols:changes.append({'id':user['id'],'columns':cols})
def rows(sql):return [dict(r) for r in c.execute(sql)]
fp='4add582ff11aadc4c2087f127cc6272a8abc4df0f9cb82a4e452bf36ed102e63'
alias='f8f969cb5b86b639ec7750457f40a4cd5508ddac76774d9a955987b5241e2fd0'
transactions=rows("select * from ffa_transactions where fingerprint='"+fp+"' order by user_id")
assert [(r['user_id'],r['placement'],r['delta']) for r in transactions]==[(2,2,-30),(128,1,80),(478,3,-50)]
prior=[tuple(r) for r in b.execute('select * from ffa_transactions order by match_key,user_id')]
now=[tuple(r) for r in c.execute("select * from ffa_transactions where fingerprint!='"+fp+"' order by match_key,user_id")]
assert prior==now,'旧混战流水发生变化'
states=rows("select match_fingerprint,verification_status,score_error,scored_at,report_synced_at from probe_matches where match_fingerprint in ('"+fp+"','"+alias+"')")
assert sorted(r['verification_status'] for r in states)==['duplicate_match','ffa_scored']
assert c.execute("select count(*) from ffa_transactions where fingerprint=?",(alias,)).fetchone()[0]==0
history=json.loads(Path('/opt/ee2x/ee2x_user-admin/data/history.json').read_text())
reports=[r for r in history['matches'] if r.get('matchFingerprint') in (fp,alias)]
assert len(reports)==1 and reports[0]['matchFingerprint']==fp
assert c.execute('pragma integrity_check').fetchone()[0]=='ok'
sourceHashes={n:hashlib.sha256(Path('/opt/ee2x/ee2x_user-admin',n).read_bytes()).hexdigest() for n in ['ffa-native-result.cjs','ffa-reconcile.cjs']}
pre=json.loads((stage/'preflight.json').read_text());assert sourceHashes==pre['candidateHashes']
result={'backup':str(stage),'database':env['EE2X_USER_DB_PATH'],'sourceHashes':sourceHashes,'ordinaryProtection':hashlib.sha256(repr(after).encode()).hexdigest(),
 'ordinaryDataUnchanged':True,'existingFfaLedgerUnchanged':True,'userFieldChanges':changes,'transactions':transactions,'states':states,
 'accounts':rows('select * from ffa_accounts where user_id in (128,2,478) order by user_id'),
 'normalAccounts':rows('select id,username,combat_power,rank_tier,rank_wins,rank_losses from users where id in (128,2,478) order by id'),
 'service':subprocess.check_output(['systemctl','show','ee2x-user-admin.service','-p','MainPID','-p','ActiveState','-p','NRestarts'],text=True),'integrity':'ok'}
(stage/'deployment.json').write_text(json.dumps(result,ensure_ascii=False,indent=2))
print(json.dumps(result,ensure_ascii=False))
'''

def main():
    sys.stdout.reconfigure(encoding='utf-8')
    c=connect(ROOT/'DOC/服务器.md')
    try:
        data=json.loads(run(c,'python3 -c '+shlex.quote(SCRIPT)))
        (OUT/'deployment.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        def fetch(pair):
            port,uid=pair
            with urllib.request.urlopen(f'http://115.231.35.105:{port}/api/players/{uid}/profile',timeout=20) as r:p=json.load(r)
            main=[m for m in p['matches'] if m['fingerprint'].startswith('4add582f')];assert len(main)==1
            assert not any(m['fingerprint'].startswith('f8f969cb') for m in p['matches'])
            m=main[0];assert m['points']['status']=='settled' and m['points']['source']=='ffa_transactions'
            expected={128:80,2:-30,478:-50}[uid];assert m['points']['delta']==expected
            return {'port':port,'userId':uid,'points':m['points'],'result':m['result']}
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            data['publicProfiles']=list(pool.map(fetch,[(p,u) for p in (3001,4002) for u in (128,2,478)]))
        data['journalErrors']=run(c,"journalctl -u ee2x-user-admin.service --since '2026-11-12 15:33:47 UTC' --no-pager | grep -Ei 'SQLITE_|unhandled|exception|\\[Identity\\].*Error' || true")
        assert not data['journalErrors'].strip()
        (OUT/'verification.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({'service':data['service'],'accounts':data['accounts'],'normalAccounts':data['normalAccounts'],'publicProfiles':len(data['publicProfiles']),'ordinaryDataUnchanged':True,'oldFfaLedgerUnchanged':True,'journalErrors':data['journalErrors']},ensure_ascii=False,indent=2))
    finally:c.close()

if __name__=='__main__':main()
