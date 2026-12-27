import * as THREE from 'three';
import {escortStation} from './fleet-flight.js';
import {CARRIER_STATIONS,ESCORT_LAYOUT,SHIP_DIMENSIONS,DECK_ROW_X} from './carrier-fleet-layout.js';

export const CARRIER_DURATION=240;
export const CARRIER_SHOTS=[
  {id:'launch',label:'山东舰 · 单机滑跃起飞',start:0,end:16},
  {id:'climb',label:'首架舰载机 · 爬升入云',start:16,end:25},
  {id:'fujian-hero',label:'福建舰 · 全舰掠过',start:25,end:36},
  {id:'airgroups',label:'十二机 · 三组编队',start:36,end:52},
  {id:'fleet',label:'双航母 · 海面巡航',start:52,end:66},
  {id:'flight',label:'第一机群 · 近距跟拍',start:66,end:80},
  {id:'destroyer-bow',label:'055A驱逐舰 · 舰艏破浪',start:80,end:92},
  {id:'group-two',label:'第二机群 · 翼侧掠过',start:92,end:108},
  {id:'destroyer-side',label:'055A驱逐舰 · 舷侧与舰桥',start:108,end:120},
  {id:'overhead',label:'高空俯瞰 · 十二舰',start:120,end:132},
  {id:'group-three',label:'第三机群 · 编队巡航',start:132,end:145},
  {id:'frigate-side',label:'054A护卫舰 · 全舰伴航',start:145,end:157},
  {id:'awacs',label:'空警2000 · 岸基协同',start:157,end:169},
  {id:'island',label:'山东舰 · 舰岛巡览',start:169,end:178},
  {id:'belly',label:'舰载机 · 机腹仰拍',start:178,end:187},
  {id:'frigate-bridge',label:'054A护卫舰 · 舰桥近景',start:187,end:198},
  {id:'escort',label:'驱护舰与补给 · 全景',start:198,end:208},
  {id:'return',label:'双舰长机 · 返航进近',start:208,end:220},
  {id:'landing',label:'双舰各一架 · 连续回收',start:220,end:240},
];
export const CARRIER_IDS=new Set(['shandong','game-4d346056179d63b2ea12','game-0f1d5beb849e193bfec1','game-a7d28f1c2aa9a717e28a']);
export const isChineseCarrier=id=>CARRIER_IDS.has(id);
export function carrierFleetPoints(){
  const points=[],ships=[...CARRIER_STATIONS.map((s,i)=>({...s,type:i?'fujian':'shandong'})),...ESCORT_LAYOUT];
  for(const ship of ships){const [width,height,length]=SHIP_DIMENSIONS[ship.type];for(const x of [-width/2,width/2])for(const z of [-length/2,length/2])for(const y of [.1,height])points.push(new THREE.Vector3(ship.x+x,y,ship.z+z));}
  return points;
}
const fleetPoints=carrierFleetPoints(),clamp=THREE.MathUtils.clamp;
const smooth=t=>{t=clamp(t,0,1);return t*t*t*(t*(t*6-15)+10);},v=(x,y,z)=>new THREE.Vector3(x,y,z);
const mix=(a,b,t)=>a.clone().lerp(b,t);
function curve(a,b,c,d,t){const q=1-t;return a.clone().multiplyScalar(q*q*q).addScaledVector(b,3*q*q*t).addScaledVector(c,3*q*t*t).addScaledVector(d,t*t*t);}
export const carrierTime=time=>((time%CARRIER_DURATION)+CARRIER_DURATION)%CARRIER_DURATION;
// 双航母分别放飞六架；两架长机保留原镜头的起飞与回收时刻。
export function carrierFlightSchedule(index,mode=CARRIER_STATIONS[index%2].mode){
  const carrier=index%2,slot=Math.floor(index/2),launch=(carrier?18:6)+slot*3.5;
  const release=launch+(mode==='catapult'?3:6),back=(carrier?214:208)-slot*3.5;
  return {carrier,slot,group:Math.floor(index/4),member:index%4,taxi:launch-3,launch,release,join:release+12,back,touch:back+16};
}

