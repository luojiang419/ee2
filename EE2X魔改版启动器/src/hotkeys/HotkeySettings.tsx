import {forwardRef,useEffect,useImperativeHandle,useMemo,useRef,useState} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {Search,Keyboard,RotateCcw,Check,AlertTriangle} from 'lucide-react';
import catalogData from './catalog.json';
import {hiddenHotkey} from './visibility';
import './hotkeys.css';

type KeyDef={id:string;label:string;map:string;advanced:string;simple:string;event:string;arg:string;editable:boolean;extension?:boolean;displayId?:string;objectId?:string;hosts?:string[];hostLabel?:string;aliases?:string[];kind?:string};
type Keymap={id:string;label:string;parents:string[]};
type Catalog={keys:KeyDef[];maps:Keymap[]};
type Snapshot={catalog:Catalog;bindings:Record<string,string>;revision:string;configPath:string;documentPath:string;modeLabel?:string;extensionPath?:string};
type Conflict={id:string;value:string;keys:KeyDef[]};
const native=typeof window!=='undefined'&&'__TAURI_INTERNALS__' in window;
const DEFAULT_CATALOG=catalogData as Catalog;
function visibleSnapshot(data:Snapshot):Snapshot {
  const keys=data.catalog.keys.filter(key=>!hiddenHotkey(key));
  const ids=new Set(keys.map(key=>key.id));
  return {...data,catalog:{...data.catalog,keys},bindings:Object.fromEntries(Object.entries(data.bindings).filter(([id])=>ids.has(id)))};
}
const ALL='all';
const COMMON=[ALL,'UnitCommandMobile','UnitCommand_Citizen','UnitCommand_CityCenter','UnitCommand_Barracks','UnitCommand_Stable','Game','Camera'];
const FIRST=['key_mobile_Attack','key_mobile_AttackMove','key_mobile_Stop','key_mobile_Move','key_mobile_Patrol','key_mobile_Guard'];
function normalize(value:string){const p=value.toLowerCase().replace(/\s+/g,'').split('+').filter(Boolean);return ['ctrl','shift','alt'].filter(x=>p.includes(x)).concat(p.filter(x=>!['ctrl','shift','alt','repeat'].includes(x))).join('+');}
function display(value:string){if(!value)return '未绑定';return value.split('+').map(x=>({ctrl:'Ctrl',shift:'Shift',alt:'Alt',SLASH:'/',SPACE:'Space',GRAVE:'`',PERIOD:'.',COMMA:',',MINUS:'−',EQUALS:'=',LBRACKET:'[',RBRACKET:']',BACKSLASH:'\\',SEMICOLON:';',APOSTROPHE:"'",PGUP:'PgUp',PGDN:'PgDn',SYSREQ:'Print Screen'})[x]||(/^_\d$/.test(x)?x.slice(1):x.toUpperCase())).join(' + ');}
function fromEvent(event:KeyboardEvent){
  if(event.metaKey)return null;
  const code=event.code;
  let key=code.startsWith('Key')?code.slice(3):code.startsWith('Digit')?'_'+code.slice(5):/^F([1-9]|1[0-2])$/.test(code)?code:/^Numpad\d$/.test(code)?'PAD'+code.slice(6):({Space:'SPACE',Slash:'SLASH',Backslash:'BACKSLASH',Comma:'COMMA',Period:'PERIOD',Minus:'MINUS',Equal:'EQUALS',Backquote:'GRAVE',BracketLeft:'LBRACKET',BracketRight:'RBRACKET',Semicolon:'SEMICOLON',Quote:'APOSTROPHE',Tab:'TAB',Enter:'ENTER',Backspace:'BACKSPACE',Delete:'DELETE',Insert:'INSERT',Home:'HOME',End:'END',PageUp:'PGUP',PageDown:'PGDN',ArrowUp:'UP',ArrowDown:'DOWN',ArrowLeft:'LEFT',ArrowRight:'RIGHT',CapsLock:'CAPSLOCK',ScrollLock:'SCROLLLOCK',NumLock:'NUMLOCK',Pause:'PAUSE',PrintScreen:'SYSREQ',NumpadAdd:'PADPLUS',NumpadSubtract:'PADMINUS',NumpadDivide:'PADDIV',NumpadMultiply:'PADMUL',NumpadEnter:'PADENTER',NumpadDecimal:'PADDEL'})[code];
  if(!key)return null;
  return (event.ctrlKey?'ctrl+':'')+(event.shiftKey?'shift+':'')+(event.altKey?'alt+':'')+key;
}

