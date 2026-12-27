import type {ModelMeta} from './catalog';

export type FleetLayout = 'screen'|'echelon'|'diamond';
export interface FleetMember {id:string; name:string; size:number;}

// 成员对应游戏武备库的国家、时代升级和实际模型。第一艘为旗舰。
const lineups = [
  {code:"cn", country:"中国", epoch:14, name:"福建舰 · 远海护航", icon:"", members:[
    {"id":"game-a7d28f1c2aa9a717e28a","name":"福建舰","size":1},
    {"id":"type055","name":"中国海军055导弹驱逐舰","size":0.66},
    {"id":"game-37c7a43aca0b6757cc2e","name":"海军052D导弹驱逐舰","size":0.57},
    {"id":"game-3984208b6a2f03f2a1d3","name":"中国海军054A导弹护卫舰","size":0.43},
    {"id":"game-3984208b6a2f03f2a1d3","name":"中国海军054A导弹护卫舰","size":0.43},
  ]},
  {code:"us", country:"美国", epoch:14, name:"福特级 · 大洋巡航", icon:"/game-icons/b89b9304fd874615de0c.png", members:[
    {"id":"game-b89b9304fd874615de0c","name":"福特级","size":1},
    {"id":"ticonderoga","name":"提康德罗加级巡洋舰","size":0.66},
    {"id":"game-a1e9aca48a0df50cda01","name":"阿利伯克III型驱逐舰","size":0.57},
    {"id":"game-5199443f4ddd65ad277b","name":"FFG护卫舰","size":0.43},
    {"id":"game-5199443f4ddd65ad277b","name":"FFG护卫舰","size":0.43},
  ]},
  {code:"ru", country:"俄罗斯", epoch:14, name:"乌里扬诺夫斯克号 · 北方舰队", icon:"/game-icons/c583ed40febdd80b0bc3.png", members:[
    {"id":"game-c583ed40febdd80b0bc3","name":"乌里扬诺夫斯克号","size":1},
    {"id":"game-841a1d8dc4cd690e0271","name":"基洛夫级巡洋舰","size":0.66},
    {"id":"game-1b5be2b42ec1c28f6a6c","name":"领袖级驱逐舰","size":0.57},
    {"id":"game-bdfc9b0ecdb6a9225651","name":"22350型护卫舰","size":0.43},
    {"id":"game-bdfc9b0ecdb6a9225651","name":"22350型护卫舰","size":0.43},
  ]},
  {code:"jp", country:"日本", epoch:12, name:"信浓号 · 联合舰队", icon:"", members:[
    {"id":"game-2d66ae5f9672260435c7","name":"信浓号","size":1},
    {"id":"game-9c996c56b053634ce1ee","name":"大和号战列舰","size":0.66},
    {"id":"game-4b105cfa218534710d98","name":"高雄号","size":0.57},
    {"id":"game-6b41712cb672005ad1d4","name":"岛风级驱逐舰","size":0.43},
    {"id":"game-6b41712cb672005ad1d4","name":"岛风级驱逐舰","size":0.43},
  ]},
  {code:"fr", country:"法国", epoch:12, name:"贝亚恩号 · 大西洋分舰队", icon:"/game-icons/5ddfd137c98139bf5331.png", members:[
    {"id":"game-5ddfd137c98139bf5331","name":"贝亚恩号","size":1},
    {"id":"game-5caf73c1f300711898dc","name":"黎塞留号战列舰","size":0.66},
    {"id":"game-7645b04b51761d812ea8","name":"敦克尔克号","size":0.57},
    {"id":"game-54bfd368340a4b10b5cd","name":"F级护卫舰 / 护卫舰","size":0.43},
    {"id":"game-54bfd368340a4b10b5cd","name":"F级护卫舰 / 护卫舰","size":0.43},
  ]},
  {code:"uk", country:"英国", epoch:12, name:"暴怒号 · 本土舰队", icon:"/game-icons/e934c5308615b8266111.png", members:[
    {"id":"game-e934c5308615b8266111","name":"暴怒号","size":1},
    {"id":"game-e8125dfabc0366a9d76c","name":"英国胡德号","size":0.66},
    {"id":"game-c06abbc2f402aeb6b75f","name":"英国乔治亲王号","size":0.57},
    {"id":"game-54bfd368340a4b10b5cd","name":"护卫舰","size":0.43},
    {"id":"game-54bfd368340a4b10b5cd","name":"护卫舰","size":0.43},
  ]},
];

