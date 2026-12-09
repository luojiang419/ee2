"""只读审计真正运行数据库及最近结算，不输出凭据。"""
import json
import shlex
import sys
from pathlib import Path

sys.path.insert(0, 'G:/EE2XYH/服务端源码')
from deploy_mirror_admin import connect, run

ROOT = Path('G:/EE2XYH')
OUT = ROOT / '临时验收/20261110-最近对局积分'
SCRIPT = r'''
import os,json,sqlite3,subprocess,hashlib
pid=subprocess.check_output(['systemctl','show','ee2x-user-admin.service','-p','MainPID','--value'],text=True).strip()
env=dict(x.split('=',1) for x in open('/proc/'+pid+'/environ','rb').read().decode().split('\0') if '=' in x)
path=env.get('EE2X_USER_DB_PATH')
assert path and os.path.isfile(path), '没有确认实际运行库'
c=sqlite3.connect('file:'+path+'?mode=ro',uri=True,timeout=10);c.row_factory=sqlite3.Row
def q(sql):return [dict(r) for r in c.execute(sql)]
out={'pid':pid,'database':path,'fdTargets':[os.readlink('/proc/'+pid+'/fd/'+f) for f in os.listdir('/proc/'+pid+'/fd') if os.path.exists('/proc/'+pid+'/fd/'+f) and 'users.db' in os.readlink('/proc/'+pid+'/fd/'+f)],'integrity':q('pragma quick_check')}
out['schema']=q("select name,sql from sqlite_master where type='table' and (name like '%probe%' or name like '%rating%' or name like '%ffa%' or name like '%identity%' or name='users')")
out['matches']=q("select * from probe_matches order by observed_at desc limit 25")
for m in out['matches']:
    raw=m.pop('raw_payload',None)
    if raw:
        try:
            p=json.loads(raw);m['payloadKeys']=list(p);m['gameVersion']=p.get('gameVersion');m['rankingMode']=p.get('rankingMode')
        except Exception:pass
out['participants']=q("select p.* from probe_match_participants p join probe_matches m using(match_fingerprint) where m.observed_at>='2026-11-06' order by m.observed_at desc,p.slot limit 220")
out['submissions']=q("select s.* from probe_match_submissions s join probe_matches m using(match_fingerprint) where m.observed_at>='2026-11-06' order by m.observed_at desc limit 100")
for s in out['submissions']:
    for k in list(s):
        if 'payload' in k or 'token' in k:s.pop(k)
out['transactions']=q('select * from rating_transactions order by id desc limit 60')
out['leases']=q("select user_id,game_name,local_slot,game_pid,status,issued_at,confirmed_at,closed_at,game_exe_hash from game_identity_leases order by issued_at desc limit 50")
out['ffaTransactions']=q('select * from ffa_rating_transactions order by rowid desc limit 40') if q("select name from sqlite_master where name='ffa_rating_transactions'") else []
out['sourceHashes']={n:hashlib.sha256(open('/opt/ee2x/ee2x_user-admin/'+n,'rb').read()).hexdigest() for n in ['identity-routes.js','ffa-reconcile.cjs','ffa-native-result.cjs','ffa-rating.cjs','server.js']}
print(json.dumps(out,ensure_ascii=False))
'''

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    OUT.mkdir(parents=True, exist_ok=True)
    c = connect(ROOT / 'DOC/服务器.md')
    try:
        data = json.loads(run(c, 'python3 -c ' + shlex.quote(SCRIPT), timeout=60))
        (OUT / 'audit-before.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:data[k] for k in ['pid','database','fdTargets','integrity','matches','transactions','ffaTransactions','sourceHashes']},ensure_ascii=False,indent=2))
    finally:
        c.close()
