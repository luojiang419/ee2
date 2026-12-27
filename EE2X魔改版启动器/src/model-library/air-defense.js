import * as THREE from 'three';
import {createAsset,box,cylinder,mesh,rod,ring,plate,loft,wheel,convex} from './geometry.js';
import {createSurface} from './surfaces.js';

function bolt(g,M,p,axis='y',r=.025){cylinder(g,M.cutEdge,r,.018,p,axis==='x'?[0,0,Math.PI/2]:axis==='z'?[Math.PI/2,0,0]:[0,0,0],6);}
function cable(g,M,points,r=.025){mesh(g,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(x=>new THREE.Vector3(...x))),24,r,8,false),M.rubber);}
function support(g,M,x,z){
  box(g,M.castSteel,[.22,.18,.32],[x,1.03,z]);
  cylinder(g,M.castSteel,.065,.51,[x,.72,z],[0,0,0],20);
  cylinder(g,M.machined,.037,.31,[x,.39,z],[0,0,0],20);
  cylinder(g,M.darkSteel,.19,.06,[x,.14,z],[0,0,0],24);
  bolt(g,M,[x,.17,z],'y',.042);
}

export function createHQ9(M){
  const A=createAsset(M,{height:2.25,camera:[12.5,9.6,15.8],kind:'launcher'});A.root.position.y=.22;
  const paint=createSurface(A,{base:[61,78,57],seed:99,type:'vehicle',metalness:.65}),light=createSurface(A,{base:[78,92,68],seed:19,type:'vehicle',metalness:.58}),dark=createSurface(A,{base:[38,53,43],seed:29,type:'vehicle',metalness:.68});
  M={...M,armor:paint,armorLight:light,armorDark:dark};
  A.setFinish=value=>{paint.color.setHex(value==='graphite'?0x9ca8af:value==='olive'?0xb5bd93:0xffffff);};
  const base=A.part('八轮承载底盘',[0,.75,0],0,.3);
  box(base,M.armorDark,[2.5,.26,7.9],[0,.96,-.06],[0,0,0],.045);
  for(let x of [-.8,.8]){box(base,M.castSteel,[.16,.25,7.4],[x,.72,-.1]);box(base,M.cutEdge,[.22,.02,7.4],[x,.855,-.1],[0,0,0],.002);}
  for(let j=0;j<12;j++){const z=-3.55+j*.62;box(base,M.castSteel,[2.1,.09,.09],[0,.8,z]);for(let x of [-1,1])bolt(base,M,[x,.87,z]);}
  box(base,M.armor,[2.45,.13,4.95],[0,1.19,-1.33]);
  for(let j=0;j<14;j++)box(base,M.darkSteel,[2.2,.035,.045],[0,1.278,-3.66+j*.355],[0,0,0],.003);
  for(let s of [-1,1]){
    for(let z of [-3.12,-1.98,1.66,2.8]){
      rod(base,M.castSteel,[s*.75,.75,z],[s*1.22,.55,z],.078,16);
      box(base,M.armor,[.35,.35,.64],[s*1.02,.94,z],[0,0,0],.03);
    }
    box(base,M.armor,[.16,.28,2.36],[s*1.23,1.16,-2.55]);
    box(base,M.armorDark,[.06,.18,6.5],[s*1.28,.78,-.2]);
    for(let z of [-2.5,.1])support(base,M,s*1.7,z);
    box(base,M.darkSteel,[.72,.13,.27],[s*1.39,1.0,.1]);
    box(base,M.armor,[.68,.12,.25],[s*1.39,1.01,-2.5]);
  }
  const wheels=A.part('轮组与传动',[1.6,-.05,0],.07,.4);
  for(let s of [-1,1])for(let z of [-3.12,-1.98,1.66,2.8]){
    wheel(wheels,M,s*1.19,.55,z,.44,.26);
    cylinder(wheels,M.machined,.06,1.97,[0,.55,z],[0,0,Math.PI/2],20);
    box(wheels,M.castSteel,[.8,.12,.38],[s*.83,.43,z-.05],[0,0,0],.025);
  }
  const cab=A.part('驾驶舱',[0,1.75,.55],.22,.56);
  convex(cab,M.armor,[[-1.19,1.1,1.2],[1.19,1.1,1.2],[-1.19,1.1,3.79],[1.19,1.1,3.79],[-1.12,2.51,1.45],[1.12,2.51,1.45],[-1.08,2.5,3.22],[1.08,2.5,3.22],[-1.16,1.8,3.75],[1.16,1.8,3.75]]);
  box(cab,M.armorDark,[2.24,.12,2.0],[0,2.55,2.33],[0,0,0],.035);
  for(let s of [-1,1]){
    box(cab,M.black,[.91,.66,.045],[s*.53,2.11,3.5],[.52,0,0],.04);
    box(cab,M.glass,[.82,.57,.049],[s*.53,2.12,3.52],[.52,0,0],.03);
    box(cab,M.black,[.026,.61,1.12],[s*1.164,2.09,2.25],[0,0,0],.025);
    box(cab,M.glass,[.028,.53,1.02],[s*1.18,2.11,2.26],[0,0,0],.02);
    box(cab,M.armorDark,[.02,.68,1.3],[s*1.2,1.54,2.25],[0,0,0],.02);
    rod(cab,M.cutEdge,[s*1.22,1.78,2.77],[s*1.22,1.78,2.98],.016);
    box(cab,M.darkSteel,[.27,.09,1.3],[s*1.28,1.13,2.45]);
    rod(cab,M.darkSteel,[s*1.13,2.2,3.08],[s*1.41,2.15,3.12],.025);
    box(cab,M.armorDark,[.14,.28,.08],[s*1.45,2.19,3.12],[0,0,0],.022);
    box(cab,M.lamp,[.32,.18,.04],[s*.95,1.35,3.88],[0,0,0],.025);
  }
  box(cab,M.black,[1.4,.47,.06],[0,1.59,3.81]);
  for(let j=0;j<12;j++)box(cab,M.darkSteel,[.07,.4,.065],[-.62+j*.113,1.59,3.85],[0,0,0],.003);
  box(cab,M.armorDark,[2.6,.2,.26],[0,1.12,3.86]);
  for(let x of [-.94,.94])ring(cab,M.cutEdge,.075,.018,[x,1.17,4.01],[0,0,0]);
  A.mark(cab,'HQ-9B',[0,1.12,4.005],[0,0,0],[.7,.16]);
  const equipment=A.part('设备舱与支架',[0,.7,-.3],.3,.61);
  box(equipment,M.armor,[2.12,1.17,1.28],[0,1.84,.58],[0,0,0],.055);
  for(let s of [-1,1]){
    box(equipment,M.armorDark,[.025,.83,1.02],[s*1.075,1.83,.58]);
    for(let j=0;j<11;j++)box(equipment,M.darkSteel,[.04,.028,.84],[s*1.1,1.48+j*.064,.58],[0,0,0],.002);
    for(let z of [-.2,-2.25])box(equipment,M.castSteel,[.26,1.15,.35],[s*.85,1.8,z],[0,0,0],.025);
    rod(equipment,M.castSteel,[s*.83,1.25,-2.88],[s*.83,2.42,-.3],.095,20);
    rod(equipment,M.machined,[s*.83,1.58,-2.5],[s*.83,2.05,-1.23],.043,20);
    cable(equipment,M,[[s*.9,1.3,-3.55],[s*1.0,1.65,-2.3],[s*.98,1.88,-.7]],.035);
  }
  const cradle=A.part('筒架承载机构',[0,1.55,-.4],.42,.73);
  for(let x of [-.56,.56])box(cradle,M.castSteel,[.17,.23,3.2],[x,1.49,-1.87]);
  for(let z of [-3.35,-1.85,-.35])box(cradle,M.cutEdge,[1.8,.12,.13],[0,1.56,z]);
  // 四个闭合运输/发射筒作为外观组件，不模拟发射和内部构造。
  for(let i=0;i<4;i++){
    const side=i%2?1:-1,z=Math.floor(i/2)?-2.48:-1.42;
    const tube=A.part(`第${i+1}号筒体`,[side*.7,2.4,-.2],.5+i*.045,.88+i*.025);
    cylinder(tube,M.armor,.435,3.55,[side*.5,3.24,z],[0,0,0],64);
    cylinder(tube,M.armorDark,.447,.17,[side*.5,1.52,z],[0,0,0],64);
    cylinder(tube,M.armorDark,.45,.16,[side*.5,4.99,z],[0,0,0],64);
    cylinder(tube,M.armorLight,.399,.028,[side*.5,5.085,z],[0,0,0],56);
    for(let y of [1.73,2.74,3.77,4.77]){
      ring(tube,M.castSteel,.441,.025,[side*.5,y,z]);
      for(let k=0;k<8;k++){const a=k/8*Math.PI*2;bolt(tube,M,[side*.5+Math.cos(a)*.442,y,z+Math.sin(a)*.442],'y',.018);}
    }
    rod(tube,M.armorLight,[side*.5+.36,1.84,z+.25],[side*.5+.36,4.74,z+.25],.014);
    box(tube,M.white,[.22,.04,.015],[side*.5,4.46,z+.438],[0,0,0],.003);
    A.mark(tube,String(i+1).padStart(2,'0'),[side*.5,3.96,z+.442],[0,0,0],[.21,.22],'#bac2af');
  }
  return A.finish();
}

