import {useLayoutEffect,useState} from 'react';
import './war-chronicle.css';
import design from './design-source.json';

const FADE_MS=440;
/** 快速读取不闪现；就绪内容立即可用，播放器随后平滑退场。 */
export function WarChronicle({label,className='',active=true,immediate=false}:{label:string;className?:string;active?:boolean;immediate?:boolean}){
  const [mounted,setMounted]=useState(active),[visible,setVisible]=useState(false),[leaving,setLeaving]=useState(false);
  useLayoutEffect(()=>{
    if(active){setMounted(true);setLeaving(false);const timer=window.setTimeout(()=>setVisible(true),180);return()=>window.clearTimeout(timer);}
    if(!visible||immediate||matchMedia('(prefers-reduced-motion:reduce)').matches){setMounted(false);setVisible(false);setLeaving(false);return;}
    setLeaving(true);const timer=window.setTimeout(()=>{setMounted(false);setVisible(false);},FADE_MS+80);return()=>window.clearTimeout(timer);
  },[active,immediate]);
  if(!mounted)return null;
  return <div className={`war-chronicle ${className}${leaving?' is-leaving':''}`} data-phase={leaving?'leaving':'loading'} role="status" aria-label={active?label:'已就绪'} aria-live="polite" aria-hidden={leaving||undefined} onTransitionEnd={event=>{if(!active&&leaving&&event.target===event.currentTarget&&event.propertyName==='opacity'){setMounted(false);setVisible(false);}}}>
    {visible&&<iframe className="war-chronicle-art" src={`/loading/war-chronicle.html?v=${design.playerSha256.slice(0,16)}`} title="烽火长卷：人类战争历程" sandbox="allow-scripts" tabIndex={-1}/>}
  </div>;
}
