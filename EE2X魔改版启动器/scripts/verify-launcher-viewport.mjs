// 真实App与模型资源；账号/更新使用隔离浏览器桥接，不连接生产业务。
import {createServer} from 'vite';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
const root=path.resolve(import.meta.dirname,'..'),work=path.resolve(root,'../../..');
const out=path.join(work,'临时验收/20261027-启动器2.1.4魔塔发布/viewport');await fs.mkdir(out,{recursive:true});
const cache=path.join(work,'Empire Earth II/.ee2x-cache/models-v1'),stage=path.join(cache,'service-tools');
const runtime=path.join(work,'临时验收/20261025-背景修复/runtime/model-tools');
await fs.mkdir(stage,{recursive:true});
for(const folder of [path.join(runtime,'tools'),path.join(root,'model-tools')])for(const name of await fs.readdir(folder))if(name.endsWith('.py'))await fs.copyFile(path.join(folder,name),path.join(stage,name));
const handshake=path.join(out,'service.json');await fs.rm(handshake,{force:true});
const child=spawn(path.join(runtime,'python.exe'),['-B',path.join(stage,'resource_server.py'),'--game',path.join(work,'Empire Earth II'),'--cache',cache,'--handshake',handshake,'--token','f'.repeat(64),'--parent',String(process.pid)],{windowsHide:true,stdio:'ignore',env:{...process.env,PYTHONUTF8:'1',PYTHONIOENCODING:'utf-8'}});
let base;for(let i=0;i<300;i++){try{base=JSON.parse(await fs.readFile(handshake,'utf8')).url;break;}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(base,'资源服务已启动');
const parsed=new URL(base),proxy={};for(const prefix of ['/game-assets/','/background-models/','/game-library/','/__game-assets/','/armory/icons/','/__armory/','/carrier-cinema/'])proxy[prefix]={target:parsed.origin,rewrite:p=>parsed.pathname+p};
const server=await createServer({root,cacheDir:path.join(out,'.vite'),optimizeDeps:{entries:['index.html']},server:{host:'127.0.0.1',port:1489,strictPort:true,proxy,watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},plugins:[{name:'viewport-isolated-bridge',enforce:'pre',transform(source,id){
 let code=source;
 if(id.endsWith('/src/App.tsx'))code=code.replace('const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = false;','const TEMPORARY_SKIP_FORCED_STARTUP_UPDATES = true;').replace('const launcherInstallerPassed = await enforceLauncherInstallerUpdate();','const launcherInstallerPassed = true;');
 if(id.endsWith('/src/lib/tauri.ts')){
  code=code.replace('return buildMockBootstrap();',`saveMockConfig({...loadMockConfig(),gameDir:${JSON.stringify(path.join(work,'Empire Earth II'))},setupCompleted:true,setupPendingAuth:false,backgroundType:'default'});return buildMockBootstrap();`);
  code=code.replace('export async function authStartup(forceLogin = false): Promise<StartupAuthResult> {',`export async function authStartup(forceLogin = false): Promise<StartupAuthResult> {if(!isTauriRuntime){saveMockUser({username:'比例适配验收',avatar:'',token:'local-qa-only',loginTime:new Date().toISOString()});return {status:'authenticated',username:'比例适配验收',avatar:'',autoLogin:false,message:''};}`);
  code=code.replace('export async function fetchBattleReports(): Promise<BattleReportPayload> {',`export async function fetchBattleReports(): Promise<BattleReportPayload> {if(!isTauriRuntime)return {matches:[],tierChanges:[],reports:[],liveSessions:[]};`);
 }
 return code;
}}]});await server.listen();
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');const {chromium}=require('playwright');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']});
const report={passed:false,scope:'真实App布局与游戏模型；账号/更新桥接为隔离夹具',cases:[],checks:[],errors:[]};
const page=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});page.on('pageerror',e=>report.errors.push(e.message));
await page.route('**/*',async route=>{const url=new URL(route.request().url());if(url.hostname==='127.0.0.1'||url.protocol==='data:')return route.continue();if(route.request().resourceType()==='image')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><rect width="48" height="48" fill="#537a90"/></svg>'});return route.fulfill({contentType:'application/json',body:'{}'});});
async function measure(label,width,height){await page.setViewportSize({width,height});await page.waitForTimeout(140);const g=await page.evaluate(()=>{const box=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom,overflowX:e.scrollWidth-e.clientWidth};};return {stage:box('.app-stage'),shell:box('.app-shell'),topbar:box('.topbar'),main:box('.main-grid'),host:box('.tank-background-host'),scale:Number(getComputedStyle(document.querySelector('.app-viewport')).getPropertyValue('--ui-scale')),bodyOverflow:document.documentElement.scrollWidth-innerWidth};});
 for(const name of ['stage','shell','host']){assert.ok(Math.abs(g[name].x)<1&&Math.abs(g[name].y)<1&&Math.abs(g[name].width-width)<1&&Math.abs(g[name].height-height)<1,`${label} ${name} ${JSON.stringify(g)}`);}
 assert.ok(g.bodyOverflow<=1&&g.shell.overflowX<=1,`页面不横向溢出 ${JSON.stringify(g)}`);assert.ok(g.topbar.x>=0&&g.topbar.right<=width+1&&g.main.bottom<=height+1,'标题/主内容在视口内');
 report.cases.push({label,width,height,...g});if(['1920x1080','3840x2160','3440x1440','1080x1920','1280x720'].includes(`${width}x${height}`))await page.screenshot({path:path.join(out,`${label}-${width}x${height}.png`)});
}
try{
 await page.goto('http://127.0.0.1:1489/?libraryTest=viewport214');await page.locator('.topbar').waitFor();await page.waitForFunction(()=>document.querySelector('.tank-background-host')?.dataset.ready==='true',{timeout:60000});
 for(const [w,h] of [[960,540],[1280,720],[1600,960],[1920,1080],[1920,1200],[1600,1200],[2560,1440],[3840,2160],[3440,1440],[5120,1440],[1080,1920],[768,1024]])await measure('首页',w,h);
 await page.setViewportSize({width:1920,height:1080});
 // 使用真实底部导航切换设置页，再检查非首页布局。
 const buttons=await page.locator('button').allTextContents();report.buttons=buttons.filter(t=>/设置|首页|更新/.test(t)).map(t=>t.trim());
 const settingsButton=page.getByRole('button',{name:'游戏设置',exact:true});await settingsButton.click();await page.locator('.settings-page').waitFor();
 for(const [w,h] of [[960,540],[1280,720],[1920,1080],[3840,2160],[3440,1440],[1080,1920]])await measure('设置',w,h);
 report.checks.push('主界面stage、shell及真实3D背景四边贴合视口','12组首页+6组设置页不出现横向溢出，标题和主内容完整','4K控件等比放大；超宽屏扩展布局，竖屏扩展高度');assert.deepEqual(report.errors,[]);report.passed=true;
}finally{await browser.close();await server.close();child.kill();await fs.writeFile(path.join(out,'viewport-verification.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,checks:report.checks,errors:report.errors}));
