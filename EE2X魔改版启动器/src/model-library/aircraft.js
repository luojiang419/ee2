import * as THREE from 'three';
import {createAsset,box,cylinder,mesh,rod,ring,plate,loft,wheel,convex} from './geometry.js';
import {createSurface} from './surfaces.js';

const SPEC={
  j20:{length:9.9,width:.76,paint:0x8b9695,dark:0x596566,canopy:0x534935,nose:0x697474,engines:2,engineX:.46,wing:[[.6,1.05],[3.25,-1.65],[2.85,-2.55],[.73,-2.85]],tail:[[.5,-2.45],[1.8,-3.4],[1.72,-4.18],[.48,-3.88]],canard:true,finHeight:1.3},
  f22:{length:8.8,width:.92,paint:0x87918f,dark:0x596663,canopy:0x574627,nose:0x6c7775,engines:2,engineX:.49,wing:[[.73,1.45],[3.22,-.75],[2.86,-1.66],[.67,-1.94]],tail:[[.6,-2.17],[2.05,-3.2],[1.83,-3.92],[.55,-3.48]],flatNozzle:true,finHeight:1.25},
  f35:{length:8.35,width:.81,paint:0x727f86,dark:0x4a5962,canopy:0x645331,nose:0x5a6970,engines:1,engineX:0,wing:[[.62,.9],[2.95,-.55],[2.54,-1.55],[.64,-1.73]],tail:[[.42,-2.35],[1.85,-3.22],[1.5,-3.85],[.4,-3.36]],finHeight:1.03},
  su57:{length:9.45,width:1.06,paint:0x9ba9ac,dark:0x5b707e,canopy:0x35434a,nose:0x7f9197,engines:2,engineX:.63,wing:[[.7,1.6],[3.65,-1.25],[3.3,-2.24],[.87,-2.74]],tail:[[.65,-2.75],[2.17,-3.34],[1.95,-4.35],[.61,-3.94]],finHeight:1.03}
};

function aircraftPaint(asset,M,spec,id){
  const colors={j20:[47,62,75],f22:[52,65,76],f35:[43,56,69],su57:[70,91,110],gj11:[32,48,62]};
  const base=colors[id]||[75,91,103];
  const paint=createSurface(asset,{base,seed:id.length*71,type:'airframe',metalness:.76,camo:id==='su57'});
  const dark=createSurface(asset,{base:base.map(v=>Math.max(25,v-22)),seed:52,type:'airframe',metalness:.68});
  const edge=asset.material({color:0x7c909b,roughness:.8,metalness:.35});
  paint.color.setHex(0x8798a7);dark.color.setHex(0x91a0ab);
  const canopy=asset.material({color:spec.canopy,metalness:.08,roughness:.22,envMapIntensity:.4,clearcoat:.7,clearcoatRoughness:.25,transmission:.12,thickness:.05,transparent:true,opacity:.86,depthWrite:false},true);canopy.userData.microSurface=true;
  asset.setFinish=value=>{
    paint.color.setHex(value==='olive'?0x8c9d7c:value==='graphite'?0x71828f:0x8798a7);paint.needsUpdate=true;
  };
  return {paint,dark,edge,canopy};
}