export type HotkeySaveState={ready:boolean;pending:boolean;busy:boolean};
export type HotkeySettingsHandle={save:()=>Promise<void>};
type HotkeySettingsProps={onSaveStateChange:(state:HotkeySaveState)=>void};
export const HotkeySettings=forwardRef<HotkeySettingsHandle,HotkeySettingsProps>(function HotkeySettings({onSaveStateChange},ref){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [draft,setDraft]=useState<Record<string,string>>({});
  const [category,setCategory]=useState(ALL);
  const [query,setQuery]=useState('');const [modifiedOnly,setModifiedOnly]=useState(false);
  const [page,setPage]=useState(0);const [pageSize,setPageSize]=useState(12);const [columns,setColumns]=useState(2);
  const [capture,setCapture]=useState<string|null>(null);const [conflict,setConflict]=useState<Conflict|null>(null);
  const [notice,setNotice]=useState('');const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  const [showFiles,setShowFiles]=useState(false);const [fileTab,setFileTab]=useState<'game'|'extension'|'doc'>('game');
  const panel=useRef<HTMLDivElement>(null);
  const listElement=useRef<HTMLDivElement>(null);
  const catalog=useMemo(()=>snapshot?.catalog||{...DEFAULT_CATALOG,keys:DEFAULT_CATALOG.keys.filter(key=>!hiddenHotkey(key))},[snapshot]);
  const mapLookup=useMemo(()=>new Map(catalog.maps.map(m=>[m.id,m])),[catalog]);
  const names=(id:string)=>id===ALL?'全部快捷键':(mapLookup.get(id)?.label||id).replace(/按[键鍵]$/,'').replace('馬廄/製造廠','马厩 / 制造厂');
  const searching=Boolean(query.trim());
  const compact=(id:string)=>({UnitCommandMobile:'机动单位',UnitCommand_Citizen:'人民',UnitCommand_CityCenter:'城市中心',UnitCommand_Barracks:'军营',UnitCommand_Stable:'马厩 / 制造厂',Game:'游戏操作',Camera:'视野'})[id]||names(id);
  const value=(k:KeyDef)=>draft[k.id]??k.advanced;
  const dirty=catalog.keys.filter(k=>normalize(value(k))!==normalize(snapshot?.bindings[k.id]??k.advanced));
  const modified=catalog.keys.filter(k=>normalize(value(k))!==normalize(k.advanced));
  useEffect(()=>{onSaveStateChange({ready:Boolean(snapshot),pending:dirty.length>0,busy});},[Boolean(snapshot),dirty.length,busy,onSaveStateChange]);
  const list=useMemo(()=>{
    const term=query.trim().toLowerCase().replace(/\s*\+\s*/g,'+');
    return catalog.keys.filter(k=>(term||category===ALL||k.map===category)&&(!modifiedOnly||normalize(draft[k.id]??k.advanced)!==normalize(k.advanced)))
      .filter(k=>!term||[k.label,k.id,k.event,k.arg,names(k.map),k.objectId||'',k.hostLabel||'',...(k.aliases||[]),draft[k.id]??k.advanced,display(draft[k.id]??k.advanced)].some(x=>x.toLowerCase().replace(/\s*\+\s*/g,'+').includes(term)))
      .sort((a,b)=>(FIRST.includes(a.id)?FIRST.indexOf(a.id):1000)-(FIRST.includes(b.id)?FIRST.indexOf(b.id):1000));
  },[catalog,category,query,modifiedOnly,draft,mapLookup]);
  const maxPage=Math.max(1,Math.ceil(list.length/pageSize));
  const activePage=Math.min(page,maxPage-1);
  const visible=list.slice(activePage*pageSize,(activePage+1)*pageSize);

  async function load(){
    setBusy(true);setError('');
    try{
      if(!native)throw new Error('快捷键保存需要桌面启动器。');
      const data=visibleSnapshot(await invoke<Snapshot>('load_hotkeys'));setSnapshot(data);setDraft(data.bindings);setNotice('已读取游戏快捷键配置');
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  useEffect(()=>{void load();},[]);
  useEffect(()=>{
    const element=listElement.current;if(!element)return;
    const observer=new ResizeObserver(([entry])=>{
      const count=entry.contentRect.width>=1000?2:1;
      const rows=Math.max(1,Math.min(8,Math.floor(entry.contentRect.height/55)));
      setColumns(count);setPageSize(count*rows);
    });
    observer.observe(element);return()=>observer.disconnect();
  },[]);
  function ancestors(id:string,seen=new Set<string>()){if(seen.has(id))return seen;seen.add(id);for(const p of mapLookup.get(id)?.parents||[])ancestors(p,seen);return seen;}
  function clashes(k:KeyDef,next:string){return next?catalog.keys.filter(other=>other.id!==k.id&&normalize(value(other))===normalize(next)&&(ancestors(k.map).has(other.map)||ancestors(other.map).has(k.map))):[];}
  function withValue(previous:Record<string,string>,k:KeyDef,next:string){const result={...previous};if(normalize(next)===normalize(k.advanced))delete result[k.id];else result[k.id]=next;return result;}
  function apply(k:KeyDef,next:string){const conflicts=clashes(k,next);if(conflicts.length){setConflict({id:k.id,value:next,keys:conflicts});setCapture(null);return;}setDraft(old=>withValue(old,k,next));setCapture(null);setError('');setNotice(`已录入${display(next)}，待保存并同步`);}
  useEffect(()=>{
    if(!capture)return;
    const handler=(event:KeyboardEvent)=>{
      event.preventDefault();event.stopImmediatePropagation();
      if(event.code==='Escape'){setCapture(null);setNotice('已取消录入');return;}
      if(event.repeat||['Control','Shift','Alt','Meta'].includes(event.key))return;
      const next=fromEvent(event);if(!next){setNotice('该按键不支持，请换一个组合键');return;}
      const key=catalog.keys.find(k=>k.id===capture);if(key)apply(key,next);
    };
    const cancel=()=>setCapture(null);
    window.addEventListener('keydown',handler,true);window.addEventListener('blur',cancel);
    return()=>{window.removeEventListener('keydown',handler,true);window.removeEventListener('blur',cancel);};
  },[capture,catalog,draft]);
  function selectCategory(id:string){setCategory(id);setQuery('');setPage(0);setCapture(null);}
  async function save(){
    if(!snapshot||busy)return;setBusy(true);setCapture(null);setError('');
    try{const saved=visibleSnapshot(await invoke<Snapshot>('save_hotkeys',{request:{bindings:draft,revision:snapshot.revision}}));setSnapshot(saved);setDraft(saved.bindings);setNotice('已写入游戏配置，快捷键文档同步完成；重启游戏后生效');}
    catch(e){setError(String(e));}finally{setBusy(false);}
  }
  useImperativeHandle(ref,()=>({save}),[snapshot,draft,busy]);
  const gamePreview=['// NAME,KEY (dbindex),NEW KEY EVENT',...Object.entries(draft).filter(([id])=>!catalog.keys.find(k=>k.id===id)?.extension).sort(([a],[b])=>a.localeCompare(b)).map(([id,key],i)=>`key_remap_${i},${id},"""${key}"""`)].join('\n');
  const extensionPreview=['// 新增建筑/单位独立绑定（保留原扩展文件其余内容）','// NAME,DISPLAY NAME,KEYMAP,EVENT NAME,EVENT ARG,KEY (Advanced),KEY (Simple),REPEAT,ALLOW REMAP?',...catalog.keys.filter(k=>k.extension&&value(k)).map(k=>`${k.id},${k.displayId||''},${k.map},${k.event},"""${k.arg}""","""${value(k)}""","""${value(k)}""",0,1`)].join('\n');
  const docPreview=['# 我的游戏快捷键','','| 分类 | 操作 | 当前快捷键 |','| --- | --- | --- |',...modified.map(k=>`| ${names(k.map)} | ${k.label} | ${display(value(k))} |`)].join('\n');
  return <div className="hk-panel" ref={panel} data-columns={columns}>
    <div className="hk-toolbar"><label className="hk-search"><Search size={18}/><input aria-label="搜索游戏快捷键" placeholder="搜索名称、单位、功能或组合键…" value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setCapture(null);}}/>{query&&<button type="button" aria-label="清除搜索" onClick={()=>setQuery('')}>×</button>}</label><span className="hk-mode">{snapshot?.modeLabel||'当前方案'} · {catalog.keys.length} 项</span></div>
    <div className="hk-categories" role="tablist" aria-label="游戏快捷键分类">{COMMON.map(id=><button type="button" role="tab" aria-selected={!searching&&category===id} className={!searching&&category===id?'active':''} key={id} onClick={()=>selectCategory(id)}>{id===ALL?'全部':compact(id)}</button>)}<select aria-label="更多游戏分类" value={COMMON.includes(category)?'':category} onChange={e=>{if(e.target.value)selectCategory(e.target.value);}}><option value="">更多分类</option>{catalog.maps.filter(m=>!COMMON.includes(m.id)&&catalog.keys.some(k=>k.map===m.id)).map(m=><option key={m.id} value={m.id}>{names(m.id)}</option>)}</select></div>
    <div className="hk-section-title"><strong>{searching?'全部分类 · 搜索结果':names(category)}<small>{list.length} 项</small></strong><button type="button" className="hk-text" aria-pressed={modifiedOnly} onClick={()=>{setModifiedOnly(!modifiedOnly);setPage(0);setCapture(null);}}>{modifiedOnly?'显示全部':'只看已修改'}</button></div>
    <div className="hk-column-headings" aria-hidden="true">{Array.from({length:columns},(_,index)=><div className="hk-columns" key={index}><span>操作 / 默认键位</span><span>当前快捷键</span><span>编辑</span></div>)}</div>
    <div className="hk-list" aria-label="快捷键列表" ref={listElement}>{visible.map(k=>{
      const changed=normalize(value(k))!==normalize(k.advanced);
      return <div className={`hk-row ${changed?'changed':''} ${capture===k.id?'capturing':''}`} key={k.id} data-key-id={k.id}><div className="hk-operation"><div title={[k.label,k.objectId,k.hostLabel].filter(Boolean).join(' · ')}>{k.label}{changed&&<em>自定义</em>}</div><small>{k.extension?`${k.objectId} · ${k.hostLabel} · `:searching||category===ALL?names(k.map)+' · ':''}默认：{display(k.advanced)}</small></div><button type="button" className="hk-key" aria-label={`修改${k.label}快捷键`} disabled={!k.editable||busy||!snapshot} onClick={()=>{setCapture(k.id);setError('');}}>{capture===k.id?<><Keyboard size={16}/>请按组合键…</>:<kbd>{display(value(k))}</kbd>}</button><div className="hk-row-actions"><button type="button" title="恢复默认" aria-label={`恢复${k.label}默认`} disabled={!changed||busy} onClick={()=>apply(k,k.advanced)}><RotateCcw size={14}/></button><button type="button" disabled={!value(k)||!k.editable||busy} onClick={()=>{setDraft(old=>withValue(old,k,''));setCapture(null);}} aria-label={`清除${k.label}绑定`}>清除</button></div></div>;
    })}{!visible.length&&<div className="hk-empty">{modifiedOnly?'暂无自定义快捷键':'没有匹配结果'}<button className="hk-text" type="button" onClick={()=>{setQuery('');setModifiedOnly(false);}}>显示全部</button></div>}</div>
    <div className="hk-pagination"><span>{list.length?`${activePage*pageSize+1}–${Math.min(list.length,(activePage+1)*pageSize)} / ${list.length} 项`:'0 项'}</span><span><button type="button" aria-label="上一页" disabled={activePage===0} onClick={()=>{setPage(activePage-1);setCapture(null);}}>‹</button>{activePage+1} / {maxPage}<button type="button" aria-label="下一页" disabled={activePage+1===maxPage} onClick={()=>{setPage(activePage+1);setCapture(null);}}>›</button></span></div>
    <div className="hk-instruction"><Keyboard size={15}/>{capture?'正在录入：按下组合键自动应用，Esc取消':'点击键位后直接按组合键 · 自动录入 · 冲突时提示处理'}</div>
    {error&&<div className="hk-error" role="alert">{error}<button className="hk-text" onClick={()=>void load()} type="button">重新读取</button></div>}
    <div className="hk-bottom"><div><div className="hk-status" aria-live="polite"><Check size={16}/>{busy?'正在处理…':dirty.length?`${dirty.length} 项修改待同步`:notice||'当前设置已保存'}</div><small>已有键位写入个人设置 · 新增对象写入游戏扩展表 · 重启游戏后生效</small></div><div className="hk-bottom-actions"><button type="button" className="mini-action mini-secondary" onClick={()=>{setShowFiles(true);setFileTab('game');setCapture(null);}}>同步文件</button></div></div>
    {conflict&&<div className="hk-overlay"><section className="hk-dialog glass" role="dialog" aria-modal="true" aria-label="快捷键冲突"><h3><AlertTriangle size={20}/>组合键已被使用</h3><p>{display(conflict.value)} 与相同场景中的以下操作冲突：</p><div className="hk-clash">{conflict.keys.map(k=><div key={k.id}>{k.label} · {names(k.map)}</div>)}</div><div className="hk-dialog-actions"><button type="button" className="mini-action mini-secondary" onClick={()=>{const id=conflict.id;setConflict(null);setCapture(id);}}>重新录入</button><button type="button" className="mini-action" disabled={conflict.keys.some(k=>!k.editable)} onClick={()=>{setDraft(old=>{let next={...old};for(const k of conflict.keys)next=withValue(next,k,'');const target=catalog.keys.find(k=>k.id===conflict.id);return target?withValue(next,target,conflict.value):next;});setConflict(null);setNotice('已解除旧绑定，新键位待保存');}}>解除旧绑定并应用</button></div></section></div>}
    {showFiles&&<div className="hk-overlay"><section className="hk-dialog glass" role="dialog" aria-modal="true" aria-label="同步文件"><h3>游戏配置与同步文档</h3><p>保存后重新打开程序，会从下列配置文件读取。</p><div className="hk-file-tabs"><button type="button" className={`settings-tab ${fileTab==='game'?'active':''}`} onClick={()=>setFileTab('game')}>已有键位配置</button><button type="button" className={`settings-tab ${fileTab==='extension'?'active':''}`} onClick={()=>setFileTab('extension')}>新增对象绑定</button><button type="button" className={`settings-tab ${fileTab==='doc'?'active':''}`} onClick={()=>setFileTab('doc')}>快捷键说明文档</button></div><div className="hk-path">{fileTab==='game'?snapshot?.configPath:fileTab==='extension'?snapshot?.extensionPath:snapshot?.documentPath}</div><pre>{fileTab==='game'?gamePreview:fileTab==='extension'?extensionPreview:docPreview}</pre><p>已有键位使用三列重映射；新增对象使用九列扩展定义，保留文件原有内容。文档包含全部 {catalog.keys.length} 项，预览仅展示自定义项。</p><div className="hk-dialog-actions"><button type="button" className="mini-action mini-secondary" onClick={()=>setShowFiles(false)}>关闭</button></div></section></div>}
  </div>;
});
