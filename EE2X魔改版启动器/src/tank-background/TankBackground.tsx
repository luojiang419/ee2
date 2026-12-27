import {loadRenderQuality} from '../model-library/render-quality.js';
import {useModelBudgetState,getModelBudget} from '../lib/model-resource-budget';
import {modelPhase} from '../lib/model-diagnostics';
import {listen} from '@tauri-apps/api/event';
import {Armory} from '../armory/Armory';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, Pause, Play, Crosshair, Eye, SlidersHorizontal,Scan,Rotate3D,Plane } from 'lucide-react';
import type { TankController, TankState } from './renderer';
import './tank-background.css';
import {useBackground} from '../model-library/BackgroundContext';
import {ModelLibrary} from '../model-library/ModelLibrary';
import {ModelSizeControl} from '../model-library/ModelControls';
import {getModel} from '../model-library/catalog';
import {prepareGameModel} from '../model-library/game-models.js';
import {combatService,skipsAssembly,combatShots,fleetCameraOptions,AIR_COMBAT_SHOTS} from '../model-library/equipment-cinema.js';
import {isChineseCarrier,CARRIER_SHOTS} from '../model-library/carrier-timeline.js';

const initial:TankState={ready:false,progress:0,playing:true,follow:false,autoRotate:true,formation:false,aircraftShot:'auto',carrierShot:'auto',carrierTime:0,carrierDuration:240,carrierPhase:'fleet',combatTime:0,combatDuration:0,combatShot:'auto',combatPhase:'',combatMissiles:0,depthOfField:false,exhaust:true,exhaustAvailable:false,quality:loadRenderQuality(),finish:'original',exposure:1.15,yaw:0,fps:0,page:'home',modelId:'game99a',modelScale:1.35};
export function TankBackground({activePage,enabled=true,obscured=false,controlsHost}:{activePage:string;enabled?:boolean;obscured?:boolean;controlsHost?:HTMLElement|null}){
  const budget=useModelBudgetState();
  const bg=useBackground(),selection=useRef({id:bg.selected,scale:bg.scale});selection.current={id:bg.selected,scale:bg.scale};
  const host=useRef<HTMLDivElement>(null),engine=useRef<TankController|null>(null),page=useRef(activePage),visible=useRef(enabled&&!obscured);
  const [state,setState]=useState(initial),[expanded,setExpanded]=useState(false),[hiddenUI,setHiddenUI]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  useEffect(()=>{if(!enabled)setHiddenUI(false);},[enabled]);
  const [retry,setRetry]=useState(0),[downloadStatus,setDownloadStatus]=useState('');
  const [dock,setDock]=useState<{left:number;top:number;width:number}|null>(null);
  // 控制条仍位于场景浮层中，仅按占位栏定位，展开面板不受玩家列表overflow裁切。
  useLayoutEffect(()=>{
    if(!controlsHost||activePage!=='home'||hiddenUI){setDock(null);return;}
    const measure=()=>{const r=controlsHost.getBoundingClientRect();setDock(r.width>0?{left:r.left,top:r.top,width:r.width}:null);};
    measure();const observer=new ResizeObserver(measure);observer.observe(controlsHost);
    window.addEventListener('resize',measure);window.addEventListener('scroll',measure,true);
    return()=>{observer.disconnect();window.removeEventListener('resize',measure);window.removeEventListener('scroll',measure,true);};
  },[controlsHost,activePage,hiddenUI]);
  const isAircraft=getModel(bg.selected).category==='航空';
  const isCarrier=isChineseCarrier(bg.selected);
  const combat= combatService(getModel(bg.selected)),isCombat=skipsAssembly(getModel(bg.selected));
  page.current=activePage;
  visible.current=enabled&&!budget.paused&&activePage==='home'&&!obscured&&!bg.libraryOpen&&!bg.armoryOpen;
  useEffect(()=>{
    if(!enabled)return;
    setError('');setState(initial);modelPhase('mount',selection.current.id);
    let active=true;const abort=new AbortController();
    // 与渲染器模块加载并行读取当前模型，共用prepareGameModel的在途请求。
    void prepareGameModel(selection.current.id).catch(()=>{});
    void import('./renderer.js').then(async({mountTankBackground})=>{
      if(!active||!host.current)return;
      const controller=await mountTankBackground(host.current,{signal:abort.signal,modelId:selection.current.id,modelScale:selection.current.scale,onState:value=>{if(active)setState(value);}});
      if(!active){controller.dispose();return;}engine.current=controller;controller.setPage(page.current);controller.setScale(selection.current.scale);controller.setVisible(visible.current);await controller.setModel(selection.current.id);
    }).catch(value=>{if(active&&value?.name!=='AbortError'&&!getModelBudget().suspended){modelPhase('failed',selection.current.id);setError(String(value));}});
    return()=>{active=false;abort.abort();engine.current?.dispose();engine.current=null;modelPhase('dispose',selection.current.id);};
  },[enabled,retry]);
  useEffect(()=>{if(!('__TAURI_INTERNALS__' in window))return;let disposed=false;const subscription=listen<{id:string;phase:string;downloaded?:number;total?:number}>('plugin-download',({payload:p})=>{if(p.id==='models')setDownloadStatus(p.phase==='ready'?'正在读取本机游戏模型…':`正在准备模型读取组件 ${Math.floor((p.downloaded??0)/Math.max(1,p.total??1)*100)}%`);});subscription.then(stop=>{if(disposed)stop();}).catch(()=>{});return()=>{disposed=true;void subscription.then(stop=>stop()).catch(()=>{});};},[]);
  useEffect(()=>{engine.current?.setPage(activePage);},[activePage]);
  useEffect(()=>{engine.current?.setVisible(enabled&&!budget.paused&&activePage==='home'&&!obscured&&!bg.libraryOpen&&!bg.armoryOpen);},[enabled,budget.paused,activePage,obscured,bg.libraryOpen,bg.armoryOpen]);
  useEffect(()=>{setNotice('');void engine.current?.setModel(bg.selected).catch(value=>{if(value?.name!=='AbortError'&&!getModelBudget().suspended)setNotice(`模型载入失败：${String(value)}`);});},[bg.selected]);
  useEffect(()=>{engine.current?.setScale(bg.scale);},[bg.scale]);
  useEffect(()=>{const show=(event:Event)=>setNotice(String((event as CustomEvent).detail));window.addEventListener('tank-preview-notice',show);return()=>window.removeEventListener('tank-preview-notice',show);},[]);
  useEffect(()=>{if(!notice)return;const timer=window.setTimeout(()=>setNotice(''),4500);return()=>window.clearTimeout(timer);},[notice]);
  useEffect(()=>{const root=host.current?.closest('.app-viewport');root?.classList.toggle('tank-ui-hidden',hiddenUI);return()=>root?.classList.remove('tank-ui-hidden');},[hiddenUI]);
  return <>
    <div className="tank-background-host" ref={host} aria-label="真实启动器动态模型背景" style={enabled&&activePage==='home'?undefined:{display:'none'}} />
    <div className={`tank-background-shade ${activePage==='home'?'':'secondary-page'}`} style={enabled&&activePage==='home'?undefined:{display:'none'}} />
    {enabled&&activePage==='home'&&!obscured&&!state.ready&&<div className="tank-background-loading" role="status">{error?<>3D背景暂不可用：{error}<button className="mini-action" onClick={()=>setRetry(value=>value+1)} type="button">重试</button></>:downloadStatus||`正在准备 ${getModel(bg.selected).name}…`}</div>}
    {notice&&<div className="tank-preview-notice" role="status">{notice}</div>}
    <ModelLibrary/><Armory/>
    <aside className={`tank-preview-controls${dock?' is-docked':''}`} aria-label="3D背景适配调校" style={dock?{left:dock.left,top:dock.top,bottom:'auto',transform:'none',width:dock.width}:undefined} hidden={!enabled||obscured||bg.libraryOpen||bg.armoryOpen||(activePage!=='home'&&!hiddenUI)}>
      <div className="tank-preview-bar">
        <span className="tank-preview-badge"><i />游戏模型背景<small>只读载入</small></span>
        <button className="tank-replay-button" aria-label={isCarrier?'重播航母CG':combat==='naval'?'重播舰队展示':isCombat?'重播战斗CG':'重播背景装配'} title={isCarrier?'重播航母CG':combat==='naval'?'重播舰队展示':isCombat?'重播战斗CG':'重播背景装配'} disabled={!state.ready} onClick={()=>engine.current?.replay()}><RotateCcw size={14}/><span>{isCarrier?'重播航母CG':combat==='naval'?'重播舰队展示':isCombat?'重播战斗CG':'重播装配'}</span></button>
        <button aria-label={isCarrier?(state.autoRotate?'暂停航母CG':'播放航母CG'):isCombat?(state.autoRotate?'暂停战斗CG':'播放战斗CG'):(state.playing?'暂停背景装配':'播放背景装配')} disabled={!state.ready} onClick={()=>engine.current?.togglePlay()}>{((isCarrier||isCombat)?state.autoRotate:state.playing)?<Pause size={14}/>:<Play size={14}/>}</button>
        {!isCarrier&&!isCombat&&<button aria-label={isAircraft&&state.formation?(state.autoRotate?"暂停编队机动":"开启编队机动"):(state.autoRotate?"暂停背景自动旋转":"开启背景自动旋转")} title={isAircraft&&state.formation?"暂停或继续僚机入场与编队机动":"装配完成后缓慢旋转"} aria-pressed={state.autoRotate} disabled={!state.ready} onClick={()=>engine.current?.setAutoRotate(!state.autoRotate)}><Rotate3D size={14}/></button>}
        <button aria-label="展开背景调校" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><SlidersHorizontal size={14}/>{expanded?<ChevronDown size={12}/>:<ChevronUp size={12}/>}</button>
      </div>
      {expanded&&<div className="tank-preview-panel" style={dock?{maxHeight:Math.max(80,dock.top-28)}:undefined}>
        <div className="tank-preview-heading"><strong>{isCarrier?"福建舰＋山东舰 · 双航母CG":getModel(bg.selected).name}</strong><span>{state.fps} FPS</span></div>
        <ModelSizeControl label="快捷模型尺寸"/>
        <label>{isCarrier||isCombat?'演出进度':'装配进度'} <output>{isCarrier?`${Math.floor(state.carrierTime)} / ${state.carrierDuration}秒`:isCombat?`${Math.floor(state.combatTime)} / ${state.combatDuration}秒`:`${Math.round(state.progress*100)}%`}</output><input aria-label={isCarrier?'航母CG进度':isCombat?'战斗CG进度':'背景装配进度'} disabled={!state.ready} type="range" min="0" max="1" step=".001" value={isCarrier?state.carrierTime/state.carrierDuration:isCombat?state.combatTime/Math.max(1,state.combatDuration):state.progress} onChange={e=>engine.current?.setProgress(Number(e.target.value))}/></label>
        {isCarrier&&<><label>航母镜头<select aria-label="航母展示镜头" value={state.carrierShot} disabled={!state.ready} onChange={e=>engine.current?.setCarrierShot(e.target.value)}><option value="auto">完整CG · 自动剪辑</option>{CARRIER_SHOTS.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label><span className="tank-drag-hint">福建舰＋山东舰 · 3组×4架舰载机<br/>3艘驱逐舰＋6艘护卫舰＋补给舰<br/>1架空警2000岸基协同 · 镜头间硬切</span></>}
        {combat&&combat!=='air'&&<label>展示镜头<select aria-label="装备CG镜头" value={state.combatShot} disabled={!state.ready} onChange={e=>engine.current?.setCombatShot(e.target.value)}><option value="auto">完整CG · 自动剪辑</option>{(combat==='naval'&&state.combatDuration===90?fleetCameraOptions:combatShots(combat)).map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>}
        <label>画质<select aria-label="背景渲染画质" value={state.quality} onChange={e=>engine.current?.setQuality(e.target.value)}><option value="high">精细 · 2048阴影</option><option value="ultra">极致 · 4096阴影</option><option value="balanced">性能优先</option></select></label>
        {getModel(bg.selected).source==='game'?<label>原游戏贴图<output>保留原涂装</output></label>:<label>涂装<select aria-label="背景模型涂装" value={state.finish} onChange={e=>engine.current?.setFinish(e.target.value)}><option value="original">原始涂装</option><option value="graphite">石墨冷灰</option><option value="olive">原野橄榄</option><option value="camo">数码迷彩</option></select></label>}
        <label>亮度<output>{state.exposure.toFixed(2)}</output><input aria-label="背景环境亮度" type="range" min=".65" max="1.6" step=".05" value={state.exposure} onChange={e=>engine.current?.setExposure(Number(e.target.value))}/></label>
        <div className="tank-preview-actions"><button aria-pressed={state.follow} onClick={()=>engine.current?.setFollow(!state.follow)}><Crosshair size={13}/>{state.follow?'鼠标跟随已开':'鼠标跟随已关'}</button><button aria-pressed={hiddenUI} onClick={()=>setHiddenUI(!hiddenUI)}><Eye size={13}/>{hiddenUI?'恢复启动器界面':'仅查看背景'}</button></div>
        {isAircraft&&<div className="tank-preview-actions"><button aria-label="切换编队飞行" aria-pressed={state.formation} onClick={()=>engine.current?.setFormation(!state.formation)}><Plane size={13}/>{state.formation?"编队飞行已开":"编队飞行已关"}</button><span className="tank-drag-hint">完整机体直接飞行<br/>编队机动与导弹攻击</span></div>}
        {isAircraft&&<><label>展示镜头<select aria-label="飞机展示镜头" value={state.aircraftShot} disabled={!state.ready} onChange={e=>engine.current?.setAircraftShot(e.target.value)}><option value="auto">自动运镜</option>{AIR_COMBAT_SHOTS.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label><div className="tank-preview-actions"><button aria-label="切换飞机浅景深" aria-pressed={state.depthOfField} onClick={()=>engine.current?.setDepthOfField(!state.depthOfField)}><Eye size={13}/>{state.depthOfField?"浅景深已开":"浅景深已关"}</button><span className="tank-drag-hint">焦点跟随长机<br/>远处僚机自然虚化</span></div></>}
        {isAircraft&&state.exhaustAvailable&&<div className="tank-preview-actions"><button aria-label="切换原生发动机尾迹" aria-pressed={state.exhaust} onClick={()=>engine.current?.setExhaust(!state.exhaust)}>{state.exhaust?"原生发动机尾迹已开":"原生发动机尾迹已关"}</button></div>}
        <div className="tank-preview-actions"><button aria-label="恢复展示视角" onClick={()=>engine.current?.resetView()}><Scan size={13}/>恢复视角</button><span className="tank-drag-hint">空白处拖拽旋转<br/>滚轮缩放</span></div>
        <p>{isCarrier?'海上航母编队 · 起降与镜头循环演出。':combat==='naval'?'领舰与两艘僚舰编队巡航。':isCombat?'原模型与原涂装 · 飞行或海上战斗CG循环演出。':getModel(bg.selected).source==='game'?'保留游戏原网格和原贴图；按原网格分组入场。':'首页按真实布局留出装备展示位置。'}<br/>设置与其他页面自动降低背景亮度。</p>
      </div>}
    </aside>
  </>;
}






