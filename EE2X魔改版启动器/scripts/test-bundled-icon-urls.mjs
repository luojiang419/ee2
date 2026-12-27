import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

const root=path.resolve(import.meta.dirname,'..');
const compiled=await build({entryPoints:[path.join(root,'src/lib/game-resources.ts')],bundle:true,format:'esm',platform:'node',write:false});
let nativeCalls=0;
global.window=Object.assign(new EventTarget(),{__TAURI_INTERNALS__:{invoke(){nativeCalls++;throw Error('内置图标不应启动原生模型服务');}}});
try{
  const api=await import('data:text/javascript;base64,'+Buffer.from(compiled.outputFiles[0].text).toString('base64'));
  const names=JSON.parse(await fs.readFile(path.join(root,'src/lib/bundled-model-icons.json'),'utf8'));
  for(const name of names){
    const expected='/game-icons/'+name;
    assert.equal(await api.gameResourceUrl(expected),expected);
    assert.equal(await api.gameResourceUrl('http://127.0.0.1:12345/'+'a'.repeat(64)+expected),expected);
    assert.equal(await api.gameResourceUrl('http://127.0.0.1:23456/'+'b'.repeat(64)+expected+'?binding=naval-tech-14-v1'),expected+'?binding=naval-tech-14-v1');
  }
  assert.equal(nativeCalls,0);
  const report={passed:true,icons:names.length,urlChecks:names.length*3,nativeCalls,worksWhileModelBudgetSuspended:true};
  await fs.mkdir(path.join(root,'output/背景库图标验收'),{recursive:true});
  await fs.writeFile(path.join(root,'output/背景库图标验收/旧地址与静态解析.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}finally{delete global.window;}
