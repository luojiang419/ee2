import {Globe2,ShieldQuestion} from 'lucide-react';

const marks:Record<string,{file:string;emblem?:boolean}>={
  chinese:{file:'cn'},american:{file:'us'},russian:{file:'ru'},english:{file:'gb'},
  french:{file:'fr'},german:{file:'de'},japanese:{file:'jp'},korean:{file:'kp'},
  turkish:{file:'tr'},egyptian:{file:'eg'},greek:{file:'gr'},
  roman:{file:'roman',emblem:true},babylonian:{file:'babylonian',emblem:true},
  inca:{file:'inca',emblem:true},aztec:{file:'aztec',emblem:true},mayan:{file:'mayan',emblem:true},
  zulu:{file:'zulu',emblem:true},maasai:{file:'maasai',emblem:true},
};

export function CountryInsignia({countries,scope,activeCountry,names}:{countries:string[];scope:string;activeCountry:string;names:{id:string;name:string}[]}){
  const ids=countries.includes(activeCountry)?[activeCountry]:scope==='shared'?[]:countries;
  return <div className="armory-country-insignia" aria-label="单位国家标志">
    {ids.length?ids.map(id=>{
      const mark=marks[id],name=names.find(c=>c.id===id)?.name??id;
      const title=`${name}${mark?.emblem?' · 文明徽旗（展示设计）':' · 国旗'}${scope==='shared'?' · 共用单位':''}`;
      return <div className="armory-country-badge" key={id} title={title}>
        {mark?<img src={`/armory/flags/${mark.file}.svg`} alt={`${name}${mark.emblem?'文明徽旗':'国旗'}`} draggable={false}/>:<ShieldQuestion size={20}/>}
        <span>{name}</span>
      </div>;
    }):<div className="armory-country-badge neutral">{scope==='shared'?<Globe2 size={20}/>:<ShieldQuestion size={20}/>}<span>{scope==='shared'?'各国通用':'归属未标注'}</span></div>}
  </div>;
}