// 两艘同型潜艇以浮航姿态显示，已有护航舰和新增舰型共同组成十二舰。
const additions:Record<string,{surface:FleetMember;sub:FleetMember;repeat:number[]}>={
  cn:{surface:{id:'game-2e9b7a767c9b632e8653',name:'052C导弹驱逐舰',size:.54},sub:{id:'game-fd4f7597192ad8f0eb4a',name:'039B型潜艇',size:.36},repeat:[1,2,3]},
  us:{surface:{id:'game-140d0eb62c4c2f0b2605',name:'朱姆沃尔特级驱逐舰',size:.63},sub:{id:'game-0c9461d9a66bea1e2dbc',name:'弗吉尼亚级攻击核潜艇',size:.42},repeat:[1,2,2]},
  ru:{surface:{id:'game-dd0f4b13ae34b82aebe4',name:'1155型反潜驱逐舰',size:.56},sub:{id:'game-ed60abf76d3659aef4e9',name:'阿库拉级核潜艇',size:.43},repeat:[2,2,3]},
  jp:{surface:{id:'game-4b105cfa218534710d98',name:'高雄级重巡洋舰',size:.57},sub:{id:'game-bac7ea2e58c96b157f3f',name:'伊十五型潜艇',size:.38},repeat:[3,4,3]},
  fr:{surface:{id:'game-ff9444f5c4990af9c854',name:'第12时代驱逐舰',size:.46},sub:{id:'game-3c52f11b606a55ceb70b',name:'叙尔克夫型潜艇',size:.42},repeat:[3,4,3]},
  uk:{surface:{id:'game-9466cb0d65222c4108dc',name:'苏塞克斯号同型巡洋舰',size:.57},sub:{id:'game-bbbc0097e50e620c9721',name:'T级潜艇',size:.38},repeat:[3,4,3]},
};
export const FLEET_PRESETS:ModelMeta[]=lineups.map(p=>{
  const {surface,sub,repeat}=additions[p.code];
  const reinforcements=p.code==='uk'
    ?[p.members[3],...Array(2).fill({id:'game-ff9444f5c4990af9c854',name:'F级驱逐舰',size:.46})]
    :repeat.map(i=>p.members[i]);
  const members:FleetMember[]=[...p.members,...reinforcements,surface,surface,sub,sub];
  const counts=new Map<string,number>();
  for(const ship of members)counts.set(ship.name,(counts.get(ship.name)??0)+1);
  return {
  id:`fleet-${p.code}-${p.epoch}`, name:p.name, country:p.country, epoch:p.epoch,
  code:`${p.country} · 第${p.epoch}时代`, english:p.code.toUpperCase()+' CARRIER GROUP',
  fleetLayout:['us','jp'].includes(p.code)?'diamond':['ru','uk'].includes(p.code)?'echelon':'screen',
  category:'海军',kind:'naval',source:'game',defaultScale:1.25,icon:p.icon,fleet:members,
  assetDetail:`第${p.epoch}时代 · 1 艘航母、9 艘水面护航舰、2 艘潜艇`,
  description:[...counts].map(([name,n])=>n>1?name+' ×'+n:name).join(' · ')
  };
});

// 自定义舰队也按旗舰识别航空队，旧收藏沿用同一映射。
const aircraft = [
  ['792021d6353980db2f8d','歼-15'],
  ['a6e53f5a59d829947ddc','F/A-18E/F 超级大黄蜂'],
  ['83990b900f78d71c02a8','苏-33'],
  ['98561f453679ebc095d5','A6M 零式'],
  ['c7e7c65951d19f813d95','LN.401'],
  ['c9a4ff01505aabaecb22','剑鱼式'],
];
export function embarkedAircraft(flagship:string){
  const index=lineups.findIndex(p=>p.members[0].id===flagship);
  return index<0?undefined:{id:'game-'+aircraft[index][0],name:aircraft[index][1]};
}