export function createPatriot(M){
  const A=createAsset(M,{height:1.9,camera:[12.4,9.0,15.2],kind:'launcher'});A.root.position.y=.22;
  const olive=createSurface(A,{base:[74,83,59],seed:901,type:'vehicle',metalness:.63});
  A.setFinish=value=>olive.color.setHex(value==='graphite'?0x9da8ae:value==='olive'?0xb1b98e:0xffffff);
  const frame=A.part('拖车承载平台',[0,.8,0],0,.34);
  for(let x of [-.81,.81]){box(frame,M.castSteel,[.17,.3,6.05],[x,.78,-.15]);box(frame,olive,[.24,.07,6.05],[x,.97,-.15]);}
  box(frame,olive,[2.6,.12,5.37],[0,1.06,-.36],[0,0,0],.03);
  for(let j=0;j<12;j++)box(frame,M.darkSteel,[2.28,.045,.045],[0,1.148,-2.8+j*.44],[0,0,0],.003);
  for(let side of [-1,1]){
    for(let z of [-1.9,-.72]){
      box(frame,olive,[.65,.16,.96],[side*1.03,.93,z],[0,0,0],.04);
      rod(frame,M.castSteel,[side*.77,.74,z],[side*1.17,.55,z],.065);
    }
    for(let z of [-2.81,2.01]){
      box(frame,olive,[.8,.16,.2],[side*1.32,1.03,z]);support(frame,M,side*1.67,z);
    }
    box(frame,olive,[.08,.23,4.7],[side*1.33,.98,-.25]);
  }
  const wheels=A.part('行走与牵引机构',[1.45,0,0],.09,.43);
  for(let side of [-1,1])for(let z of [-1.9,-.72])wheel(wheels,M,side*1.2,.55,z,.44,.28);
  for(let z of [-1.9,-.72])cylinder(wheels,M.castSteel,.065,2.4,[0,.55,z],[0,0,Math.PI/2],20);
  for(let s of [-1,1])rod(wheels,olive,[s*.78,.8,2.14],[0,.72,4.12],.095,12);
  ring(wheels,M.machined,.13,.035,[0,.73,4.25]);
  cylinder(wheels,M.castSteel,.055,.5,[.23,.52,3.45],[0,0,0],16);cylinder(wheels,M.darkSteel,.14,.07,[.23,.15,3.45],[0,0,0],20);
  const equipment=A.part('设备柜',[0,1.15,.6],.24,.62);
  box(equipment,olive,[2.26,.94,1.1],[0,1.62,1.56],[0,0,0],.035);
  for(let side of [-1,1]){
    box(equipment,M.armorDark,[.025,.7,.86],[side*1.145,1.64,1.57]);
    for(let j=0;j<9;j++)box(equipment,M.darkSteel,[.035,.033,.67],[side*1.16,1.37+j*.066,1.57],[0,0,0],.002);
    for(let z of [-.95,.35])rod(equipment,M.castSteel,[side*.79,1.15,z],[side*.79,2.5,z-.7],.075);
    cable(equipment,M,[[side*1.0,1.18,1.04],[side*1.0,1.45,.45],[side*.86,1.62,-.7]],.03);
  }
  const pedestal=A.part('支座与转接架',[0,1.05,-.3],.32,.7);
  cylinder(pedestal,M.castSteel,.55,.28,[0,1.26,-.58],[0,0,0],64);
  ring(pedestal,M.cutEdge,.52,.022,[0,1.41,-.58]);
  for(let i=0;i<16;i++){const a=i/16*Math.PI*2;bolt(pedestal,M,[Math.sin(a)*.48,1.44,-.58+Math.cos(a)*.48]);}
  for(let side of [-1,1]){
    convex(pedestal,olive,[[side*.8,1.39,.18],[side*.8,1.39,-1.52],[side*.8,2.16,-1.12],[side*.96,1.39,.18],[side*.96,1.39,-1.52],[side*.96,2.16,-1.12]]);
    cylinder(pedestal,M.machined,.13,.25,[side*.89,2.02,-.98],[0,0,Math.PI/2],24);
  }
  const launcherPivot=new THREE.Group();launcherPivot.position.set(0,1.68,-1.2);launcherPivot.rotation.x=.63;A.rig.add(launcherPivot);
  const rail=A.part('倾斜承载导轨',[0,1.0,-.5],.42,.77,launcherPivot);
  for(let side of [-1,1]){
    box(rail,M.castSteel,[.16,3.76,.18],[side*.97,1.86,0]);
    box(rail,M.cutEdge,[.045,3.68,.28],[side*.99,1.86,-.1]);
  }
  for(let y of [.1,1.83,3.55])box(rail,M.castSteel,[2.0,.13,.25],[0,y,-.2]);
  for(let i=0;i<4;i++){
    const x=i%2?.49:-.49,z=Math.floor(i/2)?.47:-.47;
    const canister=A.part(`第${i+1}号发射箱`,[x*.7,1.7,0],.5+i*.04,.88+i*.025,launcherPivot);
    box(canister,olive,[.92,3.65,.88],[x,1.89,z],[0,0,0],.035);
    for(let y of [.15,1.3,2.47,3.61]){
      box(canister,M.armorDark,[.974,.085,.934],[x,y,z],[0,0,0],.012);
      for(let side of [-1,1]){bolt(canister,M,[x+side*.41,y+.053,z+.35]);bolt(canister,M,[x+side*.41,y+.053,z-.35]);}
    }
    box(canister,M.armorDark,[.97,.13,.93],[x,3.73,z],[0,0,0],.018);
    box(canister,olive,[.81,.022,.77],[x,3.813,z],[0,0,0],.012);
    for(let side of [-1,1])box(canister,M.castSteel,[.044,3.41,.055],[x+side*.41,1.88,z+.443],[0,0,0],.003);
    A.mark(canister,'PATRIOT',[x,2.56,z+.456],[0,0,0],[.69,.17],'#b6bea8');
  }
  return A.finish();
}

