import {armoryTrace} from '../lib/armory-diagnostics';
import {useModelBudgetState} from '../lib/model-resource-budget';
import {loadArmoryCatalog,loadArmoryAsset,prepareModelSourceStore} from '../lib/armory-resources';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Landmark,X,Search,Shield,Play,Pause,RotateCcw,ChevronDown,Box,Layers,Repeat2,Rotate3D} from 'lucide-react';
import {useBackground} from '../model-library/BackgroundContext';
import {loadGameCatalog} from '../model-library/game-catalog';
import {CountryInsignia} from './CountryInsignia';
import {ArmoryAtmosphere} from './ArmoryAtmosphere';
import {getEraTheme,type EraTheme,type DisplayTheme} from './GeneratedEraTheme';
import './armory.css';
import './generated-era.css';
import {WarChronicle} from '../loading/WarChronicle';

interface Entry {
  id:string;unitId:string;name:string;category:string;countries:string[];countryScope:string;
  epoch:number;epochEnd:number;declaredEpoch:number;visual:string;model:string;
  modelVariants:{id:string;label:string;region?:string}[];icon:string;description:string;descriptionKey:string;descriptionSource:string;
  actions:{id:string;label:string;available:boolean}[];definitionStatus:string;upgradeId:string;chainIds:string[];
  stats:Record<string,number|null>;statsSource:string;warnings:string[];declaredModel:string;visualSource:string;modelSource:string;source:string;sourceLine:number;
  techNodes:{id:string;epoch:number;host:string;prerequisites:string[];source:string}[];
  epochReferences:{epoch:number;set:string;source:string}[];additionalUpgrades:{id:string;kind:string;source:string;available:boolean}[];
}
interface Catalog {schema:number;unitDefinitions:number;entryCount:number;technologyEntries:number;withModels:number;withChineseDescriptions:number;categories:string[];countries:{id:string;name:string;region?:string}[];epochs:number[];entries:Entry[];}
interface NativeAction {id:string;label:string;state:string;duration:number;poseOnly?:boolean;}
interface Viewer {setAutoRotate:(value:boolean)=>void;setTheme:(theme:DisplayTheme)=>void;setAction:(id:string)=>void;setPaused:(value:boolean)=>void;setLoop:(value:boolean)=>void;setSpeed:(value:number)=>void;resetView:()=>void;dispose:(options?:{retainStage?:boolean})=>void;}
const era=(entry:Entry)=>entry.definitionStatus!=='technology'?'辅助 / 未启用定义':entry.epoch?`第${entry.epoch}${entry.epochEnd>entry.epoch?'–'+entry.epochEnd:''}时代`:'时代未标注';

