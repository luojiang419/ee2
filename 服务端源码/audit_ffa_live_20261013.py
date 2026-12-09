"""只读检查直播原生终局时间字段，不下载媒体。"""
import json
import shlex
from pathlib import Path
from deploy_mirror_admin import connect, run
from audit_ffa_20261013 import ROOT, OUT

REMOTE_SCRIPT = r'''
import sqlite3,json
db=sqlite3.connect('file:/var/lib/ee2x-live/frames.sqlite?mode=ro',uri=True,timeout=15)
db.row_factory=sqlite3.Row
result={'schema':[dict(r) for r in db.execute("SELECT name,sql FROM sqlite_master WHERE type='table'")], 'rounds':[]}
for row in db.execute('SELECT round_id,latest_published_at_ms,last_packet_json FROM history_archives ORDER BY latest_published_at_ms DESC LIMIT 20'):
    p=json.loads(row['last_packet_json'])
    result['rounds'].append({'roundId':row['round_id'],'publishedAt':row['latest_published_at_ms'],'phase':p.get('phase'),'seconds':p.get('gameSeconds'),'players':[{'slot':x.get('slot'),'name':x.get('name'),'team':x.get('team'),'observer':x.get('isObserver'),'defeated':x.get('defeated'),'statistics':x.get('statistics')} for x in p['players']]})
print(json.dumps(result,ensure_ascii=False))
'''

NODE_TIMELINE = r'''
const {DatabaseSync}=require('node:sqlite');
const {brotliDecompressSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const live=new DatabaseSync('/var/lib/ee2x-live/frames.sqlite',{readOnly:true});
const users=new DatabaseSync('/www/APP/yuanhang-data/users.db',{readOnly:true});
const rounds=[];
for(const row of live.prepare('SELECT round_id,published_sequence,payload_sha256,payload_br FROM history_archives ORDER BY latest_published_at_ms DESC LIMIT 15').all()) {
  const raw=brotliDecompressSync(row.payload_br);
  if(createHash('sha256').update(raw).digest('hex')!==row.payload_sha256) throw Error('archive hash');
  const body=JSON.parse(raw);
  if(body.frames.length!==row.published_sequence) throw Error('archive count');
  const frames=body.frames.map(p=>({sequence:p.sequence,gameSeconds:p.gameSeconds,phase:p.phase,executableHash:p.executableHash,publishedAt:p.publishedAt,players:p.players.map(x=>({slot:x.slot,name:x.name,team:x.team,isObserver:x.isObserver,defeated:x.defeated}))}));
  rounds.push({roundId:row.round_id,sha256:row.payload_sha256,frames});
}
console.log(JSON.stringify({rounds,streamColumns:users.prepare('PRAGMA table_info(live_match_streams)').all(),streams:users.prepare("SELECT * FROM live_match_streams WHERE observed_at>='2026-10-12T12:00' ORDER BY observed_at DESC LIMIT 35").all().map(({players_json,...row})=>row)}));
'''

if __name__ == '__main__':
    client=connect(ROOT/'DOC/服务器.md')
    try:
        result=json.loads(run(client,'python3 -c '+shlex.quote(REMOTE_SCRIPT)))
        (OUT/'live-before.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8')
        print(json.dumps([{'roundId':r['roundId'],'seconds':r['seconds'],'names':[p['name'] for p in r['players']]} for r in result['rounds']],ensure_ascii=False,indent=2))
        timeline=json.loads(run(client,'node -e '+shlex.quote(NODE_TIMELINE),timeout=90))
        (OUT/'live-timelines.json').write_text(json.dumps(timeline,ensure_ascii=False),encoding='utf-8')
        print(json.dumps({'columns':[r['name'] for r in timeline['streamColumns']],'streams':timeline['streams'][:8],'rounds':[{'id':r['roundId'],'count':len(r['frames']),'first':r['frames'][0],'last':r['frames'][-1]} for r in timeline['rounds'][:5]]},ensure_ascii=False,indent=2))
    finally:
        client.close()
