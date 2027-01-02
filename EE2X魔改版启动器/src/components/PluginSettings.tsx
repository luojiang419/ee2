import {useEffect,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {listen} from '@tauri-apps/api/event';
import type {AppConfig} from '../lib/types';

export function PluginSettings({config,onChange,onRecording}:{config:AppConfig;onChange:(config:AppConfig)=>void;onRecording:()=>void}){
  const [busy,setBusy]=useState(''),[progress,setProgress]=useState(''),[error,setError]=useState('');
  useEffect(()=>{if(!('__TAURI_INTERNALS__' in window))return;let disposed=false;const subscription=listen<{id:string;phase:string;downloaded?:number;total?:number}>('plugin-download',({payload:p})=>{if(p.id===busy)setProgress(p.phase==='ready'?'依赖校验完成':`正在补齐依赖 ${Math.floor((p.downloaded??0)/Math.max(1,p.total??1)*100)}%`);});subscription.then(stop=>{if(disposed)stop();}).catch(()=>{});return()=>{disposed=true;void subscription.then(stop=>stop()).catch(()=>{});};},[busy]);
  async function toggle(id:string,enabled:boolean){setBusy(id);setError('');setProgress(enabled?'正在校验完整依赖…':'正在关闭…');try{onChange(await invoke<AppConfig>('set_optional_plugin',{id,enabled}));}catch(e){setError(String(e));}finally{setBusy('');setProgress('');}}
  return <div className="settings-section glass-lite"><div className="section-title">可选插件</div><p className="section-subtitle">沙盘直播默认开启，首次使用会自动准备依赖；游戏录制默认关闭。依赖准备完成后自动启用，可随时关闭。</p>
    {[{id:'recording',name:'游戏录制工具',enabled:config.recordingPluginEnabled,description:'支持整局录制、快捷键和录像编辑。首次开启时从魔塔下载约 169 MB，之后可离线使用。'},{id:'sandbox',name:'游戏沙盘直播',enabled:config.liveSandboxAutoStart,description:'默认开启，游戏运行时自动采集沙盘，可从战斗卡片进入直播。关闭后保留普通大厅与战报。'}].map(plugin=><div className="recording-control-card settings-recording-card" key={plugin.id}><div className="recording-control-top"><span className={`dot ${plugin.enabled?'online':'offline'}`}/><div><strong>{plugin.name}</strong><span>{plugin.description}</span></div><button className={`toggle-switch ${plugin.enabled?'on':''}`} role="switch" aria-checked={plugin.enabled} aria-label={plugin.name} disabled={!!busy} onClick={()=>void toggle(plugin.id,!plugin.enabled)} type="button"><span/><strong>{plugin.enabled?'开':'关'}</strong></button></div>{plugin.id==='recording'&&plugin.enabled&&<button className="mini-action" onClick={onRecording} type="button">配置录制与录像管理</button>}</div>)}
    {busy&&<p role="status">{progress}</p>}{error&&<p className="error-text" role="alert">{error}。未开启插件，可以重试。</p>}
  </div>;
}
