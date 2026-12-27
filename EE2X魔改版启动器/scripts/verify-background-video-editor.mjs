// 真实React/HTML视频交互；原生IPC使用明确的隔离夹具，转码由Rust集成测试独立验证。
import {createServer} from 'vite';
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const root = path.resolve(import.meta.dirname, '..');
const evidence = path.resolve(root, '../../../临时验收/20261025-背景视频裁剪与启动开关');
const media = await fs.readFile(path.join(evidence, '长视频-时间与取景验证.mp4'));
const frame = await fs.readFile(path.join(evidence, 'fallback-frame.jpg'));
const fixture = `
const item=target=>({target,relativePath:'movies/'+target+'.bik',available:true,customized:false,sourceName:'',backupAvailable:false,sha256:'',width:1280,height:720,frameRate:24,duration:1});
const state={gameDir:'G:/隔离游戏',startupAnimationEnabled:false,startup:item('startup'),menu:item('menu'),tools:{ffmpegAvailable:false,binkEncoderAvailable:false,licenseAccepted:false,message:''}};
window.backgroundFixture={state,next:'G:/测试/长视频.mp4',calls:[],fail:false};
export const loadGameBackgroundSettings=async()=>structuredClone(state);
export const setGameStartupAnimation=async enabled=>{window.backgroundFixture.calls.push({operation:'toggle',enabled});state.startupAnimationEnabled=enabled;return structuredClone(state);};
export const prepareGameBackgroundTools=async()=>{state.tools={ffmpegAvailable:true,binkEncoderAvailable:true,licenseAccepted:true,message:''};return structuredClone(state);};
export const pickGameBackgroundMedia=async()=>window.backgroundFixture.next;
export const isBackgroundImage=value=>/\\.(png|jpe?g|webp|bmp)$/i.test(value);
export const inspectBackgroundVideo=async sourcePath=>({sourcePath,width:640,height:360,duration:240});
export const backgroundMediaUrl=path=>path.endsWith('.bik')?'/unplayable.bik':'/qa-long-video.mp4';
export const previewBackgroundVideoFrame=async(sourcePath,time)=>{window.backgroundFixture.calls.push({operation:'frame',sourcePath,time});return '/qa-frame.jpg';};
export async function applyGameBackground(target,sourcePath,imageDuration,videoEdit){window.backgroundFixture.calls.push({operation:'apply',target,sourcePath,imageDuration,videoEdit});if(window.backgroundFixture.fail)throw Error('隔离测试：转换失败');Object.assign(state[target],{customized:true,backupAvailable:true,sourceName:sourcePath.split('/').pop()});return structuredClone(state);}
export async function restoreGameBackground(target){window.backgroundFixture.calls.push({operation:'restore',target});state[target]=item(target);return structuredClone(state);}
`;
const server = await createServer({root, cacheDir:path.join(evidence,'.vite-editor'), optimizeDeps:{entries:['scripts/review-game-background.tsx']},
  server:{host:'127.0.0.1',port:1477,strictPort:true,watch:{ignored:['**/src-tauri/**','**/output/**','**/dist/**']}},
  plugins:[{name:'background-editor-qa',enforce:'pre',resolveId(id,importer){if(id.endsWith('/lib/game-background')&&/\/(GameBackgroundSettings|BackgroundVideoEditor)\.tsx$/.test(importer??''))return '\0background-editor-qa';},
    load(id){if(id==='\0background-editor-qa')return fixture;},configureServer(vite){vite.middlewares.use(async(req,res,next)=>{
      if(req.url?.startsWith('/qa-long-video.mp4')){
        res.setHeader('Content-Type','video/mp4');res.setHeader('Accept-Ranges','bytes');
        const range=/bytes=(\d+)-(\d*)/.exec(req.headers.range??'');
        const start=range?Number(range[1]):0,end=range&&range[2]?Math.min(Number(range[2]),media.length-1):media.length-1;
        if(start>=media.length){res.statusCode=416;res.end();return;}
        if(range){res.statusCode=206;res.setHeader('Content-Range',`bytes ${start}-${end}/${media.length}`);}
        res.setHeader('Content-Length',end-start+1);res.end(media.subarray(start,end+1));return;
      }
      if(req.url?.startsWith('/qa-frame.jpg')){res.setHeader('Content-Type','image/jpeg');res.end(frame);return;}
      if(req.url?.startsWith('/unplayable.bik')){res.setHeader('Content-Type','application/octet-stream');res.end('fixture for video decode failure');return;}
      if(req.url==='/background-editor-review'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await vite.transformIndexHtml(req.url,'<!doctype html><html lang="zh"><meta charset="utf-8"><title>背景视频编辑隔离验收</title><style>body{margin:0;padding:18px;background:#0c131c;color:#e0e8ef}main{max-width:1300px;margin:auto}</style><div id="root"></div><script type="module" src="/scripts/review-game-background.tsx"></script></html>'));return;}
      next();
    });}}]});
