// 独立本机验收：只替换浏览器预览桥接，不参与正式构建。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createServer} from 'vite';
import react from '@vitejs/plugin-react';

const root=path.resolve(import.meta.dirname,'..'), workspace=path.resolve(root,'../../..');
const backgroundQA=process.env.EE2X_BACKGROUND_QA==='1';
const controlsQA=process.env.EE2X_MODEL_CONTROLS_QA==='1';
const navalQA=process.env.EE2X_NAVAL_BINDING_QA==='1';
const evidence=path.join(workspace,navalQA?'临时验收/20261025-海军预设绑定修复':controlsQA?'临时验收/20261025-控制条与模型占用':backgroundQA?'临时验收/20261025-背景修复':'临时验收/20261025-插件与武备库');
fs.mkdirSync(path.join(evidence,'clean-model-cache'),{recursive:true});
const cache=path.join(evidence,'clean-model-cache'), handshake=path.join(cache,'browser-service.json');
const runtime=backgroundQA?path.join(workspace,'临时验收/20261025-背景修复/runtime/model-tools'):path.join(root,'output/optional-plugins/runtime/model-tools');
const port=navalQA?1434:controlsQA?1433:backgroundQA?1431:1430;
try{fs.unlinkSync(handshake);}catch{}
const child=spawn(path.join(runtime,'python.exe'),['-B',backgroundQA?path.join(root,'model-tools/resource_server.py'):path.join(runtime,'tools/resource_server.py'),'--game',path.join(workspace,'Empire Earth II'),'--cache',cache,...(backgroundQA?['--backgrounds',path.join(evidence,'backgrounds/models')]:[]),'--handshake',handshake,'--token','b'.repeat(64),'--parent',String(process.pid)],{windowsHide:true,stdio:'ignore'});
for(let i=0;i<300&&!fs.existsSync(handshake);i++)await new Promise(resolve=>setTimeout(resolve,100));
const service=JSON.parse(fs.readFileSync(handshake,'utf8')).url;
const server=await createServer({root,configFile:false,plugins:[{
  name:'isolated-qa-bridge',enforce:'pre',
  transform(source,id){
    if(!id.includes('/src/'))return;
    let code=source.replaceAll('http://115.231.35.105:3001','http://127.0.0.1:18097').replaceAll('http://115.231.35.105:4002','http://127.0.0.1:18097');
    if(navalQA&&id.endsWith('/src/model-library/BackgroundContext.tsx'))code=code.replace('if(temporary)return defaults();',`if(temporary)return defaults();if(params.get('libraryTest')?.startsWith('naval14legacy')&&!localStorage.getItem(KEY)){const assets=MODEL_CATALOG.filter(m=>['ticonderoga','type055','f22'].includes(m.id)).map(m=>{const naval=m.id!=='f22',icon=naval?(m.id==='ticonderoga'?'/game-icons/58e8359f73dfdf252caa.png':''):m.icon,meta={...m,icon,epoch:naval?13:m.epoch,bindingRevision:undefined,modelUrl:naval?'/game-assets/'+m.id+'.glb':m.modelUrl};return {id:'model:'+m.id,kind:'model' as const,name:m.name,source:'game' as const,modelId:m.id,icon,meta};});return {assets:[...assets,{id:'keep-image',kind:'image' as const,name:'保留的图片',source:'local' as const,url:'/armory/environments/sky.svg'}],activeId:'model:ticonderoga',selectedModel:'ticonderoga',scales:{ticonderoga:1.65,type055:1.2},presetRevision:1};}`);
    if(backgroundQA&&id.endsWith('/src/model-library/BackgroundContext.tsx')){
      const imports=path.join(cache,'public/game-imports');
      const legacy=fs.existsSync(imports)?fs.readdirSync(imports).filter(n=>n.endsWith('.json')).map(n=>JSON.parse(fs.readFileSync(path.join(imports,n),'utf8'))).find(m=>m.code==='Ariete'):null;
      if(legacy){const damaged={...legacy,name:'\ufffd\ufffd',assetDetail:'1,940 \ufffd\ufffd 24 \ufffd',description:'\ufffd\ufffd'};code=code.replace('if(temporary)return defaults();',`if(temporary)return defaults();if(params.get('libraryTest')==='legacy98'){const base=defaults(),meta=${JSON.stringify(damaged)};return {...base,assets:[...base.assets,{id:'model:'+meta.id,kind:'model',source:'game',name:meta.name,modelId:meta.id,meta}],activeId:'model:'+meta.id,selectedModel:meta.id,scales:{[meta.id]:1.65}};}`);}
    }
    if(id.endsWith('/src/App.tsx'))code=code.replace('const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = false;','const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = true;').replace('const launcherInstallerPassed = await enforceLauncherInstallerUpdate();','const launcherInstallerPassed = true;');
    if(id.endsWith('/src/lib/tauri.ts')){
      code=code.replace('return buildMockBootstrap();',`saveMockConfig({...loadMockConfig(),gameDir:${JSON.stringify(path.join(workspace,'Empire Earth II'))},setupCompleted:true,setupPendingAuth:false});return buildMockBootstrap();`);
      code=code.replace('export async function authStartup(forceLogin = false): Promise<StartupAuthResult> {',`export async function authStartup(forceLogin = false): Promise<StartupAuthResult> {if(!isTauriRuntime){saveMockUser({username:'本地验收',avatar:'',token:'local-qa-only',loginTime:new Date().toISOString()});return {status:'authenticated',username:'本地验收',avatar:'',autoLogin:false,message:'本地隔离验收'};}`);
    }
    if(id.endsWith('/src/components/LobbyRooms.tsx'))code=code.replace('if (!isTauriRuntime) throw new Error("请在启动器中查看真实游戏大厅");','').replace('const next = await invoke<LobbySnapshot>("fetch_lobby_rooms");','const sessions=await fetch("http://127.0.0.1:18097/api/live-match/sessions").then(r=>r.json());const next={rooms:[],liveSessions:sessions.sessions,connected:true,localFresh:false};');
    if(id.endsWith('/src/components/PluginSettings.tsx'))code=code.replace("import {invoke} from '@tauri-apps/api/core';",`import {saveConfig,bootstrapState} from '../lib/tauri';async function invoke<T>(_command:string,args:{id:string;enabled:boolean}):Promise<T>{const response=await fetch('/__qa/verify-runtime',{method:'POST'});if(!response.ok)throw new Error('独立运行时核验失败');const config=(await bootstrapState()).config;return await saveConfig({...config,optionalPluginsMigrated:true,...(args.id==='recording'?{recordingPluginEnabled:args.enabled,recordingAutoRecord:false}:{liveSandboxAutoStart:args.enabled})}) as T;}`);
    return code;
  },
  configureServer(vite){vite.middlewares.use((req,res,next)=>{
    if(req.url==='/__qa/verify-runtime'&&req.method==='POST'){
      const exe=fs.readdirSync(path.join(root,'src-tauri/target/debug/deps')).find(name=>name.startsWith('ee2x_yuanhang_launcher_lib-')&&name.endsWith('.exe')&&fs.statSync(path.join(root,'src-tauri/target/debug/deps',name)).mtimeMs>0);
      // 全量运行时已经由Rust真实下载测试核验，浏览器交互只模拟原生命令返回。
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({verified:Boolean(exe)}));return;
    }
    if(!/^\/(?:background-models|game-assets|game-icons|game-imports|game-library|carrier-cinema|__armory|__game-assets|armory\/(?:catalog|icons|aircraft-effects))/.test(req.url??''))return next();
    const target=new URL(service+req.url),request=http.request(target,{method:req.method,headers:{...req.headers,host:target.host}},response=>{res.writeHead(response.statusCode??500,response.headers);response.pipe(res);});request.on('error',error=>{res.statusCode=502;res.end(JSON.stringify({error:error.message}));});req.pipe(request);
  });}
},react()],optimizeDeps:{entries:['index.html']},server:{host:'127.0.0.1',port,strictPort:true,watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},clearScreen:false});
await server.listen();
console.log(`isolated browser QA: http://127.0.0.1:${port}/`);
const stop=async()=>{child.kill();await server.close();process.exit(0);};process.on('SIGINT',stop);process.on('SIGTERM',stop);
