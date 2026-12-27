import {useModelBudgetState} from '../lib/model-resource-budget';
import {useEffect,useRef,useState,type CSSProperties,type RefObject} from 'react';
import {getEraTheme} from './GeneratedEraTheme';
import './armory-atmosphere.css';

export function ArmoryAtmosphere({epoch,category,host}:{epoch:number;category:string;host:RefObject<HTMLDialogElement>}){
  const asset=getEraTheme(epoch,category),slug=asset.files.page,atmosphere=asset.atmosphere;
  const layer=useRef<HTMLDivElement>(null);
  const [scene,setScene]=useState({current:slug,previous:''});
  const [loaded,setLoaded]=useState(false);
  const [visible,setVisible]=useState(()=>!document.hidden);
  const [reduced,setReduced]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
  const budget=useModelBudgetState();
  const running=visible&&!reduced&&!budget.suspended;

  useEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)');
    const visibility=()=>setVisible(!document.hidden),motion=()=>setReduced(media.matches);
    document.addEventListener('visibilitychange',visibility);
    media.addEventListener('change',motion);
    return()=>{document.removeEventListener('visibilitychange',visibility);media.removeEventListener('change',motion);};
  },[]);

  useEffect(()=>{
    let active=true;
    const photo=new Image();
    photo.src=slug;
    photo.decode().then(()=>{
      if(!active)return;
      setScene(s=>s.current===slug?s:{current:slug,previous:reduced?'':s.current});
      setLoaded(true);
    }).catch(()=>{/* 图片失败时保留上一张及渐变衬底。 */});
    return()=>{active=false;};
  },[slug,reduced]);

  useEffect(()=>{
    if(!scene.previous)return;
    const timer=window.setTimeout(()=>setScene(s=>({...s,previous:''})),1400);
    return()=>clearTimeout(timer);
  },[scene.current,scene.previous]);

  useEffect(()=>{
    const node=layer.current,dialog=host.current;
    const pointer=matchMedia('(hover:hover) and (pointer:fine) and (min-width:901px)');
    if(!running||!node||!dialog)return;
    let frame=0,x=0,y=0;
    const render=()=>{node.style.setProperty('--armory-drift-x',`${x.toFixed(2)}px`);node.style.setProperty('--armory-drift-y',`${y.toFixed(2)}px`);frame=0;};
    const move=(event:PointerEvent)=>{
      if(!pointer.matches||event.buttons)return;
      const rect=dialog.getBoundingClientRect();
      x=(Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width))-.5)*24;
      y=(Math.max(0,Math.min(1,(event.clientY-rect.top)/rect.height))-.5)*16;
      if(!frame)frame=requestAnimationFrame(render);
    };
    const reset=()=>{x=0;y=0;if(!frame)frame=requestAnimationFrame(render);};
    dialog.addEventListener('pointermove',move,{passive:true});
    dialog.addEventListener('pointerleave',reset);
    pointer.addEventListener('change',reset);
    return()=>{
      dialog.removeEventListener('pointermove',move);dialog.removeEventListener('pointerleave',reset);
      pointer.removeEventListener('change',reset);cancelAnimationFrame(frame);
      node.style.setProperty('--armory-drift-x','0px');node.style.setProperty('--armory-drift-y','0px');
    };
  },[running,host]);

  return <div ref={layer} className="armory-atmosphere" aria-hidden="true" data-running={running} data-atmosphere={atmosphere} data-epoch={epoch} data-scene={scene.current} data-loaded={loaded}>
    <div className="armory-photo-plane">
      <div className="armory-photo-camera">
        <img key={scene.current} className="armory-epic-photo" src={scene.current} alt=""/>
        {scene.previous&&<img key={`out-${scene.previous}`} className="armory-epic-photo armory-photo-outgoing" src={scene.previous} alt=""/>}
      </div>
    </div>
    <div className="armory-photo-shade"/>
    <div className="armory-ambient-fx">
      <div className="armory-haze"/><div className="armory-haze far"/>
      <div className="armory-motes">{Array.from({length:24},(_,i)=><i key={i} style={{'--mote-x':`${(i*37+7)%100}%`,'--mote-y':`${(i*23+9)%98}%`,'--mote-size':`${i%3+1}px`,'--mote-delay':`${-i*2.7}s`,'--mote-duration':`${17+i%7*3}s`} as CSSProperties}/>)}</div>
    </div>
  </div>;
}
