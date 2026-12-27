import {assertModelBudget} from '../lib/model-resource-budget';
import {gameFetch,cacheLocalModel,removeLocalModelCache} from '../lib/game-resources';
import {convertFileSrc} from '@tauri-apps/api/core';
import type {AppConfig} from '../lib/types';
import {releaseModelTemplate} from './game-models.js';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from 'react';
import {MODEL_CATALOG,NEW_BACKGROUND_PRESETS,getModel,registerModel,type ModelMeta} from './catalog';
import {putFile,getFile,deleteFile,validateFile,type BackgroundAsset,type AssetKind} from './asset-storage';
import {loadGameCatalog} from './game-catalog';

const params=new URLSearchParams(location.search),temporary=params.get('preview');
const hadSavedCollection=Boolean(localStorage.getItem('ee2x.background-library.v2'));
const KEY='ee2x.background-library.v2'+(params.get('libraryTest')?'.test.'+params.get('libraryTest'):'');
type Saved={assets:BackgroundAsset[];activeId:string|null;selectedModel:string;scales:Record<string,number>;presetRevision?:number};
const builtins=():BackgroundAsset[]=>MODEL_CATALOG.map(m=>({id:'model:'+m.id,kind:'model',name:m.name,source:'game',modelId:m.id,icon:m.icon,meta:m}));
// 只升级一次，用户之后主动移除的新预设不会在重启时重新出现。
function upgradePresets(saved:Saved):Saved{
  const revision=saved.presetRevision??0;
  if(revision>=4)return saved;
  const assets=saved.assets.map(a=>{
    const current=MODEL_CATALOG.find(m=>m.id===a.modelId),naval=current?.id==='ticonderoga'||current?.id==='type055';
    return current&&a.source==='game'&&(current.fleet||revision<1||(revision<2&&naval))?{...a,name:current.name,icon:current.icon||a.icon,meta:{...a.meta,...current,modelUrl:naval?current.modelUrl:a.meta?.modelUrl??current.modelUrl}}:a;
  });
  if(revision<1)for(const preset of builtins())if(NEW_BACKGROUND_PRESETS.includes(preset.modelId!)&&!assets.some(a=>a.modelId===preset.modelId))assets.push(preset);
  if(revision<3)for(const preset of builtins())if(preset.meta?.fleet&&!assets.some(a=>a.id===preset.id))assets.push(preset);
  return {...saved,assets,presetRevision:4};
}
function initial():Saved{
  const defaults=()=>{let selected=temporary??'game99a',scales={};try{const old=JSON.parse(localStorage.getItem('ee2x.tank-preview.model-library.v1')??'{}');if(!temporary){selected=old.selected??selected;scales=old.scales??{};}}catch{}if(!MODEL_CATALOG.some(m=>m.id===selected))selected='game99a';return {assets:builtins(),activeId:'model:'+selected,selectedModel:selected,scales};};
  if(temporary)return defaults();
  try{const raw=JSON.parse(localStorage.getItem(KEY)??'null');if(!Array.isArray(raw?.assets))return defaults();const assets=raw.assets.filter((a:BackgroundAsset)=>a&&typeof a.id==='string'&&typeof a.name==='string'&&['model','image','video'].includes(a.kind));for(const a of assets)if(a.meta&&(a.meta.modelUrl||a.meta.fleet))registerModel(a.meta);const activeId=assets.some((a:BackgroundAsset)=>a.id===raw.activeId)?raw.activeId:assets[0]?.id??null;return {assets,activeId,selectedModel:raw.selectedModel??'game99a',scales:raw.scales??{},presetRevision:raw.presetRevision};}catch{return defaults();}
}
interface Value {migrateLegacy:(config:AppConfig)=>void;ready:boolean;assets:BackgroundAsset[];activeAsset:BackgroundAsset|null;selected:string;scale:number;notice:string;clearNotice:()=>void;setSelected:(id:string)=>void;applyModel:(id:string,scale:number)=>void;applyAsset:(id:string)=>void;getScale:(id:string)=>number;setScale:(v:number)=>void;resetScale:()=>void;removeAsset:(id:string)=>Promise<void>;addGameModel:(meta:ModelMeta)=>void;addFiles:(files:File[],kind:AssetKind)=>Promise<string[]>;armoryOpen:boolean;openArmory:()=>void;closeArmory:()=>void;libraryOpen:boolean;libraryTab:AssetKind;openLibrary:(tab?:AssetKind)=>void;closeLibrary:()=>void;chooseKind:(kind:AssetKind)=>void;}
const Context=createContext<Value|null>(null);
export function BackgroundProvider({children}:{children:ReactNode}){
  const [saved,setSaved]=useState(()=>upgradePresets(initial())),[ready,setReady]=useState(false),[notice,setNotice]=useState(''),[armoryOpen,setArmoryOpen]=useState(false),[libraryOpen,setLibraryOpen]=useState(false),[libraryTab,setLibraryTab]=useState<AssetKind>('model');
  const urls=useRef(new Map<string,string>()),latest=useRef(saved);latest.current=saved;
  useEffect(()=>{let active=true;const created=new Map<string,string>();(async()=>{
    const catalog=null as Awaited<ReturnType<typeof loadGameCatalog>>|null,names=new Map(catalog?.models.map(row=>[row.modelId,row])??[]);
    const assets=await Promise.all(saved.assets.map(async stored=>{let a=stored;const row=a.source==='game'&&a.modelId?names.get(a.modelId):null;if(row){const name=row.nameStatus==='missing'?`${row.code}（中文名未收录）`:row.name;a={...a,name,meta:a.meta?{...a.meta,name,unitNames:row.unitNames,nameStatus:row.nameStatus}:undefined};}if(!a.blobId){if(a.meta)registerModel(a.meta);return a;}try{const file=await getFile(a.blobId);if(!file)throw new Error('文件不存在');const url=URL.createObjectURL(file);created.set(a.blobId,url);const next={...a,url,unavailable:false,meta:a.meta?{...a.meta,modelUrl:url}:undefined};if(active&&next.meta)registerModel(next.meta);return next;}catch{if(active)setNotice(`无法读取 ${a.name}，可以移除后重新添加`);return {...a,unavailable:true};}}));
    if(!active){created.forEach(u=>URL.revokeObjectURL(u));return;}urls.current=created;setSaved(s=>({...s,assets}));setReady(true);
  })().catch(()=>{if(active){setNotice('部分背景未能恢复，请重新添加');setReady(true);}});return()=>{active=false;created.forEach(u=>URL.revokeObjectURL(u));};},[]);
  useEffect(()=>{
    if(!ready)return;
    let active=true;
    // 名称修复异步进行，不阻塞已缓存背景首屏；保留收藏ID、尺寸及当前选择。
    void (async()=>{
      for(const asset of latest.current.assets){
        if(!active)return;
        if(asset.source!=='game'||!asset.modelId||!asset.meta?.modelUrl||!/[\ufffd]|\?{2,}/.test([asset.name,asset.meta.assetDetail,asset.meta.description].join(' ')))continue;
        try{
          const response=await gameFetch('/__game-assets/metadata/'+encodeURIComponent(asset.modelId));
          if(!response.ok)continue;
          const meta:ModelMeta=await response.json();
          if(!active)return;
          const builtin=MODEL_CATALOG.find(m=>m.id===meta.id);
          const corrected=builtin?{...meta,english:builtin.english,country:builtin.country,kind:builtin.kind}:meta;
          registerModel(corrected);
          setSaved(s=>({...s,assets:s.assets.map(a=>a.id===asset.id?{...a,name:corrected.name,icon:corrected.icon,meta:corrected}:a)}));
        }catch{/* 原文件暂不可读时保留收藏，稍后重新添加可恢复。 */}
      }
    })();
    return()=>{active=false;};
  },[ready]);
  // 磁盘缓存只在实际选择时恢复；启动时不为未选收藏排队转换。
  useEffect(()=>{if(!ready||temporary)return;try{const safe={...saved,assets:saved.assets.map(a=>({...a,url:a.blobId?undefined:a.url,meta:a.meta?{...a.meta,modelUrl:a.blobId?undefined:a.meta.modelUrl}:undefined}))};localStorage.setItem(KEY,JSON.stringify(safe));}catch{setNotice('背景列表未能保存，请检查可用存储空间');}},[saved,ready]);
  const activeAsset=saved.assets.find(a=>a.id===saved.activeId)??null;
  const selected=activeAsset?.kind==='model'?activeAsset.modelId??'game99a':saved.selectedModel;
  const getScale=(id:string)=>Number.isFinite(saved.scales[id])?Math.max(.7,Math.min(2,saved.scales[id])):getModel(id).defaultScale;
  const scale=getScale(selected);
  function applyAsset(id:string){setSaved(s=>{const a=s.assets.find(x=>x.id===id);return a?{...s,activeId:id,selectedModel:a.kind==='model'?a.modelId??s.selectedModel:s.selectedModel}:s;});}
  function openLibrary(tab?:AssetKind){setArmoryOpen(false);setLibraryTab(tab??activeAsset?.kind??'model');setLibraryOpen(true);}
  async function removeAsset(id:string){const a=latest.current.assets.find(x=>x.id===id);if(!a)return;if(a.modelId){releaseModelTemplate(a.modelId);if(a.modelId.startsWith('local-'))await removeLocalModelCache(a.modelId);}if(a.blobId){await deleteFile(a.blobId);const url=urls.current.get(a.blobId);if(url)URL.revokeObjectURL(url);urls.current.delete(a.blobId);}setSaved(s=>{const assets=s.assets.filter(x=>x.id!==id),next=s.activeId===id?(assets.find(x=>x.kind===a.kind)??assets[0]):assets.find(x=>x.id===s.activeId);return {...s,assets,activeId:next?.id??null,selectedModel:next?.kind==='model'?next.modelId??'game99a':assets.some(x=>x.modelId===s.selectedModel)?s.selectedModel:assets.find(x=>x.kind==='model')?.modelId??'game99a'};});}
  function addGameModel(meta:ModelMeta){const builtin=MODEL_CATALOG.find(m=>m.id===meta.id);if(builtin)meta={...meta,english:builtin.english,country:builtin.country,kind:builtin.kind};registerModel(meta);const asset:BackgroundAsset={id:'model:'+meta.id,kind:'model',name:meta.name,source:'game',modelId:meta.id,icon:meta.icon,meta};setSaved(s=>({...s,assets:s.assets.some(a=>a.id===asset.id)?s.assets:[...s.assets,asset]}));}
  async function addFiles(files:File[],kind:AssetKind){const added:string[]=[];for(const file of files){assertModelBudget();const id=crypto.randomUUID(),url=URL.createObjectURL(file),blobId='file:'+id;try{const poster=await validateFile(file,kind,url);assertModelBudget();await putFile(blobId,file);urls.current.set(blobId,url);const name=file.name.replace(/\.[^.]+$/,'');const meta:ModelMeta|undefined=kind==='model'?{id:'local-'+id,name,code:'LOCAL MODEL',english:name,category:'本地',country:'',kind:'rigid',source:'local',modelUrl:url,defaultScale:1.3,assetDetail:'本地GLB模型',description:'使用添加的模型和内嵌贴图。'}:undefined;if(meta){await cacheLocalModel(meta.id,file,name);registerModel(meta);}const asset:BackgroundAsset={id,kind,name,source:'local',url,blobId,poster,modelId:meta?.id,meta};setSaved(s=>({...s,assets:[...s.assets,asset]}));added.push(id);}catch(e){URL.revokeObjectURL(url);urls.current.delete(blobId);await deleteFile(blobId).catch(()=>{});throw new Error(`${String(e instanceof Error?e.message:e)}${added.length?`，之前${added.length}项已添加`:''}`);}}return added;}
  function migrateLegacy(config:AppConfig){
    if(temporary||localStorage.getItem('ee2x.background-library.legacy-migrated'))return;
    if(!hadSavedCollection&&['image','video'].includes(config.backgroundType)){
      const path=config.backgroundType==='image'?config.backgroundImagePath:config.backgroundVideoPath;
      if(path){const asset:BackgroundAsset={id:'legacy-media',kind:config.backgroundType as 'image'|'video',name:'原有自定义背景',source:'local',url:convertFileSrc(path)};setSaved(current=>({...current,assets:[...current.assets,asset],activeId:asset.id}));}
    }
    localStorage.setItem('ee2x.background-library.legacy-migrated','1');
  }
  const value:Value={migrateLegacy,ready,assets:saved.assets,activeAsset,selected,scale,notice,clearNotice:()=>setNotice(''),setSelected:id=>applyAsset('model:'+id),applyModel:(id,size)=>setSaved(s=>({...s,activeId:s.assets.find(a=>a.modelId===id)?.id??s.activeId,selectedModel:id,scales:{...s.scales,[id]:Math.max(.7,Math.min(2,size))}})),applyAsset,getScale,setScale:v=>setSaved(s=>({...s,scales:{...s.scales,[selected]:Math.max(.7,Math.min(2,v))}})),resetScale:()=>setSaved(s=>({...s,scales:{...s.scales,[selected]:getModel(selected).defaultScale}})),removeAsset,addGameModel,addFiles,armoryOpen,openArmory:()=>{setLibraryOpen(false);setArmoryOpen(true);},closeArmory:()=>setArmoryOpen(false),libraryOpen,libraryTab,openLibrary,closeLibrary:()=>setLibraryOpen(false),chooseKind:kind=>{const a=saved.assets.find(x=>x.kind===kind);if(a)applyAsset(a.id);else openLibrary(kind);}};
  return <Context.Provider value={value}>{ready?children:<div className="background-library-boot">正在恢复背景…</div>}</Context.Provider>;
}
export function useBackground(){const value=useContext(Context);if(!value)throw new Error('背景资源尚未初始化');return value;}
