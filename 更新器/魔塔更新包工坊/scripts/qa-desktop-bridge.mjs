// 仅本机联调：官方Tauri IPC测试适配器将原样请求交给真实内置EXE。
import {mockIPC,mockWindows} from '@tauri-apps/api/mocks';
import {emit} from '@tauri-apps/api/event';
globalThis.isTauri=true;
mockWindows('main');
const settings=window.__STUDIO_QA__;
mockIPC(async(command,args)=>{
 if(command.startsWith('plugin:dialog|')) {
  const title=args?.options?.title||'';
  if(command.endsWith('save'))return settings.exportPath;
  if(title.includes('保存'))return settings.downloadDir;
  if(title.includes('离线')||title.includes('选择ZIP'))return settings.offlineZip;
  throw new Error('本机验收没有配置此文件选择操作');
 }
 if(command==='studio_open_dir'||command==='studio_open_help')return;
 const response=await fetch('/qa-api',{method:'POST',headers:{'Content-Type':'application/json','X-Studio-QA':settings.key},body:JSON.stringify({command,args})});
 const result=await response.json();
 if(result.error)throw new Error(result.error);
 return result.value;
},{shouldMockEvents:true});
const events=new EventSource('/qa-events?key='+encodeURIComponent(settings.key));
events.onmessage=event=>emit('studio-event',JSON.parse(event.data));
