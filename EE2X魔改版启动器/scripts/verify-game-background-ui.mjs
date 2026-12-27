// 独立浏览器验证真实React组件；文件选择和原生IPC使用明确标识的夹具，不作为游戏播放证据。
import {createServer} from 'vite';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(root, '../../../临时验收/20261025-武备库与游戏背景设置/ui');
await fs.mkdir(output, {recursive:true});
const fixture = `
const item = target => ({target,relativePath:target==='menu'?'movies_ee2x/fe_loop_EE2X.bik':'movies_ee2x/SierraLogo_EE2X.bik',available:true,customized:false,sourceName:'',backupAvailable:false,sha256:'',width:1280,height:720,frameRate:24,duration:15});
const state={gameDir:'G:/隔离游戏',startupAnimationEnabled:false,startup:item('startup'),menu:item('menu'),tools:{ffmpegAvailable:false,binkEncoderAvailable:false,licenseAccepted:false,message:''}};
window.backgroundFixture={state,next:'C:/用户的图片/山河风景.png',fail:false,calls:[]};
export const loadGameBackgroundSettings=async()=>structuredClone(state);
export const setGameStartupAnimation=async enabled=>{state.startupAnimationEnabled=enabled;return structuredClone(state);};
export const inspectBackgroundVideo=async sourcePath=>({sourcePath,width:640,height:360,duration:240});
export const backgroundMediaUrl=()=>'/fixture-unplayable.bik';
export const previewBackgroundVideoFrame=async()=> 'data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="navy"/></svg>');
export const prepareGameBackgroundTools=async()=>{window.backgroundFixture.calls.push({operation:'prepare'});state.tools={ffmpegAvailable:true,binkEncoderAvailable:true,licenseAccepted:true,message:''};return structuredClone(state);};
export const pickGameBackgroundMedia=async()=>window.backgroundFixture.next;
export const isBackgroundImage=value=>/\\.(png|jpe?g|webp|bmp)$/i.test(value);
export async function applyGameBackground(target,sourcePath,imageDuration){window.backgroundFixture.calls.push({operation:'apply',target,sourcePath,imageDuration});await new Promise(r=>setTimeout(r,350));if(window.backgroundFixture.fail)throw Error('测试转换失败：原背景保持完整');Object.assign(state[target],{customized:true,backupAvailable:true,sourceName:sourcePath.split('/').pop()});return structuredClone(state);}
export async function restoreGameBackground(target){window.backgroundFixture.calls.push({operation:'restore',target});await new Promise(r=>setTimeout(r,100));state[target]=item(target);return structuredClone(state);}`;
const server = await createServer({root, cacheDir:path.join(output,'.vite-legacy'), optimizeDeps:{entries:['scripts/review-game-background.tsx']}, server:{host:'127.0.0.1',port:1475,strictPort:true,
  watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},
  plugins:[{name:'game-background-ui-fixture',enforce:'pre',
    resolveId(id,importer){if(id.endsWith('/lib/game-background')&&/\/(GameBackgroundSettings|BackgroundVideoEditor)\.tsx$/.test(importer??''))return '\0background-fixture';},
    load(id){if(id==='\0background-fixture')return fixture;},
    configureServer(vite){vite.middlewares.use('/background-review',async(req,res)=>{
      res.setHeader('Content-Type','text/html; charset=utf-8');
      res.end(await vite.transformIndexHtml('/background-review',`<!doctype html><html lang="zh"><meta charset="utf-8"><title>游戏背景设置UI隔离验收</title><style>body{margin:0;padding:18px;box-sizing:border-box;background:#0c131c;color:#e0e8ef}main{max-width:1300px;margin:auto}</style><div id="root"></div><script type="module" src="/scripts/review-game-background.tsx"></script></html>`));
    });}
  }]});
