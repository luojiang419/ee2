// 本地隔离验收入口，真实源码与原游戏资源；不模拟账号或业务接口。
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import {createServer} from 'vite';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),workspace=path.resolve(root,'../../..');
const evidence=path.join(workspace,'临时验收/20261027-背景启动与视频开关'),runtime=path.join(workspace,'临时验收/20261025-背景修复/runtime/model-tools'),cache=process.env.EE2X_BACKGROUND_REVIEW_CACHE||path.join(workspace,'Empire Earth II/.ee2x-cache/models-v1'),stage=path.join(cache,'service-tools');
await fs.mkdir(stage,{recursive:true});
for(const item of await fs.readdir(path.join(runtime,'tools')))if(item.endsWith('.py'))await fs.copyFile(path.join(runtime,'tools',item),path.join(stage,item));
for(const item of await fs.readdir(path.join(root,'model-tools')))if(item.endsWith('.py'))await fs.copyFile(path.join(root,'model-tools',item),path.join(stage,item));
const handshake=path.join(cache,'service.json');await fs.rm(handshake,{force:true});
const child=spawn(path.join(runtime,'python.exe'),['-B',path.join(stage,'resource_server.py'),'--game',path.join(workspace,'Empire Earth II'),'--cache',cache,'--handshake',handshake,'--token','d'.repeat(64),'--prewarm'],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8',PYTHONUTF8:'1'}});
child.stdout.pipe(process.stdout);child.stderr.pipe(process.stderr);
let base;
for(let i=0;i<300;i++){try{base=JSON.parse(await fs.readFile(handshake,'utf8')).url;break;}catch{}await new Promise(r=>setTimeout(r,100));}
if(!base){child.kill();throw Error('真实模型服务未就绪');}
const parsed=new URL(base),proxy={};
for(const prefix of ['/game-assets/','/game-icons/','/background-models/','/__game-assets/','/game-library/','/armory/','/__armory/','/carrier-cinema/'])proxy[prefix]={target:parsed.origin,rewrite:p=>parsed.pathname+p};
const server=await createServer({root,optimizeDeps:{entries:['scripts/review-equipment.tsx']},server:{watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']},host:'127.0.0.1',port:1486,strictPort:true,proxy},plugins:[{name:'equipment-review',configureServer(vite){vite.middlewares.use('/equipment-review',async(req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await vite.transformIndexHtml('/equipment-review',`<!doctype html><html lang="zh"><meta charset="utf-8"><title>背景战斗CG本地验收</title><div id="root"></div><script type="module" src="/scripts/review-equipment.tsx"></script></html>`));});}}]});
await server.listen();
console.log(JSON.stringify({url:'http://127.0.0.1:1486/equipment-review',base,evidence}));
async function close(){await server.close();child.kill();process.exit();}
process.on('SIGINT',close);process.on('SIGTERM',close);
