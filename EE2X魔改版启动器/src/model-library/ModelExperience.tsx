import {useEffect,useLayoutEffect,useState} from 'react';
import {createPortal} from 'react-dom';
import type {AppConfig} from '../lib/types';
import {useModelBudget,useModelBudgetState} from '../lib/model-resource-budget';
import {setGameResourceDirectory} from '../lib/game-resources';
import {BackgroundProvider,useBackground} from './BackgroundContext';
import {SwitchModelButton,ModelSizeControl} from './ModelControls';
import {ModelPreview} from './ModelPreview';
import {getModel} from './catalog';
import {GameImage} from './GameImage';
import type {AssetKind} from './asset-storage';
import {ArmoryButton} from '../armory/Armory';
import {TankBackground} from '../tank-background/TankBackground';
import {clearModelTemplates} from './game-models.js';
import {Boxes,Image as ImageIcon,Film,Check,FolderOpen,RotateCcw} from 'lucide-react';

export interface ModelMedia {image:string;video:string;model:boolean;}
interface Props {config:AppConfig;activePage:string;obscured:boolean;controlsHost:HTMLElement|null;dockHost?:HTMLElement|null;settingsHost:HTMLElement|null;settingsPreviewHost?:HTMLElement|null;staticBackground?:string;onMedia:(media:ModelMedia|null)=>void;}

function ActiveExperience(props:Props){
  const bg=useBackground(),budget=useModelBudgetState();
  useLayoutEffect(()=>{setGameResourceDirectory(props.config.gameDir);bg.migrateLegacy(props.config);},[props.config.gameDir]);
  const asset=bg.activeAsset,model=asset?.kind==='model'&&!asset.unavailable;
  const [settingsKind,setSettingsKind]=useState<AssetKind>(asset?.kind??'model');
  useEffect(()=>{if(asset?.kind)setSettingsKind(asset.kind);},[asset?.kind]);
  const settingsAssets=bg.assets.filter(item=>item.kind===settingsKind),selectedModel=getModel(bg.selected);
  function chooseSettingsKind(kind:AssetKind){setSettingsKind(kind);if(asset?.kind!==kind){const first=bg.assets.find(item=>item.kind===kind&&!item.unavailable);if(first)bg.applyAsset(first.id);}}

  useEffect(()=>{props.onMedia({image:model&&budget.suspended?props.staticBackground??'':asset?.kind==='image'?asset.url??'':'',video:asset?.kind==='video'?asset.url??'':'',model});},[asset?.url,asset?.kind,asset?.id,model,budget.suspended,props.staticBackground]);
  useEffect(()=>()=>{props.onMedia(null);clearModelTemplates();},[]);
  return <>
    <TankBackground activePage={props.activePage} enabled={!!props.config.gameDir&&model&&!budget.suspended} obscured={props.obscured} controlsHost={props.dockHost}/>
    {props.controlsHost&&createPortal(<><SwitchModelButton/><ArmoryButton/></>,props.controlsHost)}
    {props.settingsHost&&createPortal(<>
      <section className="settings-section glass-lite display-background-section" aria-label="启动器背景">
        <div className="settings-section-header"><div><div className="section-title">启动器背景</div><div className="section-subtitle">选择左侧素材，右侧即时预览。</div></div></div>
        <div className="display-background-kinds" role="group" aria-label="背景类型">
          <button type="button" aria-pressed={settingsKind==='model'} onClick={()=>chooseSettingsKind('model')}><Boxes size={19}/><strong>模型</strong></button>
          <button type="button" aria-pressed={settingsKind==='image'} onClick={()=>chooseSettingsKind('image')}><ImageIcon size={19}/><strong>图片</strong></button>
          <button type="button" aria-pressed={settingsKind==='video'} onClick={()=>chooseSettingsKind('video')}><Film size={19}/><strong>视频</strong></button>
        </div>
        <div className="display-asset-list" role="group" aria-label="已有背景素材">
          {settingsAssets.map(item=><button type="button" className={`display-asset-card ${asset?.id===item.id?'active':''}`} key={item.id} disabled={item.unavailable} aria-pressed={asset?.id===item.id} aria-label={`使用${item.name}`} title={item.unavailable?`${item.name} · 文件不可用，请在背景库重新添加`:item.name} onClick={()=>bg.applyAsset(item.id)}>
            <span className={`display-asset-thumbnail ${item.kind==='model'?'model':''}`}>{item.kind==='model'?(item.icon?<GameImage src={item.icon} alt=""/>:<Boxes size={23}/>):item.kind==='image'&&item.url?<GameImage src={item.url} alt=""/>:item.poster?<GameImage src={item.poster} alt=""/>:<Film size={23}/>}</span>
            <span className="display-asset-name">{item.name}</span>{asset?.id===item.id&&<Check size={13} className="display-asset-check"/>}
          </button>)}
          {!settingsAssets.length&&<div className="display-assets-empty">还没有{settingsKind==='image'?'图片':settingsKind==='video'?'视频':'模型'}背景，可在背景库添加。</div>}
        </div>
        <button className="display-library-manage" type="button" onClick={()=>bg.openLibrary(settingsKind)}><FolderOpen size={15}/>管理背景库 · 添加与移除</button>
      </section>
      {model&&<section className="settings-section glass-lite display-model-options" aria-label="模型尺寸设置"><div className="display-model-options-heading"><span>模型调整</span><small>{selectedModel.code}</small></div><ModelSizeControl/><button className="model-size-reset" type="button" onClick={bg.resetScale}><RotateCcw size={13}/>恢复推荐尺寸</button></section>}
    </>,props.settingsHost)}
    {props.settingsPreviewHost&&createPortal(<>
      <div className="display-preview-heading"><div><span>{asset?.kind==='model'?'实时三维':asset?.kind==='video'?'视频预览':asset?.kind==='image'?'图片预览':'背景预览'}</span><h3>{asset?.name??'选择背景素材'}</h3>{model&&<p>{selectedModel.country} · {selectedModel.category}装备</p>}</div><button type="button" className="display-preview-library" onClick={()=>bg.openLibrary(asset?.kind??settingsKind)}>背景库<FolderOpen size={15}/></button></div>
      <div className={`display-preview-stage ${model?'model-stage':''}`} role="region" aria-label="当前背景预览">
        {model?<ModelPreview modelId={bg.selected} scale={bg.scale} enabled={!bg.libraryOpen&&!bg.armoryOpen} compact/>:asset?.unavailable||!asset?.url?<div className="display-preview-empty"><Boxes size={34}/><span>{asset?'背景文件暂不可用，请重新选择':'从左侧选择一个模型、图片或视频'}</span></div>:asset.kind==='image'?<img className="display-preview-image" src={asset.url} alt={asset.name}/>:asset.kind==='video'?(budget.suspended?<div className="display-preview-empty"><Film size={34}/><span>游戏运行中，视频预览已暂停</span></div>:<video className="display-preview-video" src={asset.url} controls muted playsInline preload="metadata"/>):null}
      </div>
      <div className="display-preview-footer"><span>{model?'拖动旋转 · 滚轮缩放':asset?.kind==='video'?'在预览中播放或暂停视频':'背景选择会自动保存并应用'}</span><span>游戏运行时自动释放预览资源</span></div>
    </>,props.settingsPreviewHost)}
  </>;
}

export default function ModelExperience(props:Props){
  const budget=useModelBudget();
  if(!budget.enabled)return null;
  return <BackgroundProvider key={props.config.gameDir}><ActiveExperience {...props}/></BackgroundProvider>;
}
