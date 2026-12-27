import {useEffect,useState} from 'react';
import {ArrowUp,Plus,X} from 'lucide-react';
import {loadGameCatalog} from './game-catalog';
import type {FleetMember,FleetLayout} from './fleet-presets';
import type {ModelMeta} from './catalog';
import type {BackgroundAsset} from './asset-storage';

export function FleetEditor({assets,onSave,onClose}:{assets:BackgroundAsset[];onSave:(meta:ModelMeta)=>void;onClose:()=>void}){
  const [choices,setChoices]=useState<FleetMember[]>(()=>Array.from(new Map(assets.flatMap(a=>
    a.meta?.category!=='海军'?[]:a.meta.fleet??[{id:a.modelId!,name:a.name,size:1}]
  ).map(m=>[m.id,m])).values()));
  const [members,setMembers]=useState<FleetMember[]>([]),[name,setName]=useState(''),[choice,setChoice]=useState(choices[0]?.id??''),[warning,setWarning]=useState('');
  useEffect(()=>{
    let active=true;
    loadGameCatalog().then(data=>{
      if(!active)return;
      setChoices(current=>{
        const byId=new Map(current.map(m=>[m.id,m]));
        for(const row of data.models)if(row.category==='海军'&&!byId.has(row.modelId))byId.set(row.modelId,{id:row.modelId,name:row.name,size:1});
        return [...byId.values()];
      });
    }).catch(()=>{if(active)setWarning('游戏目录暂不可用，可从现有舰船中选择。');});
    return ()=>{active=false;};
  },[]);
  const [layout,setLayout]=useState<FleetLayout>('screen');
  const selected=choices.find(m=>m.id===choice);
  function save(){
    const title=name.trim()||members[0].name+'编队';
    const fleet=members.map((m,i)=>({...m,size:i===0?1:m.id===members[0].id?1:.68}));
    onSave({id:'fleet-custom-'+crypto.randomUUID(),name:title,fleetLayout:layout,code:'自定义舰队',english:'CUSTOM FLEET',category:'海军',kind:'naval',country:'自定义',source:'game',defaultScale:1.25,assetDetail:fleet.length+' 艘 · '+fleet[0].name+'领航',description:fleet.map(m=>m.name).join(' · '),fleet});
  }
  return <section className="fleet-editor" aria-label="自定义舰队">
    <header><h3>组建舰队</h3><button aria-label="取消组建" onClick={onClose}><X size={16}/></button></header>
    <label>舰队名称<input value={name} onChange={e=>setName(e.target.value)} placeholder="以旗舰命名"/></label>
    <label>队形<select value={layout} onChange={e=>setLayout(e.target.value as FleetLayout)}><option value="screen">双翼护航</option><option value="diamond">菱形环护</option><option value="echelon">梯次纵列</option></select></label>
    <label>选择舰船<select value={choice} onChange={e=>setChoice(e.target.value)}>{choices.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
    <button type="button" disabled={!selected||members.length>=12} onClick={()=>selected&&setMembers([...members,selected])}><Plus size={15}/>加入编队（{members.length}/12）</button>
    {warning&&<small>{warning}</small>}
    <ol>{members.map((m,i)=><li key={i}><span>{i===0?'旗舰':'护航'} · {m.name}</span>{i>0&&<button aria-label={'设为旗舰 '+m.name} onClick={()=>setMembers([m,...members.filter((_,j)=>i!==j)])}><ArrowUp size={14}/></button>}<button aria-label={'移除 '+m.name} onClick={()=>setMembers(members.filter((_,j)=>i!==j))}><X size={14}/></button></li>)}</ol>
    <button className="background-add-button" disabled={members.length<2} onClick={save}>保存舰队背景</button>
  </section>;
}