await server.listen();
const require = createRequire('C:/Users/jiang/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json');
const {chromium} = require('playwright');
const browser = await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page = await browser.newPage({viewport:{width:1280,height:720}});
const report={passed:false,scope:'真实React、HTML视频解码/寻址、鼠标键盘；原生IPC为隔离夹具',checks:[],sizes:[],errors:[]};
page.on('pageerror',e=>report.errors.push(e.message));
try {
  await page.goto('http://127.0.0.1:1477/background-editor-review');
  const toggle=page.getByRole('switch',{name:'播放游戏启动视频'});
  await toggle.waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'true');
  await page.getByRole('checkbox').check();await page.getByRole('button',{name:'下载并准备转换工具'}).click();
  const startup=page.getByRole('region',{name:'游戏启动画面'}),menu=page.getByRole('region',{name:'游戏菜单背景'});
  await startup.getByRole('button',{name:'选择图片或视频'}).click();
  let dialog=page.getByRole('dialog',{name:'裁剪背景视频'});await dialog.waitFor();
  await page.waitForFunction(()=>{const v=document.querySelector('video');return v?.readyState>=2&&v.duration===240;});
  await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).fill('240');assert.equal(await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).inputValue(),'60');
  await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('0');assert.equal(await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).inputValue(),'180');
  await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).fill('.01');assert.equal(await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).inputValue(),'0.1');
  await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('202');await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).fill('204');
  const track=dialog.locator('.background-timeline-track');await track.scrollIntoViewIfNeeded();let timelineBounds=await track.boundingBox();
  let thumbX=timelineBounds.x+5.5+(timelineBounds.width-11)*202/240;
  await page.mouse.move(thumbX,timelineBounds.y+7);await page.mouse.down();await page.mouse.move(thumbX+20,timelineBounds.y+7,{steps:4});await page.mouse.up();
  assert.ok(Number(await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).inputValue())>202);
  await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('202');await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).fill('204');
  await track.scrollIntoViewIfNeeded();timelineBounds=await track.boundingBox();thumbX=timelineBounds.x+5.5+(timelineBounds.width-11)*204/240;
  await page.mouse.move(thumbX,timelineBounds.y+23);await page.mouse.down();await page.mouse.move(thumbX+20,timelineBounds.y+23,{steps:4});await page.mouse.up();
  assert.ok(Number(await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).inputValue())>204);
  await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('202');await dialog.getByRole('spinbutton',{name:'视频出点秒数'}).fill('204');
  await dialog.getByRole('slider',{name:'视频画面缩放'}).focus();await page.keyboard.press('Home');for(let n=0;n<100;n++)await page.keyboard.press('ArrowRight');
  assert.equal(await dialog.getByRole('slider',{name:'视频画面缩放'}).inputValue(),'2');
  await dialog.getByRole('slider',{name:'视频水平位置'}).focus();await page.keyboard.press('End');
  await dialog.getByRole('slider',{name:'视频垂直位置'}).focus();await page.keyboard.press('Home');for(let n=0;n<500;n++)await page.keyboard.press('ArrowRight');
  await dialog.getByRole('slider',{name:'时间轴入点'}).focus();await page.keyboard.press('ArrowRight');assert.equal(await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).inputValue(),'202.01');
  await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('202');
  const crop=dialog.locator('.background-crop-frame');let bounds=await crop.boundingBox();
  await page.mouse.move(bounds.x+bounds.width*.5,bounds.y+bounds.height*.5);await page.mouse.down();await page.mouse.move(bounds.x+bounds.width*.5+30,bounds.y+bounds.height*.5+10,{steps:5});await page.mouse.up();
  assert.ok(Number(await dialog.getByRole('slider',{name:'视频水平位置'}).inputValue())<1);
  await dialog.getByRole('slider',{name:'视频水平位置'}).focus();await page.keyboard.press('End');
  await dialog.getByRole('slider',{name:'视频垂直位置'}).focus();await page.keyboard.press('Home');for(let n=0;n<500;n++)await page.keyboard.press('ArrowRight');
  await dialog.getByRole('slider',{name:'视频预览位置'}).focus();await page.keyboard.press('End');
  await page.waitForFunction(()=>document.querySelector('video')?.currentTime>203);
  await dialog.getByRole('button',{name:'播放片段'}).click();await page.waitForFunction(()=>!document.querySelector('video').paused);
  await page.waitForTimeout(550);const current=await dialog.locator('video').evaluate(v=>v.currentTime);assert.ok(current>=202&&current<204);await dialog.getByRole('button',{name:'暂停预览'}).click();
  for(const size of [{width:960,height:540},{width:1280,height:720},{width:1600,height:960}]){
    await page.setViewportSize(size);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    const rectangle=await dialog.boundingBox();assert.ok(rectangle.x>=0&&rectangle.y>=0&&rectangle.x+rectangle.width<=size.width&&rectangle.y+rectangle.height<=size.height+.5);
    await page.screenshot({path:path.join(evidence,`editor-${size.width}.png`)});report.sizes.push(size);
  }
  await crop.screenshot({path:path.join(evidence,'crop-preview-green.png')});
  await dialog.getByRole('button',{name:'使用此片段'}).click();await dialog.waitFor({state:'hidden'});
  assert.match(await startup.innerText(),/03:22.00 — 03:24.00/);
  await startup.getByRole('button',{name:'重新裁剪'}).click();dialog=page.getByRole('dialog');await dialog.getByRole('slider',{name:'视频画面缩放'}).focus();await page.keyboard.press('End');await page.keyboard.press('Escape');
  assert.match(await startup.innerText(),/缩放 200%/);
  await toggle.click();assert.equal(await toggle.getAttribute('aria-checked'),'false');
  await page.evaluate(()=>{window.backgroundFixture.fail=true;});await startup.getByRole('button',{name:'应用启动画面'}).click();await page.getByRole('alert').filter({hasText:'隔离测试'}).waitFor();assert.equal(await startup.getByRole('button',{name:'重新裁剪'}).count(),1);
  await page.evaluate(()=>{window.backgroundFixture.fail=false;});await startup.getByRole('button',{name:'应用启动画面'}).click();await page.getByText('游戏启动画面已应用，下次启动游戏生效。',{exact:true}).waitFor();assert.equal(await toggle.getAttribute('aria-checked'),'false');
  const calls=await page.evaluate(()=>window.backgroundFixture.calls);const applied=calls.filter(c=>c.operation==='apply').at(-1);
  assert.deepEqual(applied.videoEdit,{inPoint:202,outPoint:204,zoom:2,positionX:1,positionY:.5});
  await startup.getByRole('button',{name:'恢复原版'}).click();await page.getByText('游戏启动画面已恢复原版，下次启动游戏生效。',{exact:true}).waitFor();
  await page.evaluate(()=>{window.backgroundFixture.next='G:/测试/fallback.bik';});await menu.getByRole('button',{name:'选择图片或视频'}).click();dialog=page.getByRole('dialog');
  await dialog.getByText(/此格式使用逐帧预览/).waitFor();await dialog.getByRole('spinbutton',{name:'视频入点秒数'}).fill('203');
  await dialog.locator('img[alt="当前时间点视频画面"]').waitFor();await page.waitForFunction(()=>window.backgroundFixture.calls.some(c=>c.operation==='frame'&&c.time===203));
  await page.screenshot({path:path.join(evidence,'fallback-preview.png')});await dialog.getByRole('button',{name:'取消',exact:true}).click();
  assert.match(await menu.innerText(),/尚未选择文件/);
  await page.evaluate(()=>{window.backgroundFixture.next='G:/测试/图片.png';});await menu.getByRole('button',{name:'选择图片或视频'}).click();assert.equal(await menu.getByRole('combobox').count(),1);assert.equal(await page.getByRole('dialog').count(),0);
  report.checks.push('独立启动动画开关与后端返回状态','真实240秒MP4元数据与远距离寻址','双时间轴入出点、数字输入与180秒限制','100%-400%缩放、水平/垂直位置与鼠标拖动','选段循环播放','960/1280/1600尺寸编辑器不越界','取消/重新裁剪保留已有草稿','失败保留编辑数据并可重试','编辑参数完整传递且关闭状态不被应用覆盖','不支持直接播放时逐帧预览','图片选择保留原时长流程');
  assert.deepEqual(report.errors,[]);report.passed=true;
} finally {
  await browser.close();await server.close();await fs.writeFile(path.join(evidence,'editor-ui-verification.json'),JSON.stringify(report,null,2));
}
console.log(JSON.stringify(report,null,2));
