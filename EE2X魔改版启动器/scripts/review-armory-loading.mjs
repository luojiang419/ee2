import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'vite';
const root=path.resolve(import.meta.dirname,'..'),workspace=path.resolve(root,'../../..');
const evidence=path.join(workspace,'临时验收/20261027-武备库加载加速'),runtime=path.join(workspace,'临时验收/20261025-背景修复/runtime/model-tools'),cache=process.env.EE2X_ARMORY_REVIEW_CACHE||path.join(workspace,'Empire Earth II/.ee2x-cache/models-v1'),stage=path.join(cache,'service-tools');
await fs.mkdir(stage,{recursive:true});
for(const folder of [path.join(runtime,'tools'),path.join(root,'model-tools')])for(const file of await fs.readdir(folder))if(file.endsWith('.py'))await fs.copyFile(path.join(folder,file),path.join(stage,file));
const handshake=path.join(cache,'service.json');await fs.rm(handshake,{force:true});
const child=spawn(path.join(runtime,'python.exe'),['-B',path.join(stage,'resource_server.py'),'--game',path.join(workspace,'Empire Earth II'),'--cache',cache,'--handshake',handshake,'--token','b'.repeat(64),'--prewarm'],{windowsHide:true,env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}});
child.stdout.pipe(process.stdout);child.stderr.pipe(process.stderr);
let base;
for(let i=0;i<300;i++){try{base=JSON.parse(await fs.readFile(handshake,'utf8')).url;break;}catch{}await new Promise(r=>setTimeout(r,100));}
if(!base){child.kill();throw Error('真实模型服务未就绪');}
const parsed=new URL(base),proxy={};
for(const prefix of ['/game-assets/','/game-icons/','/background-models/','/__game-assets/','/game-library/','/armory/catalog.json','/armory/icons/','/armory/aircraft-effects/','/__armory/','/carrier-cinema/'])proxy[prefix]={target:parsed.origin,rewrite:p=>parsed.pathname+p};
const server=await createServer({root,optimizeDeps:{entries:['scripts/review-armory.tsx']},server:{watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']},host:'127.0.0.1',port:1484,strictPort:true,proxy},plugins:[{name:'armory-review',configureServer(vite){vite.middlewares.use('/armory-review',async(req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await vite.transformIndexHtml('/armory-review','<!doctype html><html lang="zh"><meta charset="utf-8"><title>武备库科技树真实数据验收</title><div id="root"></div><script type="module" src="/scripts/review-armory.tsx"></script></html>'));});}}]});
await server.listen();console.log(JSON.stringify({url:'http://127.0.0.1:1484/armory-review?libraryTest=armory101',base}));
async function close(){await server.close();child.kill();process.exit();}
process.on('SIGINT',close);process.on('SIGTERM',close);
