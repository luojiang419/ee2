import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const root=path.resolve(import.meta.dirname,'..'),evidence=path.resolve(root,'../../../临时验收/20261025-武备库科技树重整');
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--enable-unsafe-swiftshader']});
const page=await browser.newPage({viewport:{width:1280,height:800},reducedMotion:'reduce'});
const errors=[],failed=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400&&!r.url().endsWith('favicon.ico'))failed.push({status:r.status(),url:r.url()});});
const report={passed:false,checks:[]};
async function ready(model){await page.waitForFunction(expected=>{const c=document.querySelector('.armory-stage-viewport canvas');return c?.dataset.nativeReady==='true'&&(!expected||c.dataset.nativeModel===expected);},model,{timeout:90000});}
try{
 await page.goto('http://127.0.0.1:1434/armory-review?libraryTest=armory101-ui');
 await page.getByRole('button',{name:'打开帝国武备库'}).click();await ready();
 await page.getByRole('tab',{name:'防空',exact:true}).click();
 await page.getByRole('button',{name:'1',exact:true}).click();
 await page.getByText('没有匹配的单位',{exact:true}).waitFor();await page.locator('.armory-no-selection').waitFor();assert.equal(await page.locator('.armory-unit-card').count(),0);
 await page.screenshot({path:path.join(evidence,'01-1时代无防空车.png')});report.checks.push('1时代防空列表为空');
 await page.getByRole('tab',{name:'全部',exact:true}).click();
 assert.equal(await page.locator('.armory-unit-card').filter({hasText:'防空半履带车'}).count(),0);
 await page.getByRole('button',{name:'全部',exact:true}).click();
 const search=page.getByRole('textbox',{name:'搜索武备库单位'});await search.fill('防空半履带车');
 await page.getByRole('button',{name:'检视防空半履带车（LightArtillery2，时代11）',exact:true}).click();await ready();
 assert.equal(await page.getByRole('button',{name:'检视防空半履带车（LightArtillery2，时代11）',exact:true}).count(),1);assert.match(await page.locator('.armory-unit-groups').innerText(),/第 11 时代/);
 await page.screenshot({path:path.join(evidence,'02-11时代防空半履带车.png')});report.checks.push('防空半履带车仅有11时代生产档案');
 await page.getByRole('checkbox',{name:'包含辅助定义'}).check();
 assert.match(await page.locator('.armory-unit-groups').innerText(),/辅助 \/ 未启用定义/);
 assert.equal(await page.locator('.armory-era-group').filter({has:page.getByRole('heading',{name:/第 1 时代/})}).count(),0);
 await page.getByRole('checkbox',{name:'包含辅助定义'}).uncheck();report.checks.push('占位与英雄定义单独归档');
 await search.fill('中国62式轻型坦克');await page.getByRole('button',{name:'检视中国62式轻型坦克（T99A，时代13）',exact:true}).click();await ready('type62.nifcache');
 assert.match(await page.getByRole('definition').allTextContents().then(x=>x.join(',')),/4397/);
 await page.getByRole('navigation',{name:'单位时代升级链'}).getByRole('button',{name:/第14时代.*99式坦克/}).click();await ready('t99a2.nifcache');
 assert.match(await page.locator('.armory-stats').innerText(),/5276/);assert.equal(await search.inputValue(),'');
 await page.screenshot({path:path.join(evidence,'03-62式到99式升级与属性.png')});report.checks.push('62式到99式链跳转、属性与真实模型一致');
 await search.fill('提康德罗加级巡洋舰');await page.getByRole('button',{name:'检视提康德罗加级巡洋舰（Ticonderoga，时代14）',exact:true}).click();await ready('ticonderogacruiser14.nifcache');
 await page.screenshot({path:path.join(evidence,'04-14时代提康德罗加.png')});report.checks.push('14时代提康德罗加真实船体');
 await page.getByRole('tab',{name:'步兵',exact:true}).click();await search.fill('');await page.getByRole('button',{name:'1',exact:true}).click();await page.getByRole('combobox',{name:'武备库国家类别'}).selectOption('chinese');
 await page.getByRole('button',{name:'检视弓箭手（LightInfantry，时代1）',exact:true}).click();await ready('lli1_bowman_fe.nifcache');
 assert.equal(await page.getByRole('combobox',{name:'单位模型样式'}).inputValue(),'lli1_bowman_fe.nifcache');report.checks.push('中国筛选包含通用步兵并使用东亚样式');
 for(const size of [{width:960,height:540},{width:1280,height:720},{width:1600,height:960}]){
  await page.setViewportSize(size);
  const geometry=await page.locator('dialog').evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,overflow:el.scrollWidth-el.clientWidth};});
  assert.ok(geometry.x>=0&&geometry.y>=0&&geometry.right<=size.width+1&&geometry.bottom<=size.height+1&&geometry.overflow<=1,JSON.stringify(geometry));
  await page.screenshot({path:path.join(evidence,`05-尺寸-${size.width}x${size.height}.png`)});
 }
 report.checks.push('960×540、1280×720和1600×960窗口边界通过');
 assert.deepEqual(errors,[]);assert.deepEqual(failed,[]);
 report.passed=true;
}finally{report.pageErrors=errors;report.failedRequests=failed;await fs.writeFile(path.join(evidence,'browser-verification.json'),JSON.stringify(report,null,2));await browser.close();}
console.log(JSON.stringify(report,null,2));
