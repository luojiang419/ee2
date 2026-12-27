import {useModelBudgetState} from '../lib/model-resource-budget';
import {useEffect,useRef,useState} from 'react';
import {RotateCcw,Orbit,Scan,ArrowDownToLine} from 'lucide-react';
import type {ModelViewer} from './preview-renderer';
import {isChineseCarrier} from './carrier-timeline.js';
import {combatService,skipsAssembly} from './equipment-cinema.js';
import {getModel} from './catalog';
import {readClimate,type Climate} from './scene-climate';
export function ModelPreview({modelId,scale=1,climate,enabled=true,compact=false}:{modelId:string;scale?:number;climate?:Climate;enabled?:boolean;compact?:boolean}){
  const budget=useModelBudgetState();
  const canvas=useRef<HTMLCanvasElement>(null),viewer=useRef<ModelViewer|null>(null),latest=useRef({modelId,scale,climate});latest.current={modelId,scale,climate};
  const [readyKey,setReadyKey]=useState(''),[retry,setRetry]=useState(0),[error,setError]=useState(''),[progress,setProgress]=useState(1);
  const lifecycle=`${modelId}:${enabled}:${budget.suspended}:${budget.resourceGeneration??0}:${retry}`,ready=readyKey===lifecycle;
  useEffect(()=>{if(!enabled||budget.suspended)return;let active=true;const abort=new AbortController();setReadyKey('');setError('');void import('./preview-renderer.js').then(async mod=>{if(!active||!canvas.current)return;const v=await mod.createModelViewer(canvas.current,{id:latest.current.modelId,scale:latest.current.scale,signal:abort.signal,onProgress:p=>{if(active)setProgress(p);}});if(!active){v.dispose();return;}viewer.current=v;v.setScale(latest.current.scale);v.setClimate(latest.current.climate??readClimate(modelId));setReadyKey(lifecycle);}).catch(e=>{if(active)setError(String(e));});return()=>{active=false;abort.abort();viewer.current?.dispose();viewer.current=null;};},[lifecycle]);
  useEffect(()=>{viewer.current?.setScale(scale);},[scale]);
  useEffect(()=>{viewer.current?.setClimate(climate??readClimate(modelId));},[climate,modelId]);
  return <div className={`model-preview ${compact?'compact':''}`}>
    <canvas key={lifecycle} data-preview-ready={ready&&!budget.suspended} ref={canvas} aria-label="模型三维实时预览" />
    {(!ready||error||budget.suspended)&&<div className="model-preview-loading">{budget.suspended?'模型已休眠':error?'预览载入失败':'正在载入三维预览…'}{error&&!budget.suspended&&<button type="button" title={error} onClick={()=>setRetry(value=>value+1)}>重试</button>}</div>}
    <div className="model-preview-chip"><i/>{progress<1?`装配 ${Math.round(progress*100)}%`:'实时三维'}</div>
    <div className="model-preview-tools"><button title="三分之四视角" aria-label="预览三分之四视角" onClick={()=>viewer.current?.setView('hero')}><Orbit size={14}/></button><button title="侧面视角" aria-label="预览侧面视角" onClick={()=>viewer.current?.setView('side')}><Scan size={14}/></button><button title="俯视视角" aria-label="预览俯视视角" onClick={()=>viewer.current?.setView('top')}><ArrowDownToLine size={14}/></button><button title={isChineseCarrier(modelId)?'重播航母CG':combatService(getModel(modelId))==='naval'?'重播舰队展示':skipsAssembly(getModel(modelId))?'重播战斗CG':'预览装配'} aria-label={isChineseCarrier(modelId)?'预览航母CG':combatService(getModel(modelId))==='naval'?'预览舰队展示':skipsAssembly(getModel(modelId))?'预览战斗CG':'预览模型装配'} onClick={()=>viewer.current?.replay()}><RotateCcw size={14}/></button></div>
    <span className="model-preview-hint">拖动旋转 · 滚轮缩放</span>
  </div>;
}
