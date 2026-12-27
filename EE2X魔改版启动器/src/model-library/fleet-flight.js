import * as THREE from 'three';

const ease = THREE.MathUtils.smoothstep;
const mix = THREE.MathUtils.lerp;
const formations = [
  [[0,0],[-.17,-.20],[.17,-.20],[-.32,-.39]],
  [[0,0],[-.20,-.22],[.20,-.22],[0,-.44]],
  [[-.27,.27],[-.09,.09],[.09,-.09],[.27,-.27]],
];
const names=['雁列展开','菱形合队','梯队伴航'];
export const flightFormationName=t=>names[Math.floor(((t%45)+45)%45/15)];

// 舰队随行坐标；各机组沿舰艏方向伴航，团体横移和拉升均围绕各自的队位。
export function escortStation(t,index){
  const group=Math.floor(index/4), slot=index%4, side=group-1;
  const phase=((t%45)+45)%45, stage=Math.floor(phase/15);
  const blend=ease(phase%15,4,14), a=formations[stage][slot], b=formations[(stage+1)%3][slot];
  const wave=phase*Math.PI*2/45, sweep=Math.sin(wave+group*.65);
  return new THREE.Vector3(
    side*(.95+.22*Math.sin(wave))+.23*sweep+mix(a[0],b[0],blend),
    .50+group*.11+slot*.022+.22*(.5+.5*Math.sin(wave*2-group*.8)),
    .73-Math.abs(side)*.42+.35*Math.sin(wave+group*.7)+mix(a[1],b[1],blend)
  );
}

export function sampleFleetJet(t,index,deckHeight,lane){
  const age=t-(.75+index*1.65), side=index%2?1:-1;
  const x=side*lane, start=.10-Math.floor(index/2)*.075, tip=.39;
  const roll=THREE.MathUtils.clamp(age/2.2,0,1);
  const z=mix(start,tip,roll*roll), deck=deckHeight(z);
  if(age<=2.2)return {position:new THREE.Vector3(x,deck,z),pitch:0,bank:0,yaw:0,gear:1,phase:age<0?'甲板待飞':'甲板滑跑'};
  const u=THREE.MathUtils.clamp((age-2.2)/6,0,1), station=escortStation(t,index);
  const blend=ease(u,0,1), exit=1-blend;
  const pos=new THREE.Vector3(
    mix(x,station.x,blend),mix(deck,station.y,blend)+.18*u*exit,
    mix(tip,station.z,blend)+1.35*u*exit
  );
  const wave=t*Math.PI*2/45+Math.floor(index/4)*.65;
  return {position:pos,pitch:mix(-.25*Math.sin(Math.PI*u),-.065*Math.cos(2*wave),blend),
    bank:mix(-.38*Math.sign(station.x)*Math.sin(Math.PI*u),.30*Math.sin(wave),blend),
    yaw:mix(.35*Math.sign(station.x)*Math.sin(Math.PI*u),.21*Math.cos(wave),blend),
    gear:1-ease(u,0,.36),phase:u<1?'离舰爬升':flightFormationName(t)};
}
