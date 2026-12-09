"""读取实际流水、源证据、公开战报，并核对普通积分保护。"""
import json
import shlex
import urllib.request
from datetime import datetime, timezone
from deploy_mirror_admin import connect,run
from audit_ffa_20261013 import ROOT,OUT

def main():
    deployment=json.loads((OUT/'deployment-result.json').read_text(encoding='utf-8'))
    client=connect(ROOT/'DOC/服务器.md')
    try:
        script=r'''
import sqlite3,json,hashlib
db=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True,timeout=15);db.row_factory=sqlite3.Row
before=sqlite3.connect('file:BACKUP/users.before.db?mode=ro',uri=True,timeout=15)
def protect(d):
    return hashlib.sha256(json.dumps([[tuple(r) for r in d.execute('SELECT id,combat_power,rank_tier,rank_wins,rank_losses,avatar,battle_history FROM users ORDER BY id')],[tuple(r) for r in d.execute('SELECT * FROM rating_transactions ORDER BY id')]],ensure_ascii=False).encode()).hexdigest()
result={'ordinaryBefore':protect(before),'ordinaryAfter':protect(db),'integrity':db.execute('PRAGMA integrity_check').fetchone()[0],
 'ledger':[dict(r) for r in db.execute('SELECT t.*,u.username FROM ffa_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.user_id')],
 'accounts':[dict(r) for r in db.execute('SELECT a.*,u.username FROM ffa_accounts a JOIN users u ON u.id=a.user_id ORDER BY a.user_id')],
 'matches':[dict(r) for r in db.execute("SELECT match_fingerprint,observed_at,duration_seconds,verification_status,score_error,scored_at,finalized_at,report_synced_at FROM probe_matches WHERE ranking_mode='free_for_all' ORDER BY observed_at DESC")],
 'settlements':[dict(r) for r in db.execute('SELECT fingerprint,status,reason,result_json FROM ffa_settlements ORDER BY updated_at DESC')]}
for r in result['settlements']:r['result']=json.loads(r.pop('result_json'))
columns=['id','combat_power','rank_tier','rank_wins','rank_losses','avatar','battle_history']
old={r[0]:tuple(r) for r in before.execute('SELECT '+','.join(columns)+' FROM users')}
result['ordinaryChanges']=[{'userId':r[0],'fields':{k:{'before':old[r[0]][i],'after':r[i]} for i,k in enumerate(columns) if r[i]!=old[r[0]][i]}} for r in db.execute('SELECT '+','.join(columns)+' FROM users') if r[0] in old and tuple(r)!=old[r[0]]]
result['newOrdinaryLedger']=[dict(r) for r in db.execute('SELECT * FROM rating_transactions WHERE id>?',(before.execute('SELECT COALESCE(MAX(id),0) FROM rating_transactions').fetchone()[0],))]
print(json.dumps(result,ensure_ascii=False))
'''.replace('BACKUP',deployment['backup'])
        result=json.loads(run(client,'python3 -c '+shlex.quote(script)))
        result['checkedAt']=datetime.now(timezone.utc).isoformat()
        result['health']=run(client,'systemctl show ee2x-user-admin.service -p ActiveState -p NRestarts')
        result['errors']=run(client,"journalctl -u ee2x-user-admin.service --since '5 minutes ago' --no-pager | tail -n 15")
        for port in (3001,4002):
            with urllib.request.urlopen(f'http://115.231.35.105:{port}/api/admin/history',timeout=15) as response:
                data=json.load(response)
            reports=data.get('matches',data.get('data',{}).get('matches',[]))
            result[f'public-{port}-reports']=[r for r in reports if r.get('rankingMode')=='free_for_all']
        (OUT/'verification.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        assert result['integrity']=='ok'
        assert result['ordinaryBefore']==result['ordinaryAfter'],'普通积分/头像发生变化，须核查是否有自然结算'
        target=[t for t in result['ledger'] if t['fingerprint'].startswith('9a36ace894c0')]
        assert {t['user_id']:t['delta'] for t in target}=={478:80,68:-30,5:-30,176:-30,2:-50,174:-50}
        assert len(target)==6
        for port in (3001,4002):
            reports=result[f'public-{port}-reports']
            assert {r['matchFingerprint'] for r in reports}=={
                '9a36ace894c0f9caab37d2423cd76daf225876f7cec90df1854c4106f88914c7',
                'a1c11ad7ba08fa102e08adbbaebeb16dbf70ab76f534b1edf020c41700818c65'}
            assert all(r['ffaSettlement']['status']=='settled' for r in reports)
        assert len(result['ledger'])==9
        print(json.dumps({'checkedAt':result['checkedAt'],'health':result['health'],'integrity':result['integrity'],
            'ordinaryProtected':result['ordinaryBefore']==result['ordinaryAfter'],'ledgerCount':len(result['ledger']),
            'accounts':result['accounts'],'publicReports':{str(p):len(result[f'public-{p}-reports']) for p in (3001,4002)},
            'pending':[m for m in result['matches'] if m['verification_status']=='ffa_pending']},ensure_ascii=False,indent=2))
    finally:client.close()

if __name__=='__main__':main()