function skinPanel(g,M,x,z,w,d,y=1.42){
  box(g,M.armorDark,[w,.014,d],[x,y,z],[0,0,0],.012);
  box(g,M.armorLight,[w-.022,.015,d-.022],[x,y+.009,z],[0,0,0],.008);
  for(let a of [-1,1])for(let b of [-1,1])cylinder(g,M.cutEdge,.01,.006,[x+a*(w/2-.035),y+.021,z+b*(d/2-.035)],[0,0,0],6);
}
function nozzle(g,M,x,z,flat=false){
  if(flat){
    box(g,M.castSteel,[.74,.4,.69],[x,1.22,z+.12],[0,0,0],.03);
    box(g,M.black,[.62,.255,.018],[x,1.22,z-.236],[0,0,0],.006);
    for(let side of [-1,1])for(let j=0;j<10;j++)box(g,M.cutEdge,[.059,.02,.36],[x-.29+j*.064,1.22+side*.18,z-.08],[side*.06,0,0],.002);
    for(let j=0;j<7;j++)box(g,M.darkSteel,[.018,.24,.1],[x-.25+j*.084,1.22,z-.19],[0,0,0],.002);
  }else{
    mesh(g,new THREE.CylinderGeometry(.3,.36,.8,64,1,true),M.hotSteel||M.castSteel,[x,1.21,z+.16],[Math.PI/2,0,0]);
    const liner=new THREE.CylinderGeometry(.245,.29,.57,56,1,true);liner.scale(-1,1,1);mesh(g,liner,M.darkSteel,[x,1.21,z+.07],[Math.PI/2,0,0]);
    cylinder(g,M.black,.22,.015,[x,1.21,z+.33],[Math.PI/2,0,0],48);
    for(let k=0;k<18;k++){const a=k/18*Math.PI*2;box(g,M.hotSteel||M.castSteel,[.035,.13,.018],[x+Math.sin(a)*.15,1.21+Math.cos(a)*.15,z+.30],[0,0,-a+.35],.002);}
    ring(g,M.darkSteel,.275,.018,[x,1.21,z-.25],[0,0,0]);
    for(let j=0;j<24;j++){
      const a=j/24*Math.PI*2;
      const o=box(g,j%3?M.darkSteel:M.cutEdge,[.075,.018,.48],[x+Math.sin(a)*.282,1.21+Math.cos(a)*.282,z-.035],[.08*Math.cos(a),0,-a],.003);
      cylinder(g,M.cutEdge,.012,.02,[x+Math.sin(a)*.35,1.21+Math.cos(a)*.35,z+.34],[Math.PI/2,0,0],6);
    }
  }
}
function gear(g,M,x,z,front=false){
  const y=front?.64:.62;
  rod(g,M.castSteel,[x,1.17,z-.1],[x,y,z],.042,16);
  cylinder(g,M.machined,.028,.35,[x,.65,z],[0,0,0],20);
  rod(g,M.darkSteel,[x,1.05,z-.31],[x,.56,z+.05],.025);
  rod(g,M.machined,[x,.81,z-.23],[x,.56,z+.05],.016);
  const r=front?.135:.185;
  wheel(g,M,x,.2+r,z,r,front?.095:.13);
  box(g,M.armorDark,[front?.2:.31,.025,front?.35:.6],[x+.17,.9,z-.04],[0,0,.27],.015);
  box(g,M.castSteel,[.14,.025,.11],[x,1.16,z],[0,0,0],.008);
}

