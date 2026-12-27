import {createServer} from 'vite';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=path.resolve(import.meta.dirname,'..'),out=path.resolve(root,'../../../临时验收/20261027-背景启动与视频开关');
const fixture=`
const item=target=>({target,relativePath:'movies/'+target+'.bik',available:true,customized:false,sourceName:'',backupAvailable:false,sha256:'',width:1280,height:720,frameRate:24,duration:1});
const state={gameDir:'G:/隔离游戏',startupAnimationEnabled:localStorage.getItem('qa-startup')==='true',startup:item('startup'),menu:item('menu'),tools:{ffmpegAvailable:true,binkEncoderAvailable:true,licenseAccepted:true,message:''}};
window.backgroundFixture={state,fail:false,calls:[]};
export const loadGameBackgroundSettings=async()=>structuredClone(state);
export async function setGameStartupAnimation(enabled){window.backgroundFixture.calls.push(enabled);await new Promise(r=>setTimeout(r,350));if(window.backgroundFixture.fail)throw Error('隔离夹具：保存失败');state.startupAnimationEnabled=enabled;localStorage.setItem('qa-startup',String(enabled));return structuredClone(state);}
export const prepareGameBackgroundTools=async()=>structuredClone(state);
export const pickGameBackgroundMedia=async()=>null;
export const isBackgroundImage=()=>true;
export const inspectBackgroundVideo=async()=>({});
export const backgroundMediaUrl=()=>'';
export const previewBackgroundVideoFrame=async()=>'';
export const applyGameBackground=async()=>structuredClone(state);
export const restoreGameBackground=async()=>structuredClone(state);
`;
const server=await createServer({root,cacheDir:path.join(out,'.vite-switch'),optimizeDeps:{entries:['scripts/review-game-background.tsx']},server:{host:'127.0.0.1',port:1487,strictPort:true,watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},
 plugins:[{name:'startup-switch-fixture',enforce:'pre',resolveId(id,importer){if(id.endsWith('/lib/game-background')&&/\/(GameBackgroundSettings|BackgroundVideoEditor)\.tsx$/.test(importer??''))return '\0startup-switch-fixture';},load(id){if(id==='\0startup-switch-fixture')return fixture;},configureServer(vite){vite.middlewares.use('/startup-review',async(req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await vite.transformIndexHtml('/startup-review','<!doctype html><html lang="zh"><meta charset="utf-8"><style>body{height:auto;min-height:100dvh;overflow:auto;padding:20px;background:#0b1420}main{max-width:1300px;margin:auto}</style><div id="root"></div><script type="module" src="/scripts/review-game-background.tsx"></script></html>'));});}}]});
await server.listen();
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const p=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'}),report={passed:false,checks:[],sizes:[],errors:[],scope:'真实React组件；IPC为明确隔离夹具，真实双配置另由Rust验证'};
p.on('pageerror',e=>report.errors.push(e.message));
try{
 await p.goto('http://127.0.0.1:1487/startup-review');
 const region=p.getByRole('region',{name:'游戏启动画面'}),toggle=region.getByRole('switch',{name:'播放游戏启动视频'});
 await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');assert.equal(await p.getByRole('region',{name:'游戏菜单背景'}).getByRole('switch').count(),0);
 await toggle.focus();await p.keyboard.press('Space');await p.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-busy')==='true');assert.equal(await toggle.isDisabled(),true);await p.getByText('正在保存',{exact:true}).waitFor();
 await p.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-checked')==='true');await p.screenshot({path:path.join(out,'启动视频开关-开启.png'),fullPage:true});
 await p.reload();await p.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-checked')==='true');report.checks.push('开关位于启动视频卡片，Space开启、保存中禁用及刷新恢复正确');
 await p.evaluate(()=>window.backgroundFixture.fail=true);await toggle.click();await p.getByRole('alert').waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'true');assert.equal(await p.evaluate(()=>localStorage.getItem('qa-startup')),'true');report.checks.push('保存失败保留原开关状态和持久值，显示错误');
 await p.evaluate(()=>window.backgroundFixture.fail=false);await toggle.focus();await p.keyboard.press('Enter');await p.waitForFunction(()=>document.querySelector('[role=switch]')?.getAttribute('aria-checked')==='false');await p.screenshot({path:path.join(out,'启动视频开关-关闭.png'),fullPage:true});
 for(const size of [{width:960,height:540},{width:1280,height:720},{width:1600,height:960},{width:390,height:844}]){await p.setViewportSize(size);await toggle.scrollIntoViewIfNeeded();const g=await toggle.boundingBox();assert.ok(g.x>=0&&g.x+g.width<=size.width&&g.y>=0&&g.y+g.height<=size.height);assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));report.sizes.push(size);}
 report.checks.push('Enter关闭，四尺寸按钮可见且页面无横向溢出');assert.deepEqual(report.errors,[]);report.passed=true;
}finally{await browser.close();await server.close();await fs.writeFile(path.join(out,'switch-ui-verification.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report));
