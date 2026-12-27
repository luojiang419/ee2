import {invoke} from '@tauri-apps/api/core';

/** 记录阶段耗时，区分数据读取/首次转换/展台与首帧；不记录账号及资源URL。 */
export function armoryTrace(id:string,phase:string,milliseconds:number){
  if('__TAURI_INTERNALS__' in window)void invoke('report_armory_runtime',{id,phase,milliseconds}).catch(()=>{});
}
