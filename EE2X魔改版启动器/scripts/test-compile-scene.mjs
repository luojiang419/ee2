import test from 'node:test';
import assert from 'node:assert/strict';
import {compileScene} from '../src/model-library/compile-scene.js';

function fixture() {
  let ready=false,lost=false,reads=0,compiles=0;
  const material={},properties={currentProgram:{isReady:()=>ready}};
  return {
    renderer:{compile(){compiles++;return new Set([material]);},properties:{get(){reads++;return properties;}},getContext:()=>({isContextLost:()=>lost})},
    ready:()=>{ready=true;},dispose:()=>{lost=true;delete properties.currentProgram;},
    stats:()=>({reads,compiles})
  };
}
test('并行编译完成后返回，无需等待超时回退',async()=>{
  const f=fixture();setTimeout(f.ready,15);let fallback=false;
  await compileScene(f.renderer,{},{},{timeoutMs:200,onFallback:()=>{fallback=true;}});
  assert.equal(fallback,false);assert.equal(f.stats().compiles,1);
});
test('切页释放材质后取消待完成编译，不再访问失效程序',async()=>{
  const f=fixture(),controller=new AbortController();
  const pending=compileScene(f.renderer,{},{},{signal:controller.signal});
  f.dispose();controller.abort();
  await assert.rejects(pending,{name:'AbortError'});
  const reads=f.stats().reads;
  await new Promise(resolve=>setTimeout(resolve,30));
  assert.equal(f.stats().reads,reads);
});
test('仅上下文丢失也会停止编译轮询',async()=>{
  const f=fixture();const pending=compileScene(f.renderer,{},{});f.dispose();
  await assert.rejects(pending,{name:'AbortError'});
});
test('驱动不通知完成时只执行一次同步回退',async()=>{
  const f=fixture();let fallbacks=0;
  await compileScene(f.renderer,{},{},{timeoutMs:20,onFallback:()=>fallbacks++});
  assert.equal(fallbacks,1);assert.equal(f.stats().compiles,2);
});
