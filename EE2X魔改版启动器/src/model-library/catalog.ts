import {FLEET_PRESETS,type FleetMember,type FleetLayout} from './fleet-presets';
import {registerModelSource} from './game-models.js';
const BUILTIN_ICONS:Record<string,string>={"game99a": "/game-icons/789f3f27683255b48281.png", "f22": "/game-icons/214c06e376329ea50869.png", "f35": "/game-icons/96c6f5d0bfaa81dcf0f7.png", "x47": "/game-icons/edccebce6f138a4e2953.png", "shandong": "/game-icons/cffdcac6824a9e9880e4.png", "j20": "/game-icons/286b0ce97f2412bf3810.png", "hq9": "/game-icons/a4c9ef036f0230d651b4.png", "su57": "/game-icons/f5a465817e3bcfe617d1.png"};
const ORIGINAL_CATALOG = [
  {id:'ticonderoga',epoch:14,name:'提康德罗加级 巡洋舰',code:'TICONDEROGA',english:'TICONDEROGA CLASS CRUISER',category:'海军',country:'美国',kind:'naval',source:'game',assetDetail:'第14时代原模型 · 三舰编队巡航',description:'采用游戏第14时代升级后的提康德罗加级原模型、涂装与单位图标。领舰与两艘僚舰在海上编队巡航。',defaultScale:1.35},
  {id:'tu160',name:'图-160 战略轰炸机',code:'TU-160',english:'TU-160 STRATEGIC BOMBER',category:'航空',country:'俄罗斯',kind:'aircraft',source:'game',assetDetail:'游戏原模型 · 飞行机动与机腹发射CG',description:'使用游戏tu160原模型与贴图。完整机体直接进入云端掠飞、侧倾转弯、机腹投放与导弹点火追踪，循环展示飞行和攻击。',defaultScale:1.3},
  {id:'leopard2a6',name:'豹2A6 主战坦克',code:'LEOPARD 2A6',english:'LEOPARD 2A6 MAIN BATTLE TANK',category:'陆地',country:'德国',kind:'armor',source:'game',assetDetail:'游戏原模型 · 车间汇聚装配与部件特写',description:'使用游戏Leopard2A6原模型与贴图，在99A同类装配车间汇聚履带、车体与炮塔，并以低机位、履带和炮塔镜头展示。',defaultScale:1.35},
  {id:'type055',epoch:14,name:'055型 导弹驱逐舰',code:'TYPE 055',english:'TYPE 055 GUIDED MISSILE DESTROYER',category:'海军',country:'中国',kind:'naval',source:'game',assetDetail:'第14时代原模型 · 三舰编队巡航',description:'采用游戏第14时代055原模型、涂装与单位图标。领舰与两艘僚舰保持队形，镜头依次展示全景、侧舷与舰尾。',defaultScale:1.35},
  {id:'ztz99a',name:'99A 主战坦克',code:'ZTZ-99A',english:'TYPE 99A MAIN BATTLE TANK',category:'陆地',country:'中国',kind:'armor',source:"prototype",assetDetail:"原演示模型 · 可与游戏99A对照",description:"保留之前的程序化装配演示。几何为展示构型，收藏库另有游戏原99A供对照。",defaultScale:1.35},
  {id:'gj11',name:'攻击-11 无人机',code:'GJ-11',english:'GJ-11 UNMANNED COMBAT AIRCRAFT',category:'航空',country:'中国',kind:'uav',source:"prototype",assetDetail:"演示原型 · 未找到对应游戏资产",description:"现有程序化原型尚未达到写实要求。游戏中找到的是X-47，另设独立型号供比较。",defaultScale:1.3},
  {id:'hq9',name:'红旗-9 防空系统',code:'HQ-9',english:'HQ-9 AIR DEFENSE SYSTEM',category:'防空',country:'中国',kind:'air-defense',source:"game",assetDetail:"游戏原模型 · 原贴图 · 运输展示姿态",description:"直接转换游戏Hq9.nifcache及原车体贴图，保留驾驶室、底盘与筒架；静态展示不显示游戏独立飞行弹体。原资产未证明为9B改型。",defaultScale:1.25},
  {id:'patriot',name:'爱国者 发射系统',code:'M901 PATRIOT',english:'M901 PATRIOT LAUNCHING SYSTEM',category:'防空',country:'美国',kind:'air-defense',source:"prototype",assetDetail:"演示原型 · 未找到对应游戏资产",description:"程序化原型尚未达到写实要求；本次游戏资源扫描未找到可确认的爱国者模型，等待真实资产替换。",defaultScale:1.3},
  {id:'shandong',name:'山东舰 航空母舰',code:'CV-17',english:'SHANDONG AIRCRAFT CARRIER',category:'海军',country:'中国',kind:'naval',source:"game",assetDetail:"福建舰＋山东舰 · 3组×4架舰载机 · 十二舰CG",description:"使用福建舰、山东舰、3艘055A、6艘054A与1艘补给舰的游戏原模型。两舰各起飞一架，空中汇入三组各4架舰载机与1架空警2000；长巡航后两舰各回收一架，镜头间硬切。",defaultScale:1.35},
  {id:'j20',name:'歼-20',code:'J-20',english:'J-20 STEALTH FIGHTER',category:'航空',country:'中国',kind:'fighter',source:"game",assetDetail:"21,430 三角面 · 512px 原贴图 · 3 个原网格",description:"直接转换游戏J20B.nifcache，保留机体曲面、鸭翼、进气口、喷口、座舱玻璃及原UV。原贴图精度限制近景清晰度。",defaultScale:1.3},
  {id:'f22',name:'F-22 猛禽',code:'F-22 RAPTOR',english:'F-22 RAPTOR STEALTH FIGHTER',category:'航空',country:'美国',kind:'fighter',source:"game",assetDetail:"7,430 三角面 · 512px 原贴图 · 单网格",description:"直接转换游戏F22A.nifcache及原F22A贴图。保留原机体、进气口、座舱与翼面轮廓；单网格采用整体入场。",defaultScale:1.3},
  {id:'f35',name:'F-35B 闪电 II',code:'F-35B',english:'F-35B LIGHTNING II',category:'航空',country:'美国',kind:'fighter',source:"game",assetDetail:"5,100 三角面 · 256–512px 原贴图 · 4 个原网格",description:"直接转换游戏F35B.nifcache。采用确有可读原贴图的B型，不把B型标为F-35A；保留原几何和UV。",defaultScale:1.3},
  {id:'su57',name:'苏-57',code:'SU-57',english:'SU-57 STEALTH FIGHTER',category:'航空',country:'俄罗斯',kind:'fighter',source:"game",assetDetail:"1,318 三角面 · 512px 原贴图 · 单网格",description:"直接转换游戏Su57.nifcache及GVRJ_Su57原贴图。属于低面数战略游戏资产，可作外形参照，近景曲面精度仍有限。",defaultScale:1.3},
  {"id": "game99a", "name": "99A · 游戏原模型", "code": "ZTZ-99A / GAME", "english": "TYPE 99A MAIN BATTLE TANK", "category": "陆地", "country": "中国", "kind": "armor", "source": "game", "assetDetail": "65,659 三角面 · 512px 原贴图 · 22 个原网格", "description": "直接转换本机China_T99A.nifcache，保留原履带、车轮、炮塔、炮管和UV，按原模型网格分组入场。", "defaultScale": 1.35},
  {"id": "x47", "name": "X-47 无人机", "code": "X-47 / GAME", "english": "X-47 UNMANNED COMBAT AIRCRAFT", "category": "航空", "country": "美国", "kind": "uav", "source": "game", "assetDetail": "17,934 三角面 · 256px 原贴图 · 单网格", "description": "直接转换游戏X47.nifcache及原贴图。原资源是单网格，保留整体入场，不虚构可拆机械结构；此型号并非攻击-11。", "defaultScale": 1.3}
] as const;
export type ModelId=string;
export interface ModelMeta {fleet?:FleetMember[];fleetLayout?:FleetLayout;id:string;epoch?:number;name:string;code:string;english:string;category:string;country:string;kind:string;source:'game'|'local'|'prototype';assetDetail:string;description:string;defaultScale:number;icon?:string;modelUrl?:string;provenance?:string;unitNames?:string[];nameStatus?:string;bindingRevision?:string;}
export const MODEL_CATALOG:ModelMeta[]=ORIGINAL_CATALOG.filter(m=>m.source==='game').map(m=>({...m,modelUrl:`/game-assets/${m.id}.glb`,icon:BUILTIN_ICONS[m.id]??''}));
export const NEW_BACKGROUND_PRESETS=['ticonderoga','tu160','leopard2a6','type055'];
const extraIcons:Record<string,string>={ticonderoga:'58e8359f73dfdf252caa',tu160:'65a5ba3e1112a51dcc76',leopard2a6:'6abc0d835ceb42bd95a9'};
for(const model of MODEL_CATALOG){if(extraIcons[model.id])model.icon=`/game-icons/${extraIcons[model.id]}.png`;if(model.category==='航空'){model.assetDetail='游戏原模型 · 飞行机动与导弹发射CG';model.description='保留游戏原机体和原贴图，直接进入飞行机动、导弹发射与脱离展示。导弹、烟焰和飞行编排为CG演出。';}}
export const NAVAL_BINDING_REVISION='naval-tech-14-v1';
for(const model of MODEL_CATALOG)if(['ticonderoga','type055'].includes(model.id)){
  model.bindingRevision=NAVAL_BINDING_REVISION;
  model.icon=`/game-icons/preset-${model.id}.png?binding=${NAVAL_BINDING_REVISION}`;
  model.modelUrl=`/game-assets/${model.id}.glb?binding=${NAVAL_BINDING_REVISION}`;
}
MODEL_CATALOG.push(...FLEET_PRESETS);
const registry=new Map<string,ModelMeta>(MODEL_CATALOG.map(m=>[m.id,m]));
export function registerModel(meta:ModelMeta){registry.set(meta.id,meta);if(meta.modelUrl)registerModelSource(meta.id,{url:meta.modelUrl,kind:meta.category==='海军'?'naval':meta.category==='航空'||meta.kind==='fighter'||meta.kind==='uav'?'aircraft':meta.kind,source:meta.source,normalize:meta.source==='local',requireMaps:meta.source==='game'});}
export const getModel=(id:string):ModelMeta=>registry.get(id)??registry.get('game99a')!;


