// 仅在生产数据库副本上演练，路径由部署脚本提供。
const sqlite3 = require('sqlite3').verbose();
const { createHash } = require('node:crypto');
const { reconcileFfa } = require('./user-admin/ffa-reconcile.cjs');
const { migrateFfa } = require('./user-admin/ffa-rating.cjs');
const open = file => new Promise((resolve,reject)=>{const db=new sqlite3.Database(file,error=>error?reject(error):resolve(db));});
const get=(db,sql,params=[])=>new Promise((resolve,reject)=>db.get(sql,params,(e,row)=>e?reject(e):resolve(row)));
const all=(db,sql,params=[])=>new Promise((resolve,reject)=>db.all(sql,params,(e,rows)=>e?reject(e):resolve(rows)));
const run=(db,sql,params=[])=>new Promise((resolve,reject)=>db.run(sql,params,e=>e?reject(e):resolve()));
const exec=(db,sql)=>new Promise((resolve,reject)=>db.exec(sql,e=>e?reject(e):resolve()));
async function main() {
  const db=await open(process.argv[2]), live=await open('/var/lib/ee2x-live/frames.sqlite');
  const protectedHash=async()=>createHash('sha256').update(JSON.stringify([
    await all(db,'SELECT * FROM users ORDER BY id'),await all(db,'SELECT * FROM rating_transactions ORDER BY id')
  ])).digest('hex');
  try {
    await migrateFfa(exec,db);
    const before=await protectedHash();
    const load=id=>get(live,'SELECT * FROM history_archives WHERE round_id=?',[id]);
    const first=await reconcileFfa(db,{get,all,run,exec},load);
    const ledger=await all(db,'SELECT t.user_id,u.username,t.placement,t.tier,t.delta,t.balance_before,t.balance_after,t.fingerprint FROM ffa_transactions t JOIN users u ON u.id=t.user_id ORDER BY t.created_at,t.user_id');
    const after=await protectedHash();
    if(before!==after) throw Error('ordinary user data changed');
    await reconcileFfa(db,{get,all,run,exec},load);
    const count=await get(db,'SELECT COUNT(*) n FROM ffa_transactions');
    if(count.n!==ledger.length) throw Error('repeat settlement');
    console.log(JSON.stringify({protectedSha256:before,integrity:await get(db,'PRAGMA integrity_check'),
      results:first.map(({evidence,...r})=>r),ledger,ledgerCount:count.n},null,2));
  } finally {db.close();live.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
