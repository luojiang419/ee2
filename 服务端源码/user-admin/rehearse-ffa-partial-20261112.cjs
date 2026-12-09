// 仅用于独立数据库副本的真实样本回放；不接受客户端指定名次。
const assert=require('node:assert/strict');
const fs=require('node:fs');
const sqlite3=require('sqlite3').verbose();
const sql=require('./sqlite-async.cjs');
const {reconcileFfa}=process.argv.includes('--baseline')
  ? require('/opt/ee2x/ee2x_user-admin/ffa-reconcile.cjs') : require('./ffa-reconcile.cjs');
const {syncMatchReport}=require('./identity-routes');
const targets=['4add582ff11aadc4c2087f127cc6272a8abc4df0f9cb82a4e452bf36ed102e63',
  'f8f969cb5b86b639ec7750457f40a4cd5508ddac76774d9a955987b5241e2fd0'];
async function main(){
  const [dbPath,historyPath,out]=process.argv.slice(2);assert(dbPath&&historyPath&&out);
  const db=new sqlite3.Database(dbPath);db.configure('busyTimeout',0);
  const helpers={...sql,all:(db,s,p=[])=>sql.all(db,s.includes('SELECT m.* FROM probe_matches')
    ? s.replace('WHERE m.ranking_mode=',`WHERE m.match_fingerprint IN (${targets.map(()=>'?').join(',')}) AND m.ranking_mode=`):s,
    s.includes('SELECT m.* FROM probe_matches')?[...targets,...p]:p)};
  try{
    const results=await reconcileFfa(db,helpers,async()=>null,fp=>syncMatchReport(db,historyPath,fp));
    const states=await sql.all(db,'SELECT match_fingerprint,verification_status,score_error,duration_seconds FROM probe_matches WHERE match_fingerprint IN (?,?)',targets);
    const transactions=await sql.all(db,'SELECT * FROM ffa_transactions WHERE fingerprint IN (?,?) ORDER BY user_id',targets);
    const accounts=await sql.all(db,'SELECT * FROM ffa_accounts WHERE user_id IN (128,2,478) ORDER BY user_id');
    const result={results,states,transactions,accounts};fs.writeFileSync(out,JSON.stringify(result,null,2));
    console.log(JSON.stringify({states,transactions,accounts}));
  }finally{await new Promise((ok,fail)=>db.close(e=>e?fail(e):ok()));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
