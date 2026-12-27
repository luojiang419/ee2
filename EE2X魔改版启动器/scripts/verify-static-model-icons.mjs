// 直接执行正式URL解析模块，原生桥接抛错时所有打包图标仍必须解析成功。
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
const root=path.resolve(import.meta.dirname,'..'),evidence=path.resolve(root,'../../../临时验收/20261025-安装目录模型缓存');
const built=await build({entryPoints:[path.join(root,'src/lib/game-resources.ts')],bundle:true,format:'esm',platform:'node',write:false});
let invocations=0;
global.window={__TAURI_INTERNALS__:{invoke(){invocations++;throw Error('静态图标不得调用原生模型服务');}}};
try{
  const module=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
  const manifest=JSON.parse(await fs.readFile(path.join(root,'public/game-icons/manifest.json'),'utf8'));
  for(const item of manifest.files){
    const local='/game-icons/'+item.file;
    assert.equal(await module.gameResourceUrl(local),local);
    assert.equal(await module.gameResourceUrl('http://127.0.0.1:12345/'+'a'.repeat(64)+local+'?binding=test'),local+'?binding=test');
    for(const directory of ['public','dist']){
      const raw=await fs.readFile(path.join(root,directory,'game-icons',item.file));
      assert.equal(raw.length,item.bytes);assert.equal(createHash('sha256').update(raw).digest('hex'),item.sha256);
    }
  }
  assert.equal(invocations,0);
  const nativeBridgeCallsForIcons=invocations;
  let uploads=0,suppliers=0,cached=true;
  const nativeFetch=global.fetch;
  global.window.__TAURI_INTERNALS__.invoke=async()=>{invocations++;return 'http://127.0.0.1:1/'+'f'.repeat(64);};
  global.fetch=async(url,options)=>{
    if(String(url).includes('/metadata/'))return new Response(JSON.stringify(cached?{modelUrl:'/background-models/other/local-test.glb'}:{error:'evicted'}),{status:cached?200:404});
    if(options?.method==='POST'){uploads++;assert.ok(options.body instanceof Blob);cached=true;return new Response(JSON.stringify({modelUrl:'/background-models/other/local-test.glb'}));}
    return new Response('{}');
  };
  try{
    const supplier=async()=>{suppliers++;return new Blob(['local-glb-test']);};
    assert.equal(await module.cacheLocalModel('local-test',supplier,'test'),'/background-models/other/local-test.glb');
    assert.equal(suppliers,0);assert.equal(uploads,0);
    cached=false;
    await module.cacheLocalModel('local-test',supplier,'test');assert.equal(suppliers,1);assert.equal(uploads,1);
    await module.cacheLocalModel('local-test',supplier,'test');assert.equal(suppliers,1);assert.equal(uploads,1);
  }finally{global.fetch=nativeFetch;}
  const report={icons:manifest.files.length,bytes:manifest.files.reduce((sum,row)=>sum+row.bytes,0),nativeBridgeCalls:nativeBridgeCallsForIcons,localCacheHitSkipsOriginalBlob:true,localEvictionReuploadsOnce:true,allSourceAndDistHashesMatch:true,oldPortableIconUrlsResolveLocally:true,passed:true};
  await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'static-icons-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{delete global.window;}
