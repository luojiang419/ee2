import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const out=process.env.EE2X_ARMORY_REVIEW_OUT||path.resolve(import.meta.dirname,'../../../../临时验收/20261027-武备库全屏自适应');
const reviewUrl=process.env.EE2X_ARMORY_REVIEW_URL||'http://127.0.0.1:1464/armory-review';
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']});
const report={passed:false,cases:[],checks:[],errors:[]};
async function open(dpr=1){const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:dpr,reducedMotion:'reduce'});page.on('pageerror',e=>report.errors.push(e.message));await page.goto(reviewUrl);const began=performance.now();await page.getByRole('button',{name:'打开帝国武备库'}).click();await ready(page);(report.firstFrames??=[]).push({dpr,milliseconds:performance.now()-began});return page;}
async function ready(p,model){await p.waitForFunction(m=>{const c=document.querySelector('.armory-canvas-wrap canvas');return c?.dataset.nativeReady==='true'&&(!m||c.dataset.nativeModel===m);},model,{timeout:120000});await p.waitForFunction(()=>!document.querySelector('.war-chronicle'));}
async function measure(p,size,dpr){await p.setViewportSize(size);await p.waitForTimeout(200);const g=await p.evaluate(()=>{const box=s=>{const e=document.querySelector(s),r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height,overflowX:e.scrollWidth-e.clientWidth};};return {window:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio},dialog:box('.armory-dialog'),close:box('.armory-header>button'),list:box('.armory-browser'),stage:box('.armory-stage-area'),viewport:box('.armory-stage-viewport'),info:box('.armory-info-inner'),infoBox:box('.armory-preview-info'),canvas:box('.armory-canvas-wrap canvas'),subject:box('.armory-canvas-wrap'),controls:box('.armory-motion-controls'),chain:box('.armory-tech-chain'),fit:document.querySelector('canvas').dataset.nativeFitDistance,bodyOverflow:document.documentElement.scrollWidth-innerWidth};});
 assert.ok(Math.abs(g.dialog.x)<1&&Math.abs(g.dialog.y)<1&&Math.abs(g.dialog.width-size.width)<1&&Math.abs(g.dialog.height-size.height)<1,`四边贴合 ${JSON.stringify(g)}`);
 assert.ok(g.dialog.overflowX<=1&&g.bodyOverflow<=1&&g.controls.overflowX<=1,`无横向溢出 ${JSON.stringify(g)}`);
 assert.ok(g.close.x>=0&&g.close.right<=size.width&&g.close.y>=0&&g.close.bottom<=size.height,'关闭按钮在窗口内');
 assert.ok(g.info.right<=g.infoBox.right+1&&g.info.bottom<=g.infoBox.bottom+1&&g.info.right<=g.subject.x+1,`属性在独立区域内 ${JSON.stringify(g)}`);
 assert.ok(g.canvas.width>80&&g.canvas.height>70&&Number(g.fit)>0,'真实画布具有可用尺寸并自动取景');
 if(size.width>580&&size.height>500)assert.ok(g.chain.bottom<=size.height,'常规屏幕底部操作完整可见');
 else {await p.locator('.armory-tech-chain').scrollIntoViewIfNeeded();const r=await p.locator('.armory-tech-chain').boundingBox();assert.ok(r.y>=0&&r.y+r.height<=size.height+1,'极小屏底部操作可滚动访问');await p.locator('.armory-stage-area').evaluate(e=>e.scrollTop=0);}
 report.cases.push({size,dpr,...g});
 if(['3840x2160','5120x1440','1080x1920','390x844','960x540'].includes(`${size.width}x${size.height}`))await p.screenshot({path:path.join(out,`全屏-${size.width}x${size.height}-dpi${dpr}.png`)});
}
try{
 const p=await open();const search=p.getByRole('textbox',{name:'搜索武备库单位'});
 await search.fill('单甲板捕鱼船');await p.locator('.armory-unit-card').filter({hasText:'单甲板捕鱼船'}).first().click();await ready(p);
 for(const [width,height] of [[960,540],[1280,720],[1600,960],[1920,1080],[1920,1200],[1600,1200],[2560,1440],[3840,2160],[3840,2081],[3440,1440],[5120,1440],[1080,1920],[768,1024],[600,960],[580,960],[390,844],[320,640],[1280,400]])await measure(p,{width,height},1);
 report.checks.push('真实捕鱼船18组视口：四边贴合、关闭/操作可达、无页面横向溢出，画布与属性同步适配');
 await p.setViewportSize({width:1280,height:720});await search.fill('中国62式轻型坦克');await p.locator('.armory-unit-card').filter({hasText:'中国62式轻型坦克'}).first().click();await ready(p,'type62.nifcache');
 await p.getByRole('navigation',{name:'单位时代升级链'}).getByRole('button',{name:/第14时代.*99式坦克/}).click();await ready(p,'t99a2.nifcache');assert.match(await p.locator('.armory-stats').innerText(),/5276/);
 await p.getByRole('button',{name:'暂停单位动作',exact:true}).click();assert.equal(await p.locator('.armory-canvas-wrap canvas').getAttribute('data-animation-paused'),'true');await p.getByRole('button',{name:'播放单位动作',exact:true}).click();
 await p.keyboard.press('Escape');await p.getByRole('button',{name:'打开帝国武备库'}).click();await ready(p);await measure(p,{width:2560,height:1440},1);report.checks.push('搜索切换、62式到99式升级与属性5276、暂停/播放、Esc关闭再打开正常');await p.close();
 for(const dpr of [1.25,1.5,2]){const q=await open(dpr);await measure(q,{width:1920,height:1080},dpr);await measure(q,{width:1280,height:720},dpr);await q.close();}
 report.checks.push('125%/150%/200%像素密度各两组窗口正常');assert.deepEqual(report.errors,[]);report.passed=true;
}finally{await browser.close();await fs.writeFile(path.join(out,'fullscreen-verification.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,checks:report.checks,errors:report.errors}));