export function createFighter(id,M){
  const s=SPEC[id],A=createAsset(M,{height:1.35,camera:[12.1,8.5,14.5],kind:'aircraft'}),{paint,dark,edge,canopy}=aircraftPaint(A,M,s,id);
  const L=s.length/2;
  const engineM={...M,hotSteel:A.material({color:0x9ba7b0,metalness:.9,roughness:.55,map:M.castSteel.map,normalMap:M.castSteel.normalMap,normalScale:new THREE.Vector2(.09,.09)})};
  A.root.position.y=.135;
  const fuselage=A.part('机身总成',[0,1.5,.1],0,.38);
  const sections=[[-L,.18,1.22,.13,.12],[-L+.4,s.engines===1?.55:.95,1.23,.23,.24],[-2.65,s.width*.98,1.21,.3,.25],[-1.25,s.width,1.24,.33,.3],[.4,s.width*.88,1.24,.31,.31],[1.7,s.width*.67,1.28,.29,.24],[L-1.6,s.width*.45,1.29,.21,.19],[L-1.02,.28,1.25,.16,.145]];
  loft(fuselage,paint,sections,48);
  // 机腹脊线、分型边缘和发动机舱上盖。
  for(let side of [-1,1]){
    rod(fuselage,dark,[side*.15,1.255,L-.55],[side*s.width*.93,1.26,-2.55],.012);
    for(let j=0;j<9;j++)box(fuselage,dark,[.14,.012,.04],[side*(s.width*.66),1.53,-2.47+j*.105],[0,0,0],.002);
    for(let j=0;j<10;j++)cylinder(fuselage,M.cutEdge,.009,.006,[side*.62,1.49,-2.2+j*.29],[0,0,0],6);
  }
  const radome=A.part('雷达罩',[0,.3,1.6],.18,.46);
  loft(radome,assetNose(A,s),[[L-.98,.275,1.25,.16,.145],[L-.35,.105,1.235,.07,.065],[L,.008,1.23,.008,.008]],40);
  const seams=A.part('机身检修面板',[0,.55,0],.23,.52);
  for(let side of [-1,1])for(let j=0;j<4;j++){
    const x=side*(s.width*.49),z=-1.8+j*.68;
    box(seams,dark,[.21,.014,.49],[x,1.555,z],[0,0,0],.02);
    box(seams,paint,[.188,.013,.468],[x,1.565,z],[0,0,0],.018);
    for(let k of [-1,1])cylinder(seams,M.cutEdge,.009,.004,[x+k*.065,1.574,z+.18],[0,0,0],6);
  }
  // 每个型号使用独立翼平面。主翼有厚度、翼根过渡、襟翼缝与紧固点。
  for(let side of [-1,1]){
    const wing=A.part(side<0?'左主翼':'右主翼',[side*2.15,.2,-.25],.25,.6);
    const pts=s.wing.map(([x,z])=>[side*x,z]);plate(wing,paint,pts,.105,1.15,.014);
    const [rootLead,tipLead,tipTrail,rootTrail]=pts;
    rod(wing,edge,[...to3(rootLead,1.265)],[...to3(tipLead,1.265)],.009);
    const seamA=[side*1.13,1.272,rootTrail[1]+.32],seamB=[side*(Math.abs(tipTrail[0])-.21),1.272,tipTrail[1]+.18];rod(wing,dark,seamA,seamB,.012);
    rod(wing,dark,[side*1.1,1.272,rootLead[1]-.16],[side*1.22,1.272,rootTrail[1]+.2],.01);
    for(let j=0;j<15;j++){const a=j/14;const p=new THREE.Vector3(...seamA).lerp(new THREE.Vector3(...seamB),a);cylinder(wing,M.cutEdge,.008,.004,p.toArray(),[0,0,0],6);}
    for(let j=0;j<6;j++){const zz=rootLead[1]-.25-j*.39;cylinder(wing,M.castSteel,.044,.19,[side*.66,1.19,zz],[0,0,Math.PI/2],16);cylinder(wing,M.machined,.024,.24,[side*.66,1.19,zz],[0,0,Math.PI/2],16);}
    for(let j=0;j<4;j++){
      const x=side*(1.13+j*.3),z=rootTrail[1]+.46+j*.09;
      box(wing,dark,[.22,.009,.11],[x,1.272,z],[0,side*.1,0],.008);
      for(let a of [-1,1])cylinder(wing,M.cutEdge,.007,.004,[x+a*.077,1.279,z],[0,0,0],6);
    }
    const horizontal=A.part(side<0?'左平尾':'右平尾',[side*1.6,.5,-.9],.4,.72);
    plate(horizontal,paint,s.tail.map(([x,z])=>[side*x,z]),.07,1.22,.012);
    const tailSeam=s.tail.map(([x,z])=>[side*x,1.3,z]);rod(horizontal,dark,tailSeam[0],tailSeam[2],.009);
    if(s.canard){
      const canard=A.part(side<0?'左鸭翼':'右鸭翼',[side*1.2,.45,.65],.31,.63);
      plate(canard,paint,[[side*.45,2.5],[side*1.75,1.84],[side*1.58,1.4],[side*.48,1.65]],.065,1.32,.012);
      rod(canard,dark,[side*.69,1.395,1.75],[side*1.59,1.395,1.61],.009);
    }
    const tail=A.part(side<0?'左垂尾':'右垂尾',[side*1.2,1.1,-.4],.47,.79);
    const x=s.engines===1?.62:id==='su57'?.98:.83,z=-L+.8,h=s.finHeight;
    const p=[[side*x,1.43,z+.5],[side*(x+.3),1.43+h,z-.05],[side*(x+.54),1.43+h*.85,z-.65],[side*(x+.3),1.43,z-.85]];
    convex(tail,paint,p.flatMap(q=>[q,[q[0]+side*.04,q[1],q[2]]]));
    rod(tail,dark,p[1],p[2],.012);rod(tail,dark,p[0],p[3],.01);
    A.mark(tail,id==='j20'?'78271':id==='f22'?'AF 22':id==='f35'?'AF 35':'057',[side*(x+.19),1.43+h*.44,z-.22],[0,side*Math.PI/2,0],[.38,.18]);
  }
  const intake=A.part('进气道与舱口',[0,-.35,.15],.25,.59);
  for(let side of [-1,1]){
    const x=side*(s.width*.81),z=id==='j20'?1.8:1.45;
    convex(intake,dark,[[x-side*.12,.95,z+.3],[x+side*.38,1.09,z+.18],[x+side*.33,1.46,z+.23],[x-side*.04,1.49,z+.38],[x-side*.05,1.03,z-.82],[x+side*.28,1.12,z-.82],[x+side*.25,1.4,z-.82]]);
    box(intake,M.black,[.33,.24,.025],[x+side*.1,1.245,z+.35],[0,side*-.16,0],.014);
    rod(intake,edge,[x-side*.05,1.49,z+.38],[x+side*.33,1.46,z+.23],.018);
    if(id==='f35')mesh(intake,new THREE.SphereGeometry(.3,24,16),paint,[side*.6,1.29,1.35]).scale.set(.52,.5,1.2);
  }
  const engines=A.part('发动机尾段',[0,.2,-2],.43,.78);
  for(let i=0;i<s.engines;i++){const x=s.engines===1?0:(i===0?-1:1)*s.engineX;nozzle(engines,engineM,x,-L+.16,s.flatNozzle);}
  const cockpit=A.part('座舱与盖板',[0,1.3,.1],.56,.89);
  const cz=id==='j20'?2.05:1.8;
  loft(cockpit,dark,[[cz-.95,.12,1.57,.04,.03],[cz-.57,.34,1.58,.07,.025],[cz+.38,.285,1.56,.06,.025],[cz+.76,.06,1.49,.02,.02]],32);
  loft(cockpit,canopy,[[cz-.87,.04,1.58,.04,.025],[cz-.53,.3,1.59,.34,.025],[cz+.14,.29,1.59,.36,.025],[cz+.57,.19,1.53,.2,.02],[cz+.74,.02,1.5,.02,.015]],40);
  box(cockpit,M.black,[.26,.085,.47],[0,1.66,cz-.14],[0,0,0],.025);
  box(cockpit,M.rubber,[.2,.21,.09],[0,1.77,cz-.34],[-.11,0,0],.025);
  box(cockpit,M.black,[.29,.075,.12],[0,1.7,cz+.31],[0,0,0],.02);
  for(let x of [-.09,0,.09])box(cockpit,M.glass,[.055,.025,.014],[x,1.75,cz+.26],[.3,0,0],.003);
  for(let side of [-1,1])rod(cockpit,edge,[side*.27,1.61,cz-.5],[side*.24,1.58,cz+.34],.012);
  const canopyArch=new THREE.CatmullRomCurve3([new THREE.Vector3(-.27,1.61,cz-.48),new THREE.Vector3(-.2,1.83,cz-.48),new THREE.Vector3(0,1.94,cz-.48),new THREE.Vector3(.2,1.83,cz-.48),new THREE.Vector3(.27,1.61,cz-.48)]);mesh(cockpit,new THREE.TubeGeometry(canopyArch,28,.012,8,false),edge);
  const gearPart=A.part('起落架',[0,-.6,0],.64,.96);
  gear(gearPart,M,0,2.68,true);for(let side of [-1,1])gear(gearPart,M,side*.87,-.95,false);
  const markings=A.part('识别标记',[0,.2,0],.79,1);
  A.mark(markings,id==='j20'?'J-20':id==='f22'?'USAF':id==='f35'?'USAF':'057',[1.85,1.277,-1.12],[-Math.PI/2,0,Math.PI],[.52,.2],'#b6c0bd');
  // 机腹维护口和刹车管线在散件阶段仍是有厚度的独立几何。
  for(let x of [-.32,.32]){box(gearPart,dark,[.37,.05,1.24],[x,.96,.35],[0,0,0],.018);for(let j=0;j<6;j++)cylinder(gearPart,M.cutEdge,.012,.006,[x,.929,-.15+j*.19],[0,0,0],6);}
  return A.finish();
}
function to3([x,z],y){return [x,y,z];}
function assetNose(A,s){return A.material({color:s.nose,metalness:.12,roughness:.84});}

