import {FleetEditor} from './FleetEditor';
import {useModelBudgetState} from '../lib/model-resource-budget';
import {GameImage} from './GameImage';
import {gameFetch,rewriteGameUrls} from '../lib/game-resources';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X,Search,Check,ArrowUpRight,Boxes,Image as ImageIcon,Film,Plus,Trash2,ArrowLeft,FolderOpen,LoaderCircle} from 'lucide-react';
import {getModel,type ModelMeta} from './catalog';
import {useBackground} from './BackgroundContext';
import type {BackgroundAsset,AssetKind} from './asset-storage';
import {ModelPreview} from './ModelPreview';
import {loadGameCatalog,type GameEntry} from './game-catalog';
import './model-library.css';

import {midday,readClimate,saveClimate} from './scene-climate';
import {embarkedAircraft} from './fleet-presets';
const fleetCovers=import.meta.glob<string>('./fleet-previews/*.webp',{eager:true,import:'default'});

const titles={model:'模型',image:'图片',video:'视频'},icons={model:Boxes,image:ImageIcon,video:Film};
function CategoryTabs({value,onChange}:{value:string;onChange:(category:string)=>void}){
  return <div className="model-category-tabs" role="group" aria-label="模型分类">
    {['全部','陆地','航空','防空','海军','建筑','其他','本地'].map(c=><button key={c} type="button" aria-pressed={value===c} onClick={()=>onChange(c)}>{c}</button>)}
  </div>;
}
export function ModelLibrary(){
  const budget=useModelBudgetState();
  const bg=useBackground(),dialog=useRef<HTMLDialogElement>(null),input=useRef<HTMLInputElement>(null);
  const [tab,setTab]=useState<AssetKind>('model'),[draft,setDraft]=useState(''),[draftScale,setDraftScale]=useState(1.3),[category,setCategory]=useState('全部'),[query,setQuery]=useState(''),[picker,setPicker]=useState(false),[catalog,setCatalog]=useState<GameEntry[]>([]),[gameQuery,setGameQuery]=useState(''),[onlyIcons,setOnlyIcons]=useState(false),[limit,setLimit]=useState(48),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const [climate,setClimate]=useState(midday);
  useEffect(()=>{if(bg.libraryOpen && draft.startsWith('model:'))setClimate(readClimate(draft.slice(6)));},[draft,bg.libraryOpen]);
  const [fleetEditor,setFleetEditor]=useState(false);
  const [gameCategory,setGameCategory]=useState('全部');
  useEffect(()=>{const video=dialog.current?.querySelector('video');if(budget.suspended)video?.pause();else void video?.play().catch(()=>{});},[budget.suspended,bg.libraryOpen,draft,tab]);
  useEffect(()=>{if(!bg.libraryOpen)return;setTab(bg.libraryTab);setFleetEditor(false);const asset=bg.activeAsset?.kind===bg.libraryTab?bg.activeAsset:bg.assets.find(a=>a.kind===bg.libraryTab);setDraft(asset?.id??'');setDraftScale(bg.getScale(asset?.modelId??bg.selected));setPicker(false);setError('');setQuery('');setCategory('全部');dialog.current?.showModal();return()=>dialog.current?.close();},[bg.libraryOpen]);
  useEffect(()=>{if(!picker||catalog.length)return;let active=true;loadGameCatalog().then(data=>{if(active)setCatalog(data.models);}).catch(e=>{if(active)setError(e.message);});return()=>{active=false;};},[picker,catalog.length]);
  useEffect(()=>{if(bg.assets.some(a=>a.id===draft))return;const next=bg.assets.find(a=>a.kind===tab);setDraft(next?.id??'');if(next?.modelId)setDraftScale(bg.getScale(next.modelId));},[bg.assets,draft,tab]);
  const notice=bg.notice?<div className="background-library-notice" role="status">{bg.notice}<button onClick={bg.clearNotice} aria-label="关闭背景提示"><X size={14}/></button></div>:null;
  if(!bg.libraryOpen)return notice;
  const selected=bg.assets.find(a=>a.id===draft),model=selected?.modelId?getModel(selected.modelId):null;
  const filtered=bg.assets.filter(a=>a.kind===tab&&(category==='全部'||a.meta?.category===category)&&`${a.name} ${a.meta?.code??''} ${a.meta?.country??''} ${a.meta?.epoch??''}`.toLowerCase().includes(query.toLowerCase()));
  const localModels:GameEntry[]=bg.assets.flatMap(a=>a.kind==='model'&&a.source==='local'&&a.modelId?[{
    id:a.id,modelId:a.modelId,name:a.name,code:a.name+'.glb',category:'本地',icon:'',source:'local',builtin:false
  }]:[]);
  const candidates=[...catalog,...localModels];
  const gameFiltered=candidates.filter(m=>(gameCategory==='全部'||m.category===gameCategory)&&(!onlyIcons||m.icon)&&`${m.name} ${m.unitNames?.join(' ')??''} ${m.code} ${m.source}`.toLowerCase().includes(gameQuery.toLowerCase()));
  function select(asset:BackgroundAsset){setDraft(asset.id);if(asset.modelId)setDraftScale(bg.getScale(asset.modelId));}
  function changeTab(value:AssetKind){setFleetEditor(false);setTab(value);setQuery('');setCategory('全部');setError('');const a=bg.activeAsset?.kind===value?bg.activeAsset:bg.assets.find(x=>x.kind===value);setDraft(a?.id??'');if(a?.modelId)setDraftScale(bg.getScale(a.modelId));}
  async function remove(asset:BackgroundAsset){try{setError('');await bg.removeAsset(asset.id);}catch(e){setError(String(e instanceof Error?e.message:e));}}
  async function importGame(entry:GameEntry){setBusy(entry.id);setError('');try{const response=await gameFetch('/__game-assets/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:entry.id})});const data=await rewriteGameUrls(await response.json());if(!response.ok)throw new Error(data.error??'模型导入失败');bg.addGameModel(data as ModelMeta);setDraft('model:'+data.id);setDraftScale(data.defaultScale);setQuery('');setCategory('全部');}catch(e){setError(String(e instanceof Error?e.message:e));}finally{setBusy('');}}
  async function addFiles(files:File[]){if(!files.length)return;setBusy('files');setError('');try{const ids=await bg.addFiles(files,tab);setDraft(ids[0]??'');if(picker){setGameCategory('本地');setGameQuery('');setOnlyIcons(false);setLimit(48);}setQuery('');setCategory('全部');}catch(e){setError(String(e instanceof Error?e.message:e));}finally{setBusy('');}}
  function apply(){if(!selected)return;if(selected.kind==='model'&&selected.modelId){saveClimate(selected.modelId,climate);bg.applyModel(selected.modelId,draftScale);}else bg.applyAsset(selected.id);bg.closeLibrary();}
  const Count=bg.assets.filter(a=>a.kind===tab).length;
  return createPortal(<><dialog className="model-library-dialog background-library-dialog" ref={dialog} onCancel={e=>{e.preventDefault();bg.closeLibrary();}} aria-label="更换背景">
    <div className="model-library-shell">
      <header className="model-library-header"><div><span className="model-eyebrow">EE2X MOD / BACKGROUND COLLECTION</span><h2>{picker?<FolderOpen size={23}/>:<Boxes size={23}/>} {picker?'添加游戏模型':'更换背景'}<span>{picker?`${gameFiltered.length} 个候选`:'个性化你的启动器'}</span></h2></div>
        {!picker&&<div className="background-header-actions">
          <nav className="background-kind-tabs" role="tablist" aria-label="背景类型">{(['model','image','video'] as AssetKind[]).map(kind=>{const Icon=icons[kind];return <button key={kind} role="tab" disabled={!!busy} aria-selected={tab===kind} onClick={()=>changeTab(kind)}><Icon size={17}/>{titles[kind]}<span>{bg.assets.filter(a=>a.kind===kind).length}</span></button>;})}</nav>
          <span>{Count} 个{titles[tab]}背景</span><button className="background-add-button" type="button" disabled={!!busy} onClick={()=>{setError('');if(tab==='model'){setGameCategory('全部');setLimit(48);setPicker(true);}else input.current?.click();}}>{busy?<LoaderCircle className="is-spinning" size={17}/>:<Plus size={17}/>}添加{titles[tab]}</button>
        </div>}
        <button className="model-library-close" aria-label="关闭背景库" onClick={bg.closeLibrary}><X size={21}/></button></header>

      {error&&<div className="background-library-error" role="alert">{error}</div>}
      {picker?<section className="game-model-picker" aria-label="游戏内模型选择"><div className="game-picker-toolbar"><button className="background-subtle-button" onClick={()=>{setPicker(false);setError('');}} disabled={!!busy}><ArrowLeft size={15}/>返回背景库</button><label className="model-search"><Search size={15}/><input aria-label="搜索游戏模型" placeholder="搜索中文单位名、型号或文件名" value={gameQuery} onChange={e=>{setGameQuery(e.target.value);setLimit(48);}}/></label><label className="game-icon-filter"><input type="checkbox" checked={onlyIcons} onChange={e=>{setOnlyIcons(e.target.checked);setLimit(48);}}/>仅显示有游戏图标的模型</label><button className="background-subtle-button" disabled={!!busy} onClick={()=>input.current?.click()}><FolderOpen size={15}/>添加本地 GLB</button></div><CategoryTabs value={gameCategory} onChange={value=>{setGameCategory(value);setLimit(48);}}/><div className="game-picker-list">{gameFiltered.slice(0,limit).map(m=>{const added=bg.assets.some(a=>a.modelId===m.modelId);return <article className="game-picker-card" key={m.id}><div className="game-picker-icon">{m.icon?<GameImage src={m.icon} alt={`${m.name}游戏原图标`} loading="lazy"/>:<Boxes size={25}/>}</div><div><strong title={m.unitNames?.join(' / ')||m.name}>{m.name}</strong><small>{m.category} · {m.category==='本地'?'本地 GLB':m.nameStatus==='missing'?'中文名未收录':m.icon?'游戏原图标':'未匹配到游戏图标'}</small><span title={m.source}>{m.code}</span></div><button aria-label={`${m.name}，${added?'已导入':busy===m.id?'导入中':'添加'}`} disabled={!!busy||added} onClick={()=>void importGame(m)}>{busy===m.id?<LoaderCircle className="is-spinning" size={16}/>:added?<Check size={16}/>:<Plus size={16}/>}<span>{added?'已导入':busy===m.id?'导入中':'添加'}</span></button></article>;})}{!gameFiltered.length&&<div className="model-empty">{gameCategory==='本地'?'没有匹配的本地模型，可通过“添加本地 GLB”导入':catalog.length?'没有匹配的游戏模型':'正在读取游戏模型目录…'}</div>}{limit<gameFiltered.length&&<button className="game-load-more" onClick={()=>setLimit(v=>v+48)}>显示更多 · {Math.min(limit,gameFiltered.length)} / {gameFiltered.length}</button>}</div><p className="game-picker-note">优先显示游戏中文单位名，文件名用于区分变体；未匹配的名称会明确标记。</p></section>:<>
      <div className="model-library-body" role="tabpanel" aria-label={`${titles[tab]}背景`}>
        <section className="model-library-browser"><div className="model-library-filter">{tab==='model'&&<CategoryTabs value={category} onChange={value=>{setCategory(value);setFleetEditor(false);if(value==='海军'&&selected?.meta?.category!=='海军'){const first=bg.assets.find(a=>a.meta?.fleet);if(first)select(first);}}}/>}<label className="model-search"><Search size={15}/><input aria-label={`搜索${titles[tab]}背景`} placeholder={`搜索${titles[tab]}名称`} value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
          {tab==='model'&&category==='海军'&&<div className="fleet-actions"><strong>舰队背景</strong><button className="background-add-button" type="button" onClick={()=>setFleetEditor(true)}><Plus size={15}/>组建舰队</button></div>}
          <div className="model-card-grid">{(category==='海军'?[...filtered].sort((a,b)=>Number(!!b.meta?.fleet)-Number(!!a.meta?.fleet)):filtered).map(asset=>{const Icon=icons[asset.kind],cover=fleetCovers['./fleet-previews/'+asset.modelId+'.webp'];return <article className={`model-card ${draft===asset.id?'selected':''}`} key={asset.id}>
            <button className="background-card-select" type="button" aria-label={`预览${asset.name}`} aria-pressed={draft===asset.id} onClick={()=>{setFleetEditor(false);select(asset);}}><div className={`model-card-visual ${cover?'fleet-cover':asset.kind==='model'?'game-native-icon':''}`}>{cover?<img src={cover} alt={asset.name+'编队实景'} loading="lazy"/>:asset.kind==='model'?(asset.icon?<GameImage src={asset.icon} alt={`${asset.name}游戏原图标`}/>:<div className="background-no-icon"><Icon size={32}/><span>{asset.meta?.fleet?'舰队':asset.source==='game'?'游戏未提供图标':'本地模型'}</span></div>):asset.kind==='image'&&asset.url?<GameImage src={asset.url} alt={asset.name}/>:asset.poster?<GameImage src={asset.poster} alt={`${asset.name}视频封面`}/>:<div className="background-no-icon"><Icon size={32}/><span>视频背景</span></div>}{bg.activeAsset?.id===asset.id&&<span className="model-in-use"><Check size={11}/>正在使用</span>}</div><div className="model-card-info"><span>{asset.kind==='model'?(asset.meta?.country||(asset.source==='local'?'本地模型':'游戏模型')):`本地${titles[asset.kind]}`}</span><strong>{asset.name}</strong>{asset.meta?.fleet&&<small>{asset.meta.epoch?`第${asset.meta.epoch}时代 · `:''}{asset.meta.fleet.length} 艘舰船</small>}</div></button>
            <button className="background-card-delete" type="button" aria-label={`删除${asset.name}`} title={`移除${asset.name}`} onClick={()=>void remove(asset)}><Trash2 size={14}/></button>{draft===asset.id&&<i className="model-card-check"><Check size={13}/></i>}
          </article>;})}{filtered.length===0&&<div className="background-empty"><Boxes size={32}/><strong>{Count?'没有匹配的背景':`还没有${titles[tab]}背景`}</strong><p>{Count?'试试其他关键词':`点击右上角“添加${titles[tab]}”建立你的背景库`}</p></div>}</div>
        </section>
        <aside className="model-library-inspector">{fleetEditor&&category==='海军'?<FleetEditor assets={bg.assets} onClose={()=>setFleetEditor(false)} onSave={meta=>{bg.addGameModel(meta);setDraft('model:'+meta.id);setDraftScale(meta.defaultScale);setFleetEditor(false);setQuery('');}}/>:selected?<><div className="model-inspector-label"><span>{titles[tab]}预览</span><span>{selected.kind==='model'?'3D PREVIEW':selected.kind.toUpperCase()}</span></div>{selected.unavailable?<div className="background-media-preview">文件暂不可用，请重新添加</div>:selected.kind==='model'&&selected.modelId?<ModelPreview modelId={selected.modelId} scale={draftScale} climate={climate}/>:<div className="background-media-preview">{selected.kind==='image'&&selected.url?<GameImage src={selected.url} alt={`${selected.name}背景预览`}/>:selected.kind==='video'&&selected.url?<video src={selected.url} aria-label={`${selected.name}视频预览`} autoPlay loop muted playsInline controls/>:<p>文件暂不可用，请重新添加</p>}</div>}{selected.kind==='model'&&<div className="model-size-control"><label><span>预览尺寸</span><output>{Math.round(draftScale*100)}<small>%</small></output><input aria-label="收藏库预览尺寸" type="range" min="70" max="200" step="5" value={Math.round(draftScale*100)} onChange={e=>setDraftScale(Number(e.target.value)/100)}/></label>
          <label><span>场景时间</span><output>{String(Math.floor(climate.hour)).padStart(2,'0')}:{climate.hour%1?'30':'00'}</output>
            <input aria-label="场景时间" type="range" min="0" max="23.5" step=".5" value={climate.hour} onChange={e=>setClimate({...climate,hour:Number(e.target.value)})}/></label>
          <div className="model-category-tabs" role="group" aria-label="场景天气">
            {([['clear','晴天'],['overcast','阴天'],['rain','下雨'],['snow','下雪']] as const).map(([value,label])=><button type="button" key={value} aria-pressed={climate.weather===value} onClick={()=>setClimate({...climate,weather:value})}>{label}</button>)}
          </div></div>}<div className="model-inspector-info"><span className="model-code">{model?.code??`LOCAL / ${titles[tab]}`}</span><h3>{selected.name}</h3>{model&&<><p className="model-asset-detail">{model.assetDetail}{model.fleet&&embarkedAircraft(model.fleet[0].id)&&' · 12 架'+embarkedAircraft(model.fleet[0].id)!.name}</p><p>{model.description}</p></>}</div><button className="model-library-apply" type="button" disabled={selected.unavailable} onClick={apply}>应用背景<ArrowUpRight size={18}/></button></>:<div className="background-inspector-empty"><Boxes size={32}/><p>添加或选择一个背景<br/>在这里预览效果</p></div>}</aside>
      </div>

      </>}
      <input ref={input} className="background-file-input" type="file" multiple accept={tab==='model'?'.glb':tab==='image'?'image/*':'video/mp4,video/webm,video/ogg'} aria-label={`添加${titles[tab]}文件`} onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void addFiles(files);}}/>
    </div>
  </dialog>{notice}</>,document.body);
}
