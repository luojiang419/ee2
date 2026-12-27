import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright'),root=path.resolve(import.meta.dirname,'..'),out=path.resolve(root,'../../../临时验收/20261025-预览背景统一');
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:720}}),report={passed:false,cases:[],errors:[],checks:[]};
page.on('pageerror',e=>report.errors.push(e.message));
let release;const pending=new Promise(resolve=>{release=resolve;});
await page.route('**/__armory/load',async route=>{await pending;await route.continue();});
async function ready(){await page.waitForFunction(()=>document.querySelector('.armory-canvas-wrap canvas')?.dataset.nativeReady==='true',{},{timeout:120000});await page.locator('.armory-model-loading').waitFor({state:'detached',timeout:15000});}
try{
 await page.goto('http://127.0.0.1:1474/armory-review');await page.getByRole('button',{name:'打开帝国武备库'}).click();
 await page.locator('.armory-model-loading iframe').waitFor();
 assert.equal(await page.evaluate(()=>{const info=document.querySelector('.armory-preview-info').getBoundingClientRect();return !!document.elementFromPoint(info.x+10,info.y+10)?.closest('.armory-model-loading');}),true);
 assert.equal(await page.locator('.war-chronicle-label').count(),0);const loadingFrame=await page.locator('.armory-model-loading iframe').elementHandle();const frame=await loadingFrame.contentFrame();await frame.waitForFunction(()=>document.body.textContent.includes('正在读取单位档案'));await page.screenshot({path:path.join(out,'只保留动画内的大字.png')});report.checks.push('加载长卷仍覆盖属性层，移除重复小字且保留动画内大字');release();await ready();await page.unroute('**/__armory/load');
 const search=page.getByRole('textbox',{name:'搜索武备库单位'});
 for(const unit of [{query:'FishingShip',name:'捕鱼船'},{query:'中国62式轻型坦克',name:'坦克'},{query:'LightInfantry',name:'步兵'}]){
  await search.fill(unit.query);await page.locator('.armory-unit-card').first().click();await ready();
  for(const size of [{width:960,height:540},{width:1280,height:720},{width:1600,height:960}]){
   await page.setViewportSize(size);await page.waitForTimeout(250);
   const state=await page.evaluate(()=>{const box=s=>{const r=document.querySelector(s).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};},canvas=document.querySelector('.armory-canvas-wrap canvas'),frame=document.querySelector('.armory-stage-viewport');return {frame:box('.armory-stage-viewport'),canvas:box('.armory-canvas-wrap canvas'),subject:box('.armory-canvas-wrap'),info:box('.armory-preview-info'),border:frame.clientLeft,subjectProjection:JSON.parse(canvas.dataset.nativeSubjectViewport),aspect:Number(canvas.dataset.nativeViewportAspect),model:canvas.dataset.nativeModel,service:canvas.dataset.serviceEnvironment,infoBackground:getComputedStyle(document.querySelector('.armory-preview-info')).backgroundColor};});
   assert.ok(Math.abs(state.canvas.x-state.frame.x-state.border)<1);assert.ok(Math.abs(state.canvas.y-state.frame.y-state.border)<1);assert.ok(Math.abs(state.canvas.right-state.frame.right+state.border)<1);assert.ok(Math.abs(state.canvas.bottom-state.frame.bottom+state.border)<1);
   assert.ok(state.info.right<=state.subject.x+1);assert.ok(Math.abs(state.aspect-state.subject.width/state.subject.height)<.001);assert.ok(state.subjectProjection.x>100);assert.equal(state.infoBackground,'rgba(0, 0, 0, 0)');
   if(size.width===1280)await page.screenshot({path:path.join(out,`${unit.name}-背景统一.png`)});
   report.cases.push({unit:unit.name,size,...state});
  }
 }
 await page.setViewportSize({width:1280,height:720});
 const region=page.locator('.armory-canvas-wrap'),r=await region.boundingBox();await page.mouse.move(r.x+r.width*.65,r.y+r.height*.55);await page.mouse.down();await page.mouse.move(r.x+r.width*.5,r.y+r.height*.6,{steps:6});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('.armory-canvas-wrap canvas').dataset.nativeRotationSuspended==='true');await page.getByRole('button',{name:'恢复武备库视角'}).click();
 report.checks.push('三种真实单位×三尺寸：同一画布覆盖整个预览框，信息面板透明，模型取景区域仍在右侧','右侧拖动与重置可用');assert.deepEqual(report.errors,[]);report.passed=true;
}finally{release();await browser.close();await fs.writeFile(path.join(out,'verification.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,checks:report.checks,errors:report.errors}));
