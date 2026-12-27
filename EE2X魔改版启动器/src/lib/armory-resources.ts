import {invoke,convertFileSrc} from '@tauri-apps/api/core';
import {armoryTrace} from './armory-diagnostics';
import {assertModelBudget,modelRequestSignal} from './model-resource-budget';
import {gameFetch,rewriteGameUrls} from './game-resources';

const native='__TAURI_INTERNALS__' in window;
let catalogRequest:Promise<unknown>|null=null;
const preparing=new Map<string,Promise<unknown>>();
async function prepare(path:string,body?:string){
  assertModelBudget();const key=path+':'+(body??'');
  if(!preparing.has(key)){
    const request=invoke('prepare_model_resource',{path,method:body?'POST':'GET',body:body??null});
    preparing.set(key,request);void request.finally(()=>{if(preparing.get(key)===request)preparing.delete(key);}).catch(()=>{});
  }
  await preparing.get(key);assertModelBudget();
}
export function loadArmoryCatalog<T>(onPreparing:()=>void=()=>{}):Promise<T>{
  if(!catalogRequest)catalogRequest=(async()=>{
    if(!native){const response=await gameFetch('/armory/catalog.json');if(!response.ok)throw new Error('武备库档案暂不可用');return rewriteGameUrls(await response.json());}
    type Cached={catalog:{schema:number;entries:{icon:string}[]};iconRoot:string};
    let cached:Cached;
    try{cached=await invoke<Cached>('read_cached_armory_catalog');}
    catch{assertModelBudget();onPreparing();await prepare('/armory/catalog.json');cached=await invoke<Cached>('read_cached_armory_catalog');}
    assertModelBudget();
    if(cached.catalog.schema!==3||!Array.isArray(cached.catalog.entries))throw new Error('武备库档案需要刷新');
    // 原生仅授权当前库的图标文件夹，不为显示目录等待Python服务或改写所有文本。
    for(const entry of cached.catalog.entries)if(/^\/armory\/icons\/[a-f0-9]{20}\.png$/.test(entry.icon))entry.icon=convertFileSrc(cached.iconRoot+'/'+entry.icon.split('/').pop());
    return cached.catalog;
  })().catch(error=>{catalogRequest=null;throw error;});
  return catalogRequest as Promise<T>;
}
async function readArmoryAsset(id:string,variant:string,signal:AbortSignal,wanted:()=>boolean):Promise<{bundle:unknown;bytes:number;tag:string}>{
  let started=performance.now();
  const current=()=>{assertModelBudget();if(signal.aborted)throw new DOMException('展台已关闭','AbortError');};
  current();
  if(native&&typeof DecompressionStream!=='undefined'){
    let value:ArrayBuffer|number[];
    try{value=await invoke('read_cached_armory_asset',{id,variant});}
    catch{current();await new Promise(resolve=>setTimeout(resolve,100));current();if(!wanted())throw new DOMException('已切换单位','AbortError');const preparingAt=performance.now();await prepare('/__armory/load',JSON.stringify({id,variant}));armoryTrace(id,'prepare',performance.now()-preparingAt);started=performance.now();value=await invoke('read_cached_armory_asset',{id,variant});}
    current();armoryTrace(id,'read',performance.now()-started);const bytes=new Uint8Array(value);const decodingAt=performance.now();
    const text=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text();const bundle=JSON.parse(text);current();armoryTrace(id,'decode',performance.now()-decodingAt);
    const tag=await invoke<string>('read_cached_armory_asset_tag',{id,variant});current();return {bundle,bytes:text.length*4,tag};
  }
  const response=await gameFetch('/__armory/load',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,variant}),signal});
  const metadata=await response.json();if(!response.ok)throw new Error(metadata.error??'原模型暂不可展示');
  const bundle=await gameFetch(metadata.url,{signal});if(!bundle.ok)throw new Error('模型数据读取失败');const text=await bundle.text();return {bundle:JSON.parse(text),bytes:text.length*4,tag:''};
}
const assets=new Map<string,{bundle:unknown;bytes:number;tag:string}>(),pendingAssets=new Map<string,Promise<{bundle:unknown;bytes:number;tag:string}>>();
const assetConsumers=new Map<string,Set<AbortSignal>>();
let assetEpoch=0,assetBytes=0;
const assetLimit=64*1024*1024;
function clearAssets(){assetEpoch++;assets.clear();pendingAssets.clear();assetConsumers.clear();assetBytes=0;}
export async function loadArmoryAsset<T>(id:string,variant:string,signal:AbortSignal):Promise<T>{
  assertModelBudget();if(signal.aborted)throw new DOMException('展台已关闭','AbortError');
  const key=JSON.stringify([id,variant]),hit=assets.get(key);
  if(hit){const started=performance.now();try{const tag=native?await invoke<string>('read_cached_armory_asset_tag',{id,variant}):hit.tag;assertModelBudget();if(signal.aborted)throw new DOMException('展台已关闭','AbortError');if(tag===hit.tag){assets.delete(key);assets.set(key,hit);armoryTrace(id,'cache',performance.now()-started);return hit.bundle as T;}}catch{}if(assets.get(key)===hit){assets.delete(key);assetBytes-=hit.bytes;}}
  assertModelBudget();if(signal.aborted)throw new DOMException('展台已关闭','AbortError');
  let consumers=assetConsumers.get(key);if(!consumers){consumers=new Set();assetConsumers.set(key,consumers);}consumers.add(signal);
  const detach=()=>consumers!.delete(signal);signal.addEventListener('abort',detach,{once:true});
  if(!pendingAssets.has(key)){
    const epoch=assetEpoch;
    const request=readArmoryAsset(id,variant,modelRequestSignal(),()=>consumers!.size>0).then(value=>{
      if(epoch!==assetEpoch)throw new DOMException('资源已休眠','AbortError');
      if(value.bytes<=assetLimit){assets.set(key,value);assetBytes+=value.bytes;while(assets.size>8||assetBytes>assetLimit){const first=assets.keys().next().value!;assetBytes-=assets.get(first)!.bytes;assets.delete(first);}}
      return value;
    });
    pendingAssets.set(key,request);void request.finally(()=>{if(pendingAssets.get(key)===request){pendingAssets.delete(key);assetConsumers.delete(key);}}).catch(()=>{});
  }
  try{const value=await pendingAssets.get(key)!;assertModelBudget();if(signal.aborted)throw new DOMException('展台已关闭','AbortError');return value.bundle as T;}finally{signal.removeEventListener('abort',detach);detach();}
}
window.addEventListener('game-resources-changed',clearAssets);
window.addEventListener('model-resources-suspended',clearAssets);
window.addEventListener('game-resources-changed',()=>{catalogRequest=null;});
window.addEventListener('model-resources-suspended',()=>{preparing.clear();});

export interface SourceStoreStatus {phase:string;completed:number;total:number;bytes:number;root:string;}
export async function prepareModelSourceStore(onProgress:(status:SourceStoreStatus)=>void){
  assertModelBudget();
  const poll=()=>void invoke<SourceStoreStatus>('model_source_store_status').then(onProgress).catch(()=>{});
  const timer=window.setInterval(poll,1000);
  try{await prepare('/__game-assets/source-store');const status=await invoke<SourceStoreStatus>('model_source_store_status');onProgress(status);return status;}
  finally{window.clearInterval(timer);}
}
