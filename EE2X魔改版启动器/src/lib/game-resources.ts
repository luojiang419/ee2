import {assertModelBudget,modelRequestSignal} from './model-resource-budget';
import {invoke} from '@tauri-apps/api/core';
import bundledIcons from './bundled-model-icons.json';
const staticIcons=new Set(bundledIcons);

let service:Promise<string>|null=null;
let directory='';
export function setGameResourceDirectory(value:string){if(directory!==value){directory=value;service=null;window.dispatchEvent(new Event('game-resources-changed'));}}
const portable=(url:string)=>url.replace(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{64}(?=\/)/,'');
export async function gameResourceUrl(value:string):Promise<string>{
  const path=portable(value);
  const icon=path.match(/^\/game-icons\/([^/?]+)(?:\?.*)?$/);
  if(icon&&staticIcons.has(icon[1]))return path;
  if(!/^\/(?:background-models|game-assets|game-icons|game-imports|game-library|carrier-cinema|__armory|__game-assets|armory\/(?:catalog|icons|aircraft-effects))\//.test(path)&&!['/armory/catalog.json','/game-library/catalog.json'].includes(path))return value;
  if(!('__TAURI_INTERNALS__' in window))return path;
  assertModelBudget();
  if(!service)service=invoke<string>('start_model_resource_service').catch(error=>{service=null;throw error;});
  return (await service)+path;
}
const preparations=new Map<string,Promise<unknown>>();
export async function readCachedModel(id:string,expectedBinding?:string):Promise<ArrayBuffer|null>{
  if(!('__TAURI_INTERNALS__' in window))return null;
  assertModelBudget();
  try{
    const value=await invoke<ArrayBuffer|number[]>('read_cached_model',{id,expectedBinding});
    assertModelBudget();
    return value instanceof ArrayBuffer?value:Array.isArray(value)?new Uint8Array(value).buffer:null;
  }catch{return null;}
}
window.addEventListener('model-resources-suspended',()=>{service=null;preparations.clear();});
export async function gameFetch(value:string,options?:RequestInit){
  assertModelBudget();
  const native='__TAURI_INTERNALS__' in window;
  const signal=modelRequestSignal(),controller=new AbortController();
  const abort=()=>controller.abort();signal.addEventListener('abort',abort,{once:true});options?.signal?.addEventListener('abort',abort,{once:true});
  if(signal.aborted||options?.signal?.aborted)controller.abort();
  try{
    let response=await fetch(await gameResourceUrl(value),{...options,signal:controller.signal});
    if(response.status===409&&native){
      const request=portable(value),method=options?.method??'GET',body=typeof options?.body==='string'?options.body:null;
      const key=JSON.stringify([request,method,body]);
      if(!preparations.has(key)){const preparing=invoke('prepare_model_resource',{path:request.split('?')[0],method,body});preparations.set(key,preparing);void preparing.finally(()=>{if(preparations.get(key)===preparing)preparations.delete(key);}).catch(()=>{});}
      const prepared=await preparations.get(key);assertModelBudget();
      if(request==='/__game-assets/import')return new Response(JSON.stringify(prepared),{headers:{'Content-Type':'application/json'}});
      response=await fetch(await gameResourceUrl(value),{...options,signal:controller.signal});
    }
    // 完整读取期间保留预算取消信号，避免已返回响应头的请求继续解码大模型。
    const bytes=await response.arrayBuffer();
    return new Response(bytes,{status:response.status,statusText:response.statusText,headers:response.headers});
  }finally{signal.removeEventListener('abort',abort);options?.signal?.removeEventListener('abort',abort);}
}

export async function rewriteGameUrls<T>(value:T):Promise<T>{
  if(typeof value==='string')return await gameResourceUrl(value) as T;
  if(Array.isArray(value))return await Promise.all(value.map(rewriteGameUrls)) as T;
  if(value&&typeof value==='object')return Object.fromEntries(await Promise.all(Object.entries(value).map(async([key,item])=>[key,await rewriteGameUrls(item)]))) as T;
  return value;
}

// 本地GLB的原文件仍保留在IndexedDB，磁盘LRU淘汰后可直接重新写入，无需找用户重新添加。
export async function cacheLocalModel(id:string,file:Blob|(()=>Promise<Blob>),name:string):Promise<string>{
  if(!('__TAURI_INTERNALS__' in window))return '';
  const response=await gameFetch('/__game-assets/metadata/'+encodeURIComponent(id));
  if(response.ok){const data=await response.json();return data.modelUrl;}
  if(response.status!==404)throw new Error('本地模型缓存暂不可读取');
  const blob=typeof file==='function'?await file():file;
  const saved=await gameFetch('/__game-assets/local/'+encodeURIComponent(id)+'?name='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'model/gltf-binary'},body:blob});
  const data=await saved.json();if(!saved.ok)throw new Error(data.error??'本地模型缓存写入失败');
  return data.modelUrl;
}
export async function removeLocalModelCache(id:string){
  if('__TAURI_INTERNALS__' in window)await gameFetch('/__game-assets/local/'+encodeURIComponent(id),{method:'DELETE'}).catch(()=>{});
}