await server.listen();
const require = createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium} = require('playwright');
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page = await browser.newPage();
const report = {passed:false,scope:'真实React组件+隔离IPC夹具；不证明编码及游戏播放',cases:[],checks:[],errors:[]};
page.on('pageerror',error=>report.errors.push(error.message));
try {
  await page.goto('http://127.0.0.1:1475/background-review');
  await page.getByRole('region',{name:'游戏菜单背景'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'下载并准备转换工具'}).isDisabled(),true);
  await page.getByRole('checkbox').check();
  await page.getByRole('button',{name:'下载并准备转换工具'}).click();
  await page.getByText('转换工具已就绪，可以应用喜欢的图片或视频。',{exact:true}).waitFor();
  for(const size of [{width:960,height:540},{width:1280,height:720},{width:1600,height:960}]){
    await page.setViewportSize(size);
    const geometry=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,cards:[...document.querySelectorAll('.game-background-card')].map(e=>{const r=e.getBoundingClientRect();return{x:r.x,right:r.right,width:r.width};})}));
    assert.equal(geometry.overflow,false);assert.ok(geometry.cards.every(c=>c.x>=0&&c.right<=size.width));
    await page.screenshot({path:path.join(output,`背景设置-${size.width}x${size.height}.png`),fullPage:true});report.cases.push({size,...geometry});
  }
  const startup=page.getByRole('region',{name:'游戏启动画面'}),menu=page.getByRole('region',{name:'游戏菜单背景'});
  await startup.getByRole('button',{name:'选择图片或视频'}).click();
  await startup.getByRole('combobox',{name:'游戏启动画面图片时长'}).selectOption('15');
  await startup.getByRole('button',{name:'应用启动画面'}).click();
  assert.equal(await menu.getByRole('button',{name:'选择图片或视频'}).isDisabled(),true);
  await page.getByText('游戏启动画面已应用，下次启动游戏生效。',{exact:true}).waitFor();
  const calls=await page.evaluate(()=>window.backgroundFixture.calls);
  assert.deepEqual(calls[1],{operation:'apply',target:'startup',sourcePath:'C:/用户的图片/山河风景.png',imageDuration:15});
  assert.match(await startup.innerText(),/已自定义/);assert.match(await menu.innerText(),/游戏原版/);
  await startup.getByRole('button',{name:'恢复原版'}).click();await page.getByText('游戏启动画面已恢复原版，下次启动游戏生效。',{exact:true}).waitFor();
  assert.equal(await startup.getByRole('button',{name:'恢复原版'}).isDisabled(),true);
  await page.evaluate(()=>{window.backgroundFixture.next='D:/长文件名称/'+'自定义菜单背景'.repeat(30)+'.mp4';window.backgroundFixture.fail=true;});
  await menu.getByRole('button',{name:'选择图片或视频'}).click();assert.equal(await menu.getByRole('combobox').count(),0);
  await page.getByRole('dialog').getByRole('button',{name:'使用此片段'}).click();
  await menu.getByRole('button',{name:'应用菜单背景'}).click();await page.getByRole('alert').filter({hasText:'测试转换失败'}).waitFor();
  assert.match(await menu.innerText(),/游戏原版/);assert.equal(await menu.getByRole('button',{name:'应用菜单背景'}).isEnabled(),true);
  await page.evaluate(()=>{window.backgroundFixture.fail=false;});await menu.getByRole('button',{name:'应用菜单背景'}).click();await page.getByText('游戏菜单背景已应用，下次启动游戏生效。',{exact:true}).waitFor();
  await page.setViewportSize({width:960,height:540});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  report.checks.push('未勾选许可不能下载，工具准备后方可应用','3种窗口无横向溢出','图片时长正确传入startup，menu独立','转换时禁用重复操作','恢复后更新状态与按钮','视频隐藏图片时长','失败保留选择并可重试','长中文路径不撑破窗口');
  assert.deepEqual(report.errors,[]);report.passed=true;
} catch(error) {
  report.failure={message:String(error),calls:await page.evaluate(()=>window.backgroundFixture),body:await page.locator('body').innerText()};
  await page.screenshot({path:path.join(output,'failure.png'),fullPage:true});
  throw error;
} finally {await browser.close();await server.close();await fs.writeFile(path.join(output,'ui-verification.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify(report,null,2));


