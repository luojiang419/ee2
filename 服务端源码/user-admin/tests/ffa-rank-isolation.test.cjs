const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

test('实际普通玩家详情接口排除混战：响应和持久胜负都不混算',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../server.js'),'utf8');
  const start=source.indexOf("app.get('/api/admin/player-rank-details/:username'");
  const end=source.indexOf('// 启动服务器',start);
  let handler,response;
  const writes=[];
  const history={matches:[
    {id:1,date:100,winner:'team1',rankingMode:'ranked_pvp',teams:{team1:[{id:2}],team2:[{id:3}]}},
    {id:2,date:200,winner:'team1',rankingMode:'free_for_all',teams:{team1:[{id:2}],team2:[{id:3}]}},
    {id:3,date:300,winner:'team1',rankingMode:'free_for_all',teams:{team1:[{id:3}],team2:[{id:2}]}}
  ],tierChanges:[]};
  vm.runInNewContext(source.slice(start,end),{app:{get:(_,fn)=>handler=fn},console,
    getQuery:async()=>({id:2,username:'player',combat_power:1000}),
    runQuery:async(sql,params)=>writes.push({sql,params}),
    readJsonSafe:p=>p==='history'?structuredClone(history):[],HISTORY_PATH:'history',TIERS_PATH:'tiers',DEFAULT_TIERS:[]});
  await handler({params:{username:'player'}},{json:r=>response=r,status(){return this;}});
  assert.equal(response.success,true);
  assert.equal(response.data.matches.length,1);
  assert.equal(response.data.player.totalWins,1);
  assert.equal(response.data.player.totalLosses,0);
  assert.deepEqual(Array.from(writes[0].params),[1,0,2]);
});