function NativeStage({entry,variant,country,countries,theme,catalog,onVariantChange,onNavigate}:{entry:Entry;variant:string;country:string;countries:Catalog['countries'];theme:EraTheme;catalog:Catalog;onVariantChange:(value:string)=>void;onNavigate:(entry:Entry)=>void}){
  const budget=useModelBudgetState();
  const canvas=useRef<HTMLCanvasElement>(null),viewer=useRef<Viewer|null>(null),themeRef=useRef(theme);
  const [autoRotate,setAutoRotate]=useState(()=>!matchMedia('(prefers-reduced-motion: reduce)').matches),rotationRef=useRef(autoRotate);
  rotationRef.current=autoRotate;
  themeRef.current=theme;
  useEffect(()=>{viewer.current?.setTheme(theme.viewer);},[theme.id]);
  const releaseStage=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>releaseStage.current?.(),[]);
  const loadKey=`${entry.id}:${variant}`;const [resolvedKey,setResolvedKey]=useState('');
  const [loading,setLoading]=useState(true),[error,setError]=useState(''),[resourceWarning,setResourceWarning]=useState(''),[actions,setActions]=useState<NativeAction[]>([]),[action,setAction]=useState(''),[paused,setPaused]=useState(false),[loop,setLoop]=useState(true),[speed,setSpeed]=useState(1);
  useEffect(()=>{if(budget.suspended){setLoading(false);setError('模型已休眠，返回启动器后恢复');return;}let active=true,completed=false;const abort=new AbortController(),requestedAt=performance.now();armoryTrace(entry.id,'requested',0);setLoading(true);setError('');setResourceWarning('');setActions([]);setAction('');setPaused(false);setLoop(true);setSpeed(1);
    if(canvas.current)for(const key of Object.keys(canvas.current.dataset))if(key.startsWith('native')||key==='animationPaused')delete canvas.current.dataset[key];
    if(!entry.model){setResolvedKey(loadKey);setLoading(false);setError('原游戏未为此单位绑定可读取的模型。');return;}
    (async()=>{const bundle=await loadArmoryAsset<any>(entry.id,variant,abort.signal);if(!active||!canvas.current)return;
      const module=await import('../model-library/armory-viewer.js');if(!active)return;const {createArmoryViewer}=module,stageCanvas=canvas.current!;releaseStage.current=()=>module.releaseArmoryStage(stageCanvas);const v=await createArmoryViewer(canvas.current,bundle,{signal:abort.signal,theme:themeRef.current.viewer,service:themeRef.current.service,autoRotate:rotationRef.current,onTiming:(phase,ms)=>{if(active)armoryTrace(entry.id,phase,ms);},onState:s=>{if(active){setAction(s.action);setPaused(s.paused);setLoop(s.loop);setAutoRotate(s.autoRotate);}}});if(!active){v.dispose({retainStage:true});return;}viewer.current=v;if(canvas.current)canvas.current.dataset.readyEntry=loadKey;completed=true;armoryTrace(entry.id,'ready',performance.now()-requestedAt);setResourceWarning(bundle.warnings?.some((w:{type?:string})=>w.type==='missing-texture')?'部分原游戏贴图缺失，当前保留网格与原材质颜色。':'');setActions(bundle.actions);setResolvedKey(loadKey);setLoading(false);
    })().catch(e=>{if(active&&e.name!=='AbortError'){armoryTrace(entry.id,'failed',performance.now()-requestedAt);const message=e.message??'原模型暂不可展示';setError(/array too long|unpack requires|block tag|EE2X.*校验失败/i.test(message)?'该单位的原模型资源暂不兼容，无法展示。':message);setResolvedKey(loadKey);setLoading(false);}});
    return()=>{active=false;if(!completed)armoryTrace(entry.id,'cancelled',performance.now()-requestedAt);abort.abort();viewer.current?.dispose({retainStage:true});viewer.current=null;};
  },[entry.id,variant,budget.suspended]);
  const waiting=loading||resolvedKey!==loadKey;
  return <section className="armory-stage-column" aria-label="单位原生动作展台"><div className="armory-stage-viewport"><AutoFitInfo><div className="armory-preview-title"><span className="armory-preview-code">{entry.unitId}</span><h1>{entry.name}</h1><div className="armory-preview-meta"><span>{entry.category}</span><span>{era(entry)}</span></div></div><UnitStats entry={entry}/></AutoFitInfo><div className="armory-model-surface"><div className="armory-model-toolbar"><span className="armory-stage-hint">拖动旋转 · 滚轮缩放</span><CountryInsignia countries={entry.countries} scope={entry.countryScope} activeCountry={country} names={countries}/><button className="armory-reset" aria-label="恢复武备库视角" onClick={()=>viewer.current?.resetView()} disabled={waiting||!!error}><RotateCcw size={15}/></button></div><div className="armory-canvas-wrap"><canvas key={`${budget.resourceGeneration??0}:${budget.suspended}`} ref={canvas} style={{visibility:waiting||error?'hidden':'visible'}} aria-label={`${entry.name}原生动作三维展台`}/>{error&&<div className="armory-stage-message error" role="status"><Box size={28}/><span>{error}</span></div>}</div></div><WarChronicle active={waiting&&!error} immediate={!!error} className="armory-stage-message armory-model-loading" label={`正在读取${entry.name}…`}/></div><div className="armory-motion-controls"><label className="armory-action-select">原生动作<select aria-label="单位原生动作" value={action} disabled={waiting||!actions.length} onChange={e=>viewer.current?.setAction(e.target.value)}>{actions.length?actions.map(a=><option key={a.id} value={a.id}>{a.label}{a.poseOnly?'（姿态）':''}</option>):<option value="">{waiting?'载入中':'未绑定可播放动作'}</option>}</select></label><label className="armory-style-select">模型样式<select aria-label="单位模型样式" value={variant||entry.model} disabled={waiting||entry.modelVariants.length<2} onChange={e=>onVariantChange(e.target.value)}>{entry.modelVariants.length?entry.modelVariants.map(v=><option key={v.id} value={v.id}>{v.label}</option>):<option value="">默认模型</option>}</select></label><button aria-label={paused?'播放单位动作':'暂停单位动作'} onClick={()=>viewer.current?.setPaused(!paused)} disabled={waiting||!actions.length}>{paused?<Play size={16}/>:<Pause size={16}/>}</button><button aria-label="循环播放单位动作" title="循环播放" aria-pressed={loop} onClick={()=>viewer.current?.setLoop(!loop)} disabled={waiting||!actions.length||!!actions.find(a=>a.id===action)?.poseOnly}><Repeat2 size={16}/></button><button aria-label={autoRotate?'暂停展台自动旋转':'开启展台自动旋转'} title={autoRotate?'自动旋转已开启，点击暂停':'自动旋转已暂停，点击开启'} aria-pressed={autoRotate} onClick={()=>viewer.current?.setAutoRotate(!autoRotate)} disabled={waiting||!!error}><Rotate3D size={16}/></button><label className="armory-speed-select">速度<select aria-label="单位动作播放速度" value={speed} disabled={waiting||!actions.length} onChange={e=>{const value=Number(e.target.value);setSpeed(value);viewer.current?.setSpeed(value);}}><option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option></select></label></div><UnitDescription entry={entry} resourceNote={!waiting&&!error?resourceWarning||(!actions.length?'该模型暂无可播放动作，保留静态展示。':actions.find(a=>a.id===action)?.poseOnly?'原生姿态片段，保持完成后的姿态。':''):''}/><UnitUpgrade entry={entry} catalog={catalog} onNavigate={onNavigate}/></section>;
}