function deckSettings(index,decks){const station=CARRIER_STATIONS[index%2];return Array.isArray(decks)?decks[index%2]:{...station,height:typeof decks==='function'?decks:()=>1.21};}
export function patrolPosition(time,index=0){
  return escortStation(time,index).multiplyScalar(11.3);
}
export function sampleAwacs(time){
  const u=time/CARRIER_DURATION*Math.PI*2+.6,p=v(-5+Math.sin(u)*27,15.5+Math.sin(u*2)*.45,-1+Math.cos(u)*30),forward=v(Math.cos(u)*27,.9*Math.cos(u*2),-Math.sin(u)*30).normalize();
  const quaternion=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(forward,new THREE.Vector3(),v(0,1,0)));
  quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(v(0,0,1),.08));return {position:p,quaternion,tangent:forward,phase:'shore-based-patrol'};
}
function flightPoint(time,index,decks){
  const t=carrierTime(time),ship=deckSettings(index,decks),s=carrierFlightSchedule(index,ship.mode),height=ship.height??(()=>1.21),park=v(DECK_ROW_X,0,-4.12+(5-s.slot)*1.05),start=v(.14,0,ship.mode==='catapult'?1.6:-3.56),tip=ship.mode==='catapult'?4.8:5.15,gear=.04;
  const onDeck=p=>{p.y=height(p.z)+gear;p.x+=ship.x;p.z+=ship.z;return p;};
  if(t<s.taxi||t>=s.touch+9)return {position:onDeck(park),phase:'parked',gear:1};
  if(t<s.launch){const u=smooth((t-s.taxi)/6),p=curve(park,v(.06,0,park.z+.03),v(.06,0,ship.mode==='catapult'?park.z+.25:-4.45),start,u);return {position:onDeck(p),phase:'taxi-out',gear:1};}
  if(t<s.release){const u=(t-s.launch)/(s.release-s.launch),p=mix(start,v(.14,0,tip),u*u);onDeck(p);if(ship.mode!=='catapult')p.y+=smooth((u-.82)/.18)*.15;return {position:p,phase:'takeoff-roll',gear:1};}
  if(t<s.join){const u=(t-s.release)/(s.join-s.release),end=patrolPosition(s.join,index),p0=onDeck(v(.14,0,tip));if(ship.mode!=='catapult')p0.y+=.15;const heading=patrolPosition(s.join+.1,index).sub(end).normalize();return {position:curve(p0,p0.clone().add(v(0,.8,8)),end.clone().addScaledVector(heading,-4),end,u).addScaledVector(v(heading.z,0,-heading.x),(s.carrier?-3:3)*16*u*u*(1-u)*(1-u)),phase:'climbing',gear:1-smooth((t-s.release)/2)};}
  if(t<s.back)return {position:patrolPosition(t,index),phase:'formation',gear:0};
  const touchdown=onDeck(v(.14,0,-3.65)),approach=v(ship.x+.14,touchdown.y+2.2,ship.z-18);
  if(t<s.touch-6){const u=(t-s.back)/10,a=patrolPosition(s.back,index),b=patrolPosition(s.back+.1,index).sub(a).normalize().multiplyScalar(6).add(a);return {position:curve(a,b,v(ship.x+(s.carrier?-5:5),touchdown.y+3.3,ship.z-24),approach,u),phase:'returning',gear:smooth((t-s.back-6)/4)};}
  if(t<s.touch){const u=(t-(s.touch-6))/6,p=mix(approach,touchdown,u);p.y=touchdown.y+2.2*Math.pow(1-u,1.3);return {position:p,phase:'approach',gear:1};}
  if(t<s.touch+3){const u=(t-s.touch)/3,p=onDeck(v(.14,0,THREE.MathUtils.lerp(-3.65,-.35,1-(1-u)*(1-u))));return {position:p,phase:'arresting',gear:1};}
  const u=smooth((t-s.touch-3)/6),p=curve(v(.14,0,-.35),v(.14,0,park.z),v(.65,0,park.z),park,u);return {position:onDeck(p),phase:'taxi-in',gear:1};
}
export function sampleCarrierFlight(time,index=0,decks=()=>1.21){
  const pose=flightPoint(time,index,decks),s=carrierFlightSchedule(index,deckSettings(index,decks).mode),before=flightPoint(time-.015,index,decks),after=flightPoint(time+.015,index,decks),t=carrierTime(time),tangent=after.position.clone().sub(before.position),q=new THREE.Quaternion();
  if(pose.phase==='formation')tangent.z+=.08;
  if(pose.phase==='parked'||tangent.lengthSq()<1e-10)tangent.set(0,0,1);tangent.normalize();q.setFromRotationMatrix(new THREE.Matrix4().lookAt(tangent,new THREE.Vector3(),v(0,1,0)));
  if(pose.phase==='taxi-out'){const strength=smooth((t-s.taxi)/.9)*(1-smooth((t-(s.launch-.9))/.9));q.slerp(new THREE.Quaternion(),1-strength);}
  const airborne=['climbing','formation','returning','approach'].includes(pose.phase);
  if(airborne){const bank=pose.phase==='formation'?.12*Math.cos(carrierTime(time)/CARRIER_DURATION*Math.PI*2+.25):pose.phase==='returning'?.12*Math.sin((t-s.back)/10*Math.PI):0;q.multiply(new THREE.Quaternion().setFromAxisAngle(v(0,0,1),bank));}
  if(pose.phase==='taxi-in'){const strength=smooth((t-(s.touch+3))/.7)*(1-smooth((t-(s.touch+7.5))/1.5));q.slerp(new THREE.Quaternion(),1-strength);}
  return {...pose,quaternion:q,tangent,carrier:s.carrier,group:s.group};
}
function fitPoints(position,target,points,aspect){
  const offset=position.clone().sub(target),direction=offset.clone().normalize(),right=v(0,1,0).cross(direction).normalize(),up=direction.clone().cross(right),tan=Math.tan(35/2*Math.PI/180);let distance=offset.length();
  for(const point of points){const rel=point.clone().sub(target),depth=rel.dot(direction);distance=Math.max(distance,Math.abs(rel.dot(right))/(tan*aspect*.88)+depth,Math.abs(rel.dot(up))/(tan*.86)+depth);}
  return target.clone().addScaledVector(direction,distance);
}
export function carrierCamera(time,{shot='auto',deck=()=>1.21,decks=deck,aspect=16/9,yaw=0,elevation=0,zoom=1}={}){
  const t=carrierTime(time),entry=CARRIER_SHOTS.find(s=>t>=s.start&&t<s.end)??CARRIER_SHOTS[0],selected=CARRIER_SHOTS.find(s=>s.id===shot)??entry,id=selected.id;
  const index=id==='group-two'?4:id==='group-three'?8:id==='landing'&&t>=228?1:0;
  const plane=id==='awacs'?sampleAwacs(t):sampleCarrierFlight(t,index,decks),p=plane.position,forward=v(0,0,1).applyQuaternion(plane.quaternion),side=v(forward.z,0,-forward.x).normalize();
  const local=(x,y,z)=>p.clone().addScaledVector(side,x).add(v(0,y,0)).addScaledVector(forward,z);let position,target,focus='carrier';
  if(id==='fleet'){target=v(-3.4,1,-3.3);position=target.clone().add(v(13+Math.sin(t/CARRIER_DURATION*Math.PI*2),6,17));position=fitPoints(position,target,fleetPoints.slice(0,16),aspect);}
  else if(id==='launch'){position=p.clone().add(v(-.95,.5,1.35));target=p.clone().add(v(0,.08,.15));focus='aircraft';}
  else if(['climb','return'].includes(id)){position=p.clone().add(v(-1.5,.65,-2.3));target=p.clone().add(v(0,.08,.15));focus='aircraft';}
  else if(id==='airgroups'){position=local(.3,1.25,4.8);target=p.clone().addScaledVector(forward,-1.2).add(v(0,.65,0));const points=[];for(let i=0;i<12;i++){const q=sampleCarrierFlight(t,i,decks).position;for(const x of [-.29,.29])for(const y of [-.06,.2])for(const z of [-.42,.42])points.push(q.clone().add(v(x,y,z)));}position=fitPoints(position,target,points,aspect);focus='aircraft';}
  else if(['flight','group-two','group-three'].includes(id)){position=local(-.65,.35,1.9);target=p.clone().add(v(0,.06,-.1));focus='aircraft';}
  else if(id==='belly'){position=local(.45,-.42,1.35);target=p.clone();focus='aircraft';}
  else if(id==='awacs'){position=local(-1.5,.6,2.7);target=p.clone().add(v(0,.15,0));focus='awacs';}
  else if(id==='overhead'){position=v(23,67,17);target=v(-3,.5,-7);position=fitPoints(position,target,fleetPoints,aspect);}
  else if(['destroyer-bow','destroyer-side','frigate-side','frigate-bridge'].includes(id)){
    const ship=ESCORT_LAYOUT[id.startsWith('destroyer')?1:3],u=clamp((t-selected.start)/(selected.end-selected.start),0,1),pan=smooth(u),origin=v(ship.x,0,ship.z);
    focus='escort';
    if(id==='frigate-bridge'){
      target=origin.clone().add(v(0,.9,.2));position=origin.clone().add(v(-2.7,1.9,2.5-pan*1.1));
    }else{
      target=origin.clone().add(v(0,.7,0));
      const offset=id==='destroyer-bow'?v(3.6-pan*.7,2.1,7.8):id==='destroyer-side'?v(-7.6,2.7,3-pan*3):v(5.9,2.2,-2+pan*3);
      position=target.clone().add(offset);
      const [width,height,length]=SHIP_DIMENSIONS[ship.type],points=[];
      for(const x of [-width/2,width/2])for(const y of [.1,height])for(const z of [-length/2,length/2])points.push(origin.clone().add(v(x,y,z)));
      position=fitPoints(position,target,points,aspect);
    }
  }
  else if(id==='landing'){position=p.clone().add(v(1.55,.75,-2.4));target=p.clone().add(v(0,.04,.15));focus='aircraft';}
  else if(id==='island'){position=v(-5.3,4.4,2.2+Math.sin(t*.035)*1.5);target=v(-.8,1.9,-1.1);}
  else if(id==='fujian-hero'){target=v(-8.5,1,-8.5);position=target.clone().add(v(9.5,4.6,12));position=fitPoints(position,target,fleetPoints.slice(8,16),aspect);}
  else{position=v(27,23,28);target=v(-3,.8,-7);position=fitPoints(position,target,fleetPoints,aspect);}
  const spherical=new THREE.Spherical().setFromVector3(position.clone().sub(target));spherical.theta+=yaw;spherical.phi=clamp(spherical.phi+elevation,.1,Math.PI-.12);spherical.radius*=zoom*Math.max(1,Math.sqrt(1.35/Math.max(.5,aspect)));position.copy(target).add(new THREE.Vector3().setFromSpherical(spherical));
  // 航母演出的观察相机始终留在海面上方，拖动不能穿到水下露出整个船底。
  position.y=Math.max(.8,position.y);
  return {position,target,focus,planeIndex:index,shot:id,label:selected.label,cutKey:`${id}:${index}`,time:t,phase:entry.id};
}
