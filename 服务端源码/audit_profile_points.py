"""只读核对档案与逐局积分账本，保存必要结算字段和源码基线。"""
import hashlib
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '临时验收/20261013-玩家逐局积分上线'
DB = '/www/APP/yuanhang-data/users.db'
SOURCES = {
    'user-admin/player-profiles.js': '/opt/ee2x/ee2x_user-admin/player-profiles.js',
    'rank/src/pages/PlayerProfile.jsx': '/opt/ee2x/rank/src/pages/PlayerProfile.jsx',
    'rank/src/pages/PlayerProfile.css': '/opt/ee2x/rank/src/pages/PlayerProfile.css',
    'rank/src/pages/playerProfileModel.js': '/opt/ee2x/rank/src/pages/playerProfileModel.js',
}
AUDIT = r'''
import sqlite3,json,hashlib
db=sqlite3.connect('file:/www/APP/yuanhang-data/users.db?mode=ro',uri=True,timeout=15);db.row_factory=sqlite3.Row
def rows(sql,args=()):return [dict(r) for r in db.execute(sql,args)]
r={'schemas':{},'sourceCounts':{},'players':[]}
for table in ('rating_transactions','ffa_transactions','ffa_settlements','probe_matches'):
 r['schemas'][table]=rows('PRAGMA table_info('+table+')')
 r['sourceCounts'][table]=rows('SELECT COUNT(*) n FROM '+table)[0]['n']
r['modes']=rows('SELECT ranking_mode,verification_status,COUNT(*) n FROM probe_matches GROUP BY ranking_mode,verification_status')
r['profileCoverage']=rows("SELECT COUNT(*) n, SUM(EXISTS(SELECT 1 FROM rating_transactions t WHERE t.user_id=p.resolved_user_id AND t.match_fingerprint=p.match_fingerprint)) ordinary, SUM(EXISTS(SELECT 1 FROM ffa_transactions t WHERE t.user_id=p.resolved_user_id AND t.fingerprint=p.match_fingerprint)) ffa FROM probe_match_participants p JOIN probe_matches m USING(match_fingerprint) WHERE p.identity_status='resolved' AND m.finalized_at IS NOT NULL AND m.verification_status!='duplicate_match'")
for uid in (478,174,176,68,2):
 u=rows('SELECT id,username,combat_power,rank_wins,rank_losses,battle_history FROM users WHERE id=?',(uid,))[0]
 history=json.loads(u.pop('battle_history') or '[]')
 fields=('id','date','source','rankingMode','matchFingerprint','powerChange','powerBefore','powerAfter','ratingRule','bonusPoints','basePoints')
 u['historyFields']=[{k:e[k] for k in fields if k in e} for e in history[:8]]
 u['matches']=rows("SELECT m.match_fingerprint,m.observed_at,m.ranking_mode,m.verification_status,m.score_error,m.winning_team_id,p.team_id,json_extract(p.stats_json,'$.isObserver') is_observer FROM probe_match_participants p JOIN probe_matches m USING(match_fingerprint) WHERE p.resolved_user_id=? AND p.identity_status='resolved' AND m.finalized_at IS NOT NULL AND m.verification_status!='duplicate_match' ORDER BY m.observed_at DESC LIMIT 8",(uid,))
 u['ordinary']=rows('SELECT match_fingerprint,match_id,points_before,points_change,points_after,result,created_at FROM rating_transactions WHERE user_id=? ORDER BY id DESC LIMIT 8',(uid,))
 u['ffa']=rows('SELECT fingerprint,match_key,placement,delta,balance_before,balance_after,rule_version FROM ffa_transactions WHERE user_id=? ORDER BY created_at DESC',(uid,))
 r['players'].append(u)
for table,order in (('rating_transactions','id'),('ffa_transactions','match_key,user_id'),('ffa_accounts','user_id')):
 data=rows('SELECT * FROM '+table+' ORDER BY '+order)
 r[table+'Hash']=hashlib.sha256(json.dumps(data,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
r['usersProtectionHash']=hashlib.sha256(json.dumps(rows('SELECT id,combat_power,rank_tier,rank_wins,rank_losses,avatar,battle_history FROM users ORDER BY id'),sort_keys=True,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
print(json.dumps(r,ensure_ascii=False))
'''

def main():
    OUT.mkdir(parents=True,exist_ok=True)
    client=connect(ROOT/'DOC/服务器.md')
    try:
        audit=json.loads(run(client,'python3 -c '+shlex.quote(AUDIT)))
        audit['sourceBaseline']={}
        with client.open_sftp() as sftp:
            for name,remote in SOURCES.items():
                with sftp.open(remote,'rb') as f:data=f.read()
                target=OUT/'production-before'/name
                target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(data)
                audit['sourceBaseline'][name]={'sha256':hashlib.sha256(data).hexdigest(),'matchesLocal':data==(ROOT/'服务端源码'/name).read_bytes()}
        (OUT/'audit-before.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps({k:v for k,v in audit.items() if k not in ('schemas','players')},ensure_ascii=False,indent=2))
        print(json.dumps(audit['players'][0],ensure_ascii=False,indent=2))
    finally:client.close()

if __name__=='__main__':main()