const statusNames:Record<string,string>={technology:'科技树单位',auxiliary:'辅助 / 编辑器定义',inactive:'当前时代未启用',unlinked:'未引用的升级定义',unresolved:'定义待核对'};
const statFields=[['hp','生命值'],['damage','基础攻击'],['range','射程'],['los','视野'],['reload','装填时间'],['buildTime','生产时间'],['population','人口占用']];
const resourceFields=[['food','食物'],['wood','木材'],['stone','石材'],['gold','黄金'],['tin','锡'],['iron','铁'],['saltpeter','硝石'],['oil','石油'],['uranium','铀']];
function AutoFitInfo({children}:{children:ReactNode}){
  const box=useRef<HTMLDivElement>(null),content=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{let frame=0;const fit=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{if(!box.current||!content.current)return;const scale=Math.min(1,box.current.clientWidth/196,box.current.clientHeight/Math.max(1,content.current.scrollHeight));content.current.style.transform=`scale(${scale})`;box.current.dataset.infoScale=scale.toFixed(4);});};const observer=new ResizeObserver(fit);if(box.current)observer.observe(box.current);if(content.current)observer.observe(content.current);fit();return()=>{observer.disconnect();cancelAnimationFrame(frame);};},[]);
  return <div className="armory-preview-info" ref={box} aria-label="预览框内单位信息"><div className="armory-info-inner" ref={content}>{children}</div></div>;
}
function UnitStats({entry}:{entry:Entry}){
  const costs=resourceFields.filter(([key])=>(entry.stats[key]??0)>0);
  return <section className="armory-inline-stats" aria-label="单位基础属性区"><div className="armory-record-heading"><strong>基础属性</strong><span>{statusNames[entry.definitionStatus]??'定义待核对'}</span></div>
    <dl className="armory-stats" aria-label="单位基础属性">{statFields.map(([key,label])=><div key={key}><dt>{label}</dt><dd>{entry.stats[key]??'—'}</dd></div>)}</dl>
    <p className="armory-stat-note">游戏基础值；文明、科技与难度加成另计。</p>
    {!!costs.length&&<div className="armory-costs" aria-label="单位资源成本"><span>生产成本</span>{costs.map(([key,label])=><span key={key}>{label} <b>{entry.stats[key]}</b></span>)}</div>}
  </section>;
}
function UnitDescription({entry,resourceNote}:{entry:Entry;resourceNote:string}){
  return <section className="armory-description-row" aria-label="单位介绍"><strong>单位介绍</strong><div className="armory-description-content"><div className="armory-description">{entry.description||'该单位在游戏定义中未提供可关联的中文介绍。'}</div>{resourceNote&&<p className="armory-resource-note" role="status">{resourceNote}</p>}
    {!!entry.warnings.length&&<ul className="armory-definition-warnings">{entry.warnings.map((w,i)=><li key={i}>{w}</li>)}</ul>}
    <details className="armory-evidence"><summary>查看游戏定义依据</summary>
      <p>单位 {entry.unitId} · 升级 {entry.upgradeId||'无独立升级'}</p>
      <p>外观 {entry.visual||'未绑定'} → {entry.declaredModel||'未绑定模型'}</p>
      <p>原表时代标注：{entry.declaredEpoch||'未标注'}；档案状态：{statusNames[entry.definitionStatus]}</p><p>时代属性：{entry.statsSource}{entry.sourceLine?`（CSV第${entry.sourceLine}行）`:''}</p>
      <p>模型定义：{entry.visualSource||'未绑定'}<br/>模型资源：{entry.modelSource||'未找到'}</p>
      {entry.techNodes.map((n,i)=><p key={i}>科技节点 {n.id} · 第{n.epoch}时代 · 生产建筑 {n.host||'未标注'}<br/>前置 {n.prerequisites.join('、')||'无'}<br/>{n.source}</p>)}
      {entry.epochReferences.map((r,i)=><p key={`r${i}`}>时代升级集 {r.set} · 第{r.epoch}时代<br/>{r.source}</p>)}
      {!!entry.additionalUpgrades.length&&<p>附加能力定义：{entry.additionalUpgrades.map(r=>r.id+(r.available?'':'（未找到）')).join('、')}</p>}
    </details>
  </div></section>;
}
function UnitUpgrade({entry,catalog,onNavigate}:{entry:Entry;catalog:Catalog;onNavigate:(entry:Entry)=>void}){
  const chain=entry.chainIds.map(id=>catalog.entries.find(e=>e.id===id)).filter((e):e is Entry=>!!e);
  return <nav className="armory-tech-chain" aria-label="单位时代升级链"><strong>时代升级</strong><div>{chain.length>1?chain.map(e=><button key={e.id} aria-current={e.id===entry.id?'step':undefined} onClick={()=>onNavigate(e)}><span>第{e.epoch}时代</span><b>{e.name}</b></button>):<span className="armory-no-chain">当前档案没有可用的时代升级。</span>}</div></nav>;
}