export function createDrone(M){
  const A=createAsset(M,{height:1.05,camera:[11.2,9.5,13.8],kind:'aircraft'}),s={paint:0x7d8b8e,dark:0x4a5a60,canopy:0x22333d},P=aircraftPaint(A,M,s,'gj11');
  A.root.position.y=.135;
  const body=A.part('中央翼身',[0,1.2,0],0,.43);
  loft(body,P.paint,[[-2.1,.12,1.18,.08,.08],[-1.6,.68,1.19,.23,.18],[-.4,1.14,1.19,.36,.26],[.8,.98,1.2,.35,.24],[2.1,.45,1.18,.17,.13],[2.9,.012,1.18,.012,.012]],48);
  for(let side of [-1,1]){
    const wing=A.part(side<0?'左飞翼':'右飞翼',[side*2.6,.35,-.1],.18,.68);
    const shape=[[side*.56,2.27],[side*4.65,-.55],[side*4.5,-1.33],[side*3.17,-1.29],[side*2.51,-1.73],[side*1.59,-1.35],[side*.6,-2.08]];
    plate(wing,P.paint,shape,.08,1.105,.018);
    rod(wing,P.edge,[side*.72,1.2,2.15],[side*4.56,1.2,-.56],.009);
    for(let p of [[[side*1.44,1.206,-.93],[side*3.98,1.206,-.91]],[[side*1.31,1.206,.21],[side*3.71,1.206,-.58]]])rod(wing,P.dark,...p,.01);
    for(let j=0;j<22;j++)cylinder(wing,M.cutEdge,.008,.005,[side*(1.45+j*.115),1.21,-.96],[0,0,0],6);
    A.mark(wing,'GJ-11',[side*2.6,1.217,-.35],[-Math.PI/2,0,Math.PI],[.52,.19]);
  }
  const duct=A.part('进气与尾段',[0,.65,-.4],.35,.78);
  convex(duct,P.dark,[[-.37,1.47,1.35],[.37,1.47,1.35],[-.28,1.68,.85],[.28,1.68,.85],[-.25,1.43,.47],[.25,1.43,.47]]);
  box(duct,M.black,[.56,.13,.04],[0,1.55,1.37],[.13,0,0],.025);
  rod(duct,P.edge,[-.33,1.62,1.36],[.33,1.62,1.36],.014);
  box(duct,M.castSteel,[.9,.18,.51],[0,1.17,-1.93],[0,0,0],.035);
  box(duct,M.black,[.77,.095,.018],[0,1.17,-2.197],[0,0,0],.015);
  for(let j=0;j<13;j++)box(duct,M.darkSteel,[.043,.016,.21],[-.36+j*.06,1.27,-2.08],[0,0,0],.003);
  const gearPart=A.part('起落架与舱盖',[0,-.6,0],.59,.94);
  gear(gearPart,M,0,1.85,true);for(let side of [-1,1])gear(gearPart,M,side*.87,-.83,false);
  for(let side of [-1,1]){
    box(gearPart,P.dark,[.47,.045,.97],[side*.49,.95,-.05],[0,0,0],.025);
    for(let j=0;j<8;j++)cylinder(gearPart,M.cutEdge,.009,.005,[side*.67,.924,-.43+j*.11],[0,0,0],6);
  }
  const panels=A.part('检修面与蒙皮',[0,.45,0],.64,1);
  for(let j=0;j<5;j++){box(panels,P.dark,[.44,.012,.22],[0,1.554,-.94+j*.26],[0,0,0],.02);box(panels,P.paint,[.415,.012,.195],[0,1.563,-.94+j*.26],[0,0,0],.018);}
  return A.finish();
}



