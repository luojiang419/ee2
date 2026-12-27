import {useEffect,useState,useSyncExternalStore} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';

export interface ModelBudget {revision?:number;resourceGeneration?:number;paused?:boolean;enabled:boolean;suspended:boolean;gameRunning:boolean;windowActive:boolean;maxFps:number;maxDpr:number;}
const native='__TAURI_INTERNALS__' in window;
let current:ModelBudget={enabled:!native,suspended:native,gameRunning:false,windowActive:true,maxFps:60,maxDpr:2};
let lifecycle=new AbortController();
let nativeBudget=current;
export function getModelBudget(){return current;}
export function modelRequestSignal(){return lifecycle.signal;}
export function assertModelBudget(){if(current.suspended)throw new DOMException('游戏运行中，模型已休眠','AbortError');}
function update(value:ModelBudget){
  if((value.revision??0)<(current.revision??0))return;
  nativeBudget=value;
  current={...value,paused:value.suspended||!value.windowActive||document.hidden};
  // 普通失焦/最小化仅停止绘制；不能清空模板、取消准备或改变所选背景。
  if(value.suspended&&!lifecycle.signal.aborted){lifecycle.abort();window.dispatchEvent(new Event('model-resources-suspended'));}
  else if(!value.suspended&&lifecycle.signal.aborted)lifecycle=new AbortController();
  window.dispatchEvent(new Event('model-budget-changed'));
}
export function useModelBudget(){
  const [budget,setBudget]=useState(current);
  useEffect(()=>{
    let active=true,stop:(()=>void)|undefined;
    const refresh=()=>setBudget(current);window.addEventListener('model-budget-changed',refresh);
    if(native){
      // 先订阅再取快照，订阅后的事件比在途快照优先。
      let revision=0;
      void listen<ModelBudget>('model-resource-budget',({payload})=>{revision++;if(active)update(payload);}).then(async unlisten=>{
        if(!active){unlisten();return;}stop=unlisten;const before=revision;
        const snapshot=await invoke<ModelBudget>('get_model_resource_budget');if(active&&before===revision)update(snapshot);
      }).catch(()=>{if(active)update({...current,suspended:true});});
    }
    const visibility=()=>{update(nativeBudget);if(!document.hidden&&native)void invoke<ModelBudget>('get_model_resource_budget').then(v=>{if(active)update(v);}).catch(()=>{});};
    document.addEventListener('visibilitychange',visibility);
    return()=>{active=false;stop?.();window.removeEventListener('model-budget-changed',refresh);document.removeEventListener('visibilitychange',visibility);};
  },[]);
  return budget;
}

export function useModelBudgetState(){return useSyncExternalStore(callback=>{window.addEventListener("model-budget-changed",callback);return()=>window.removeEventListener("model-budget-changed",callback);},getModelBudget);}