export function ArmoryButton(){const bg=useBackground();return <button className="stack-action model-switch-action armory-launch-button" type="button" onClick={bg.openArmory}><Landmark size={24}/><span>帝国武备库</span></button>;}
export function Armory(){
  const bg=useBackground(),dialog=useRef<HTMLDialogElement>(null);
  const [catalog,setCatalog]=useState<Catalog|null>(null),[error,setError]=useState(''),[type,setType]=useState('全部'),[country,setCountry]=useState('all'),[epoch,setEpoch]=useState(0),[query,setQuery]=useState(''),[selected,setSelected]=useState(''),[variant,setVariant]=useState(''),[expanded,setExpanded]=useState<Record<string,number>>({}),[readableOnly,setReadableOnly]=useState(false),[favoritesOnly,setFavoritesOnly]=useState(false),[favoriteModels,setFavoriteModels]=useState<Set<string>>(new Set()),[includeAuxiliary,setIncludeAuxiliary]=useState(false);
  const budget=useModelBudgetState();
  const [retry,setRetry]=useState(0),[preparing,setPreparing]=useState(false),[buildingStore,setBuildingStore]=useState(false),[storeMessage,setStoreMessage]=useState('');
  const buildStore=()=>{setBuildingStore(true);setStoreMessage('正在建立模型资源库…');void prepareModelSourceStore(status=>setStoreMessage(status.phase==='complete'?`模型资源库已就绪 · ${status.total} 项`: `正在建立模型资源库 · ${status.completed} / ${status.total}`)).catch(error=>setStoreMessage(String(error))).finally(()=>setBuildingStore(false));};
  useEffect(()=>{
    if(!bg.armoryOpen)return;let active=true;dialog.current?.showModal();setError('');setPreparing(false);
    if(!budget.suspended)loadArmoryCatalog<Catalog>(()=>{if(active)setPreparing(true);}).then(data=>{if(!active)return;setPreparing(false);setCatalog(data);setSelected(id=>data.entries.some(e=>e.id===id)?id:data.entries.find(e=>e.unitId==='LightInfantry'&&e.epoch===1)?.id??data.entries.find(e=>e.model&&e.description)?.id??data.entries[0]?.id??'');}).catch(e=>{if(active&&e.name!=='AbortError'){setPreparing(false);setError(e.message??String(e));}});
    return()=>{active=false;dialog.current?.close();};
  },[bg.armoryOpen,budget.suspended,retry]);
  // 仅点击“背景收藏”时读取额外目录，避免首次打开与单位档案争抢准备队列。
  useEffect(()=>{if(!bg.armoryOpen||!favoritesOnly||budget.suspended)return;let active=true;loadGameCatalog().then(data=>{if(active)setFavoriteModels(new Set(data.models.filter(m=>bg.assets.some(a=>a.modelId===m.modelId)).map(m=>m.code.toLowerCase())));}).catch(()=>{});return()=>{active=false;};},[bg.armoryOpen,favoritesOnly,budget.suspended,bg.assets]);

  const filtered=useMemo(()=>catalog?.entries.filter(e=>(includeAuxiliary||e.definitionStatus==='technology')&&(type==='全部'||e.category===type)
    &&(country==='all'||(country==='shared'?e.countryScope==='shared':country==='unassigned'?!e.countries.length:e.countries.includes(country)))
    &&(!epoch||(e.definitionStatus==='technology'&&e.epoch>0&&e.epoch<=epoch&&e.epochEnd>=epoch))
    &&(!readableOnly||e.model)&&(!favoritesOnly||favoriteModels.has(e.model.replace(/\.nif(?:cache)?$/i,'').toLowerCase()))
    &&`${e.name} ${e.unitId} ${e.model} ${e.countries.map(id=>catalog.countries.find(c=>c.id===id)?.name??id).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()))??[],
    [catalog,type,country,epoch,query,readableOnly,favoritesOnly,favoriteModels,includeAuxiliary]);
  useEffect(()=>{setExpanded({});},[type,country,epoch,query,readableOnly,favoritesOnly,includeAuxiliary]);
  useEffect(()=>{setSelected(id=>filtered.some(e=>e.id===id)?id:filtered.find(e=>e.model&&e.description)?.id??filtered.find(e=>e.model)?.id??filtered[0]?.id??'');},[filtered]);
  useEffect(()=>{const region=catalog?.countries.find(c=>c.id===country)?.region;const current=catalog?.entries.find(e=>e.id===selected);setVariant(region?current?.modelVariants.find(v=>v.region===region)?.id??'':'');},[selected,country,catalog]);
  if(!bg.armoryOpen)return null;
  const entry=filtered.find(e=>e.id===selected)??(filtered.length?catalog?.entries.find(e=>e.id===selected):undefined);
  const activeVariant=entry?.modelVariants.some(v=>v.id===variant)?variant:'';
  const epochs=epoch?[epoch]:[...(catalog?.epochs??[]),0];
  const activeEpoch=epoch||entry?.epoch||1,activeCategory=type==='全部'?entry?.category??'':type,uiTheme=getEraTheme(activeEpoch,activeCategory);
  return createPortal(<dialog ref={dialog} className="armory-dialog" data-generated-era={uiTheme.epoch} data-ui-epoch={activeEpoch} data-service={uiTheme.service} style={uiTheme.style} aria-label="帝国武备库" onCancel={e=>{e.preventDefault();bg.closeArmory();}}><ArmoryAtmosphere epoch={activeEpoch} category={activeCategory} host={dialog}/><header className="armory-header">
    <div className="armory-brand"><span>YUANHANG / IMPERIAL ARSENAL</span><h2><Landmark size={18}/>帝国武备库<span className="armory-era-theme-label">{uiTheme.name}</span></h2><small>{catalog?`${catalog.technologyEntries} 份科技档案 · ${catalog.unitDefinitions} 类定义`:'正在读取游戏档案'}</small></div>
    <nav className="armory-type-tabs" role="tablist" aria-label="武备库单位类型">{(catalog?.categories??['全部']).map(t=><button role="tab" key={t} aria-selected={type===t} onClick={()=>setType(t)}>{t}</button>)}</nav>
    <button aria-label="关闭帝国武备库" onClick={bg.closeArmory}><X size={19}/></button>
  </header><div className="armory-eras" aria-label="武备库时代"><span><Layers size={13}/>时代</span><button aria-pressed={!epoch} onClick={()=>setEpoch(0)}>全部</button>{catalog?.epochs.map(e=><button aria-pressed={epoch===e} key={e} onClick={()=>setEpoch(e)}>{e}</button>)}</div>{error&&<div className="background-library-error" role="alert">{error}<button className="mini-action" onClick={()=>setRetry(value=>value+1)}>重新读取档案</button></div>}{storeMessage&&<div role="status" className="background-library-error">{storeMessage}</div>}<div className="armory-body"><WarChronicle active={!catalog&&!error} immediate={!!error} className="armory-catalog-loading" label={budget.suspended?'游戏运行中，档案读取已暂停':preparing?'首次建立本机单位档案，完成后即可快速打开…':'正在读取单位档案…'}/><aside className="armory-browser"><div className="armory-search-row"><label className="model-search"><Search size={15}/><input aria-label="搜索武备库单位" placeholder="搜索中文单位、型号、国家" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="armory-countries"><label title="国家 / 文明：包含适用的共用单位"><select aria-label="武备库国家类别" value={country} onChange={e=>setCountry(e.target.value)}><option value="all">全部国家</option>{catalog?.countries.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}<option value="shared">各国通用</option><option value="unassigned">归属未标注</option></select></label></div></div><div className="armory-browser-options"><label><input type="checkbox" checked={readableOnly} onChange={e=>setReadableOnly(e.target.checked)}/>仅有模型</label><label><input type="checkbox" checked={favoritesOnly} onChange={e=>setFavoritesOnly(e.target.checked)}/>背景收藏</label><label><input type="checkbox" checked={includeAuxiliary} onChange={e=>setIncludeAuxiliary(e.target.checked)}/>包含辅助定义</label><button className="mini-action" disabled={buildingStore||budget.suspended} onClick={buildStore}>{buildingStore?'正在缓存…':'缓存全部模型'}</button><span>{filtered.length} 份</span></div><div className="armory-unit-groups">{epochs.map(e=>{const rows=filtered.filter(item=>epoch||(item.definitionStatus==='technology'?item.epoch===e:e===0)).sort((a,b)=>{const rank=(x:Entry)=>Number(!x.model)*4+Number(!x.description)*2+Number(/hero|^ai/i.test(x.unitId));return rank(a)-rank(b)||(catalog?.categories.indexOf(a.category)??0)-(catalog?.categories.indexOf(b.category)??0)||a.name.localeCompare(b.name,'zh-CN');});if(!rows.length)return null;const limit=expanded[e]??12;return <section key={e} className="armory-era-group" aria-label={e?`第${e}时代单位`:'辅助与未启用定义'}><h3>{e?`第 ${e} 时代`:'辅助 / 未启用定义'}<span>{rows.length}</span></h3><div className="armory-unit-grid">{rows.slice(0,limit).map(item=><button key={item.id} data-unit-id={item.id} className={`armory-unit-card ${item.id===selected?'selected':''}`} aria-label={`检视${item.name}（${item.unitId}，时代${item.epoch}）`} aria-pressed={item.id===selected} onClick={()=>setSelected(item.id)}><div className="armory-unit-icon">{item.icon?<img loading="lazy" src={item.icon} alt={`${item.name}游戏图标`}/>:<Shield size={27}/>}</div><strong title={item.name}>{item.name}</strong><span>{item.category} · {item.definitionStatus==='technology'?(item.model?'原游戏模型':'无模型绑定'):(statusNames[item.definitionStatus]??'待核对')}</span></button>)}</div>{limit<rows.length&&<button className="armory-more" onClick={()=>setExpanded(s=>({...s,[e]:limit+24}))}>显示更多 · {Math.min(limit,rows.length)} / {rows.length}<ChevronDown size={12}/></button>}</section>;})}{!filtered.length&&<div className="armory-no-results">{catalog?'没有匹配的单位':'正在读取单位档案…'}</div>}</div></aside>{entry&&catalog?<main className="armory-stage-area"><NativeStage entry={entry} variant={activeVariant} country={country} countries={catalog.countries} catalog={catalog} theme={uiTheme} onVariantChange={setVariant} onNavigate={next=>{setQuery('');if(epoch)setEpoch(next.epoch);setSelected(next.id);}}/></main>:<div className="armory-no-selection">选择单位，查看原游戏模型与介绍。</div>}</div></dialog>,document.body);
}


