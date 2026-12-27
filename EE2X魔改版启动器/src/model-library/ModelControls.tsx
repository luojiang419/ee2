import {Boxes,RotateCcw,ArrowUpRight} from 'lucide-react';
import {useBackground} from './BackgroundContext';
import {getModel} from './catalog';
import {ModelPreview} from './ModelPreview';
import './model-library.css';

export function SwitchModelButton(){const bg=useBackground();return <button className="stack-action model-switch-action" type="button" onClick={()=>bg.openLibrary()}><Boxes size={24}/><span>更换背景</span></button>;}
export function ModelSizeControl({label='模型尺寸'}:{label?:string}){
  const bg=useBackground(),recommended=getModel(bg.selected).defaultScale;
  return <div className="model-size-control"><label><span>{label}</span><output>{Math.round(bg.scale*100)}<small>%</small></output><input aria-label={label} type="range" min="70" max="200" step="5" value={Math.round(bg.scale*100)} onChange={e=>bg.setScale(Number(e.target.value)/100)}/></label><div className="model-size-presets"><button type="button" onClick={()=>bg.setScale(1)}>紧凑 100%</button><button type="button" onClick={bg.resetScale}>推荐 {Math.round(recommended*100)}%</button><button type="button" onClick={()=>bg.setScale(1.7)}>大幅 170%</button></div></div>;
}
export function ModelSettings(){
  const bg=useBackground(),model=getModel(bg.selected);
  return <section className="field-card model-settings-card" aria-label="模型尺寸与实时预览"><div className="model-settings-heading"><div><span className="model-eyebrow">3D BACKGROUND COLLECTION</span><h3>模型尺寸与实时预览</h3><p>调整尺寸会同步显示在背景和预览窗口中，每个型号分别记忆。</p></div><button type="button" onClick={()=>bg.openLibrary()}>更换背景<ArrowUpRight size={15}/></button></div><div className="model-settings-grid"><div className="model-settings-options"><span className="model-code">{model.code}</span><h4>{model.name}</h4><p>{model.country} · {model.category}装备</p><ModelSizeControl/><button className="model-size-reset" type="button" onClick={bg.resetScale}><RotateCcw size={13}/>恢复推荐尺寸</button></div><ModelPreview modelId={bg.selected} scale={bg.scale} enabled={!bg.libraryOpen&&!bg.armoryOpen} compact/></div></section>;
}
