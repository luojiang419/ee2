import {invoke} from '@tauri-apps/api/core';

/** 仅记录模型初始化阶段，不含账号、URL令牌或每帧数据。 */
export function modelPhase(phase:string,model?:string){
  if('__TAURI_INTERNALS__' in window)void invoke('report_model_runtime',{phase,model:model??null}).catch(()=>{});
}
