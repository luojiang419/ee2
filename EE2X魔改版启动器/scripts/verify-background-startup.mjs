import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const out=path.resolve(import.meta.dirname,'../../../../临时验收/20261027-背景启动与视频开关');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']});
const report={passed:false,cases:[],errors:[]};
try{
 for(const id of ['game99a','j20','type055','shandong']){
  const page=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});
  const requests=[];page.on('pageerror',e=>report.errors.push(e.message));page.on('requestfinished',async req=>{if(/\.glb|aircraft-effects|__game-assets/.test(req.url()))requests.push({url:new URL(req.url()).pathname,timing:req.timing()});});
  const began=performance.now();await page.goto(`http://127.0.0.1:1486/equipment-review?preview=${id}`);
  await page.waitForFunction(m=>{const host=document.querySelector('.tank-background-host');return host?.dataset.ready==='true'&&host.dataset.assetSource==='game'&&host.querySelector('canvas')&&Number(host.dataset.triangles)>0;},id,{timeout:120000});
  const milliseconds=performance.now()-began;
  await page.getByRole('button',{name:'更换背景',exact:true}).click();await page.locator('.model-preview-loading').waitFor({state:'hidden',timeout:60000});
  assert.equal(await page.getByRole('dialog').count(),1);
  report.cases.push({id,milliseconds,requests});await page.screenshot({path:path.join(out,`${process.env.EE2X_BACKGROUND_REPORT||'final'}-${id}.png`)});await page.close();
 }
 if(process.env.EE2X_BACKGROUND_REPORT!=='baseline'){
  const p=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:'reduce'});let releaseEffects;
  const effectsGate=new Promise(resolve=>releaseEffects=resolve);let waiting=false;
  p.on('pageerror',e=>report.errors.push(e.message));
  await p.route('**/armory/aircraft-effects/catalog.json',async route=>{waiting=true;await effectsGate;await route.continue();});
  await p.goto('http://127.0.0.1:1486/equipment-review?preview=j20');
  await p.waitForFunction(()=>document.querySelector('.tank-background-host')?.dataset.ready==='true',{timeout:30000});
  assert.ok(waiting,'已请求可选尾迹');assert.equal(await p.locator('.tank-background-host').getAttribute('data-exhaust-mounts'),'0');
  releaseEffects();await p.waitForFunction(()=>Number(document.querySelector('.tank-background-host')?.dataset.exhaustMounts)>0,{timeout:30000});
  report.deferredExhaust='尾迹响应被暂停时机体已就绪，恢复后原生尾迹自动接入';await p.close();
 }
 assert.deepEqual(report.errors,[]);report.passed=true;
}finally{await browser.close();await fs.writeFile(path.join(out,`${process.env.EE2X_BACKGROUND_REPORT||'final'}-ui.json`),JSON.stringify(report,null,2));}
console.log(JSON.stringify({passed:report.passed,cases:report.cases.map(c=>({id:c.id,milliseconds:c.milliseconds})),errors:report.errors}));
