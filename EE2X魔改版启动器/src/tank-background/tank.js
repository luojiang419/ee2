import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createMechanicalDetailer } from './mechanics.js';

const Y = new THREE.Vector3(0,1,0);
function mesh(group,geometry,material,pos=[0,0,0],rot=[0,0,0]) {
  const m=new THREE.Mesh(geometry,material);m.position.set(...pos);m.rotation.set(...rot);m.castShadow=true;m.receiveShadow=true;group.add(m);return m;
}
export function box(g,m,s,p,r=[0,0,0],bevel=.012){return mesh(g,bevel?new RoundedBoxGeometry(...s,1,Math.min(bevel,...s.map(x=>x/3))):new THREE.BoxGeometry(...s),m,p,r);}
export function cylinder(g,m,radius,length,p,rot=[0,0,0],segments=32,radius2=radius){return mesh(g,new THREE.CylinderGeometry(radius,radius2,length,segments,1),m,p,rot);}
function rod(g,m,a,b,r=.025,segments=12){const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b);const o=cylinder(g,m,r,av.distanceTo(bv),av.clone().add(bv).multiplyScalar(.5).toArray(),[0,0,0],segments);o.quaternion.setFromUnitVectors(Y,bv.sub(av).normalize());return o;}
function convex(g,m,points){const geo=new ConvexGeometry(points.map(p=>new THREE.Vector3(...p)));const pos=geo.attributes.position,norm=geo.attributes.normal,uv=[];for(let i=0;i<pos.count;i++){const nx=Math.abs(norm.getX(i)),ny=Math.abs(norm.getY(i)),nz=Math.abs(norm.getZ(i));uv.push((nx>ny&&nx>nz?pos.getZ(i):pos.getX(i))*.45,(ny>nz?pos.getZ(i):pos.getY(i))*.45);}geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));return mesh(g,geo,m);}
function ring(g,m,r,t,p,rot=[Math.PI/2,0,0]){return mesh(g,new THREE.TorusGeometry(r,t,8,64),m,p,rot);}
function bolt(g,m,p,axis='y',r=.026){return cylinder(g,m,r,.018,p,axis==='x'?[0,0,Math.PI/2]:axis==='z'?[Math.PI/2,0,0]:[0,0,0],6);}

// 将静态小零件按材质合批；炮塔与火炮保持独立父子变换，装配仍可逐组操作。
export function batch(group){
  const batches=new Map();
  for(const o of [...group.children]){if(!o.isMesh)continue;o.updateMatrix();const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(o.matrix);for(const key of Object.keys(g.attributes))if(!['position','normal','uv'].includes(key))g.deleteAttribute(key);if(!g.attributes.uv)g.setAttribute('uv',new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count*2),2));if(!batches.has(o.material))batches.set(o.material,[]);batches.get(o.material).push(g);group.remove(o);o.geometry.dispose();}
  for(const [material,geos]of batches){const combined=mergeGeometries(geos,false);if(!combined)throw new Error('零件几何合批失败');const o=new THREE.Mesh(combined,material);o.castShadow=!material.userData.microSurface;o.receiveShadow=true;group.add(o);geos.forEach(g=>g.dispose());}
}

export function createTank(M){
  const root=new THREE.Group();root.name='ZTZ-99A';root.position.y=.37;
  const details=createMechanicalDetailer(M,{mesh,box,cylinder,rod,ring,bolt,convex});
  const parts=[];
  function part(name,parent,at,offset,start,end){const g=new THREE.Group();g.name=name;g.position.set(...at);parent.add(g);parts.push({g,at:new THREE.Vector3(...at),offset:new THREE.Vector3(...offset),start,end});return g;}
  const hull=part('承载底盘',root,[0,0,0],[0,.75,0],0,.22);
  // 开放的厚壁舱体：侧板有截面，内部结构能在拆解时被真正看到。
  box(hull,M.armorDark,[2.48,.16,6.2],[0,.52,-.12],[0,0,0],.018);
  for(let side of [-1,1])convex(hull,M.armorDark,[[side*1.23,.46,-3.2],[side*1.32,.54,3.02],[side*1.5,1.3,-3.38],[side*1.42,1.28,3.35],[side*1.1,.61,-3.08],[side*1.16,.61,2.98],[side*1.31,1.3,-3.2],[side*1.28,1.28,3.13]]);
  convex(hull,M.armorDark,[[-1.32,.54,3.02],[1.32,.54,3.02],[-1.42,1.28,3.35],[1.42,1.28,3.35],[-1.16,.63,2.91],[1.16,.63,2.91],[-1.28,1.28,3.14],[1.28,1.28,3.14]]);
  box(hull,M.armorDark,[2.75,.7,.18],[0,.93,-3.29],[0,0,0],.012);
  for(let s of [-1,1]){
    for(let i=0;i<6;i++){const z=-2.35+i*.91;rod(hull,M.darkSteel,[s*1.1,.8,z+.22],[s*1.58,.68,z],.085);}
    // 侧面检修板、牵引环与后部格栅。
    box(hull,M.armorDark,[.06,.45,1.4],[s*1.52,.95,-2.5]);
    for(let j=0;j<4;j++)ring(hull,M.edges,.095,.022,[s*.93,.72,s===1?3.22:-3.4],[0,0,0]);
    box(hull,M.armor,[.29,.27,.08],[s*.96,.86,3.25]);
    cylinder(hull,M.darkSteel,.16,.1,[s*1.02,.93,-3.43],[Math.PI/2,0,0]);
  }
  box(hull,M.black,[2.4,.35,.08],[0,.95,-3.4]);
  for(let i=0;i<25;i++)box(hull,M.steel,[.035,.31,.11],[-1.15+i*.095,.95,-3.45],[0,0,0],0);
  details.hull(hull);
  batch(hull);

  for(const side of [-1,1]){
    const wheels=part(side<0?'左侧负重轮':'右侧负重轮',root,[0,0,0],[side*1.8,.3,0],.09,.4);
    for(let i=0;i<6;i++){
      const z=-2.29+i*.9,x=side*1.52;
      cylinder(wheels,M.rubber,.485,.34,[x,.69,z],[0,0,Math.PI/2],48);
      cylinder(wheels,M.armor,.385,.355,[x+side*.035,.69,z],[0,0,Math.PI/2],40);
      cylinder(wheels,M.armorDark,.29,.37,[x+side*.045,.69,z],[0,0,Math.PI/2],32);
      cylinder(wheels,M.armor,.245,.39,[x+side*.05,.69,z],[0,0,Math.PI/2],32);
      cylinder(wheels,M.darkSteel,.115,.43,[x+side*.08,.69,z],[0,0,Math.PI/2],24);
      cylinder(wheels,M.edges,.068,.45,[x+side*.09,.69,z],[0,0,Math.PI/2],16);
      for(let k=0;k<8;k++){let a=k*Math.PI/4;bolt(wheels,M.edges,[x+side*.25,.69+Math.sin(a)*.19,z+Math.cos(a)*.19],'x',.022);}
    }
    for(let end of [-1,1]){
      const z=end*2.94;
      cylinder(wheels,M.darkSteel,.37,.4,[side*1.52,.86,z],[0,0,Math.PI/2],36);
      cylinder(wheels,M.armor,.295,.44,[side*1.54,.86,z],[0,0,Math.PI/2],32);
      ring(wheels,M.edges,.27,.022,[side*1.77,.86,z],[0,Math.PI/2,0]);
      cylinder(wheels,M.steel,.105,.47,[side*1.55,.86,z],[0,0,Math.PI/2],20);
      for(let i=0;i<14;i++){const a=i/14*Math.PI*2;box(wheels,M.edges,[.37,.08,.1],[side*1.52,.86+Math.sin(a)*.37,z+Math.cos(a)*.37],[a,0,0],.004);}
    }
    for(let i=0;i<4;i++)cylinder(wheels,M.rubber,.13,.26,[side*1.52,1.13,-1.8+i*1.18],[0,0,Math.PI/2],20);
    details.wheel(wheels,side);
    batch(wheels);
    const track=part(side<0?'左履带':'右履带',root,[0,0,0],[side*2.25,0,0],.18,.44);
    // 履带沿胶囊形闭环逐节布置，导齿、双排履齿与销轴均为真实几何。
    const len=5.86,rad=.52,cy=.72,total=2*len+2*Math.PI*rad,count=96;
    function trackPoint(d){
      if(d<len)return {z:-len/2+d,y:cy+rad,angle:0};d-=len;
      if(d<Math.PI*rad){const a=d/rad;return {z:len/2+rad*Math.sin(a),y:cy+rad*Math.cos(a),angle:-a};}d-=Math.PI*rad;
      if(d<len)return {z:len/2-d,y:cy-rad,angle:-Math.PI};d-=len;const a=d/rad;return {z:-len/2-rad*Math.sin(a),y:cy-rad*Math.cos(a),angle:-Math.PI-a};
    }
    for(let i=0;i<count;i++){
      const p=trackPoint(i/count*total),seg=new THREE.Group();seg.position.set(side*1.56,p.y,p.z);seg.rotation.x=p.angle;
      box(seg,M.darkSteel,[.62,.09,.151],[0,0,0],[0,0,0],.006);
      box(seg,M.rubber,[.43,.025,.11],[0,.055,0],[0,0,0],.005);
      for(let s of [-1,1]){box(seg,M.steel,[.064,.035,.145],[s*.258,.061,0],[0,0,0],.003);cylinder(seg,M.edges,.027,.08,[s*.28,-.004,.071],[0,0,Math.PI/2],8);}
      box(seg,M.darkSteel,[.08,.13,.06],[0,-.09,0],[0,0,0],.006);
      // 先把每节姿态烘焙到顶层，再统一合批。
      seg.updateMatrix();for(const o of [...seg.children]){o.updateMatrix();o.matrix.premultiply(seg.matrix);o.matrix.decompose(o.position,o.quaternion,o.scale);track.add(o);}
    }
    batch(track);
  }

  const deck=part('上车体与发动机舱',root,[0,0,0],[0,1.75,-.9],.3,.55);
  convex(deck,M.armor,[[-1.47,1.3,1.1],[1.47,1.3,1.1],[-1.47,1.3,3.35],[1.47,1.3,3.35],[-1.43,1.66,1.1],[1.43,1.66,1.1],[-1.43,1.66,2.12],[1.43,1.66,2.12],[-1.4,1.37,3.42],[1.4,1.37,3.42]]);
  convex(deck,M.armor,[[-1.47,1.3,-3.4],[1.47,1.3,-3.4],[-1.47,1.3,-.98],[1.47,1.3,-.98],[-1.46,1.65,-3.2],[1.46,1.65,-3.2],[-1.46,1.65,-.98],[1.46,1.65,-.98]]);
  const deckShape=new THREE.Shape();deckShape.moveTo(-1.46,-1.1);deckShape.lineTo(1.46,-1.1);deckShape.lineTo(1.46,.98);deckShape.lineTo(-1.46,.98);deckShape.closePath();
  const hole=new THREE.Path();hole.absarc(0,0,.775,0,Math.PI*2,true);deckShape.holes.push(hole);
  const deckPlate=new THREE.ExtrudeGeometry(deckShape,{depth:.15,bevelEnabled:true,bevelSegments:1,steps:1,bevelSize:.008,bevelThickness:.008,curveSegments:80});deckPlate.rotateX(-Math.PI/2);mesh(deck,deckPlate,M.armor,[0,1.5,0]);
  // 前上装甲分块，留出驾驶员舱和可读缝隙。
  for(let row=0;row<3;row++)for(let col=0;col<7;col++){
    const x=(col-3)*.405,z=2.18+row*.36,y=1.69-row*.098;
    box(deck,(row+col)%4===0?M.armorLight:M.armor,[.392,.11,.35],[x,y,z],[.27,0,0],.008);
    if(row===0){bolt(deck,M.edges,[x-.12,y+.065,z],'y',.014);bolt(deck,M.edges,[x+.12,y+.065,z],'y',.014);}
  }
  box(deck,M.armorDark,[.66,.07,.64],[-.51,1.71,1.55],[0,0,0],.06);
  box(deck,M.armor,[.56,.065,.5],[-.51,1.76,1.55],[0,0,0],.04);
  for(let i=0;i<3;i++){box(deck,M.black,[.14,.07,.13],[-.7+i*.19,1.8,1.89]);box(deck,M.glass,[.11,.045,.015],[-.7+i*.19,1.81,1.962]);}
  for(let side of [-1,1]){
    box(deck,M.armorDark,[.77,.03,1.2],[side*.77,1.68,-2.35]);
    for(let j=0;j<14;j++)box(deck,M.darkSteel,[.68,.035,.035],[side*.77,1.71,-2.87+j*.08],[0,0,0],.003);
    for(let i=0;i<4;i++)bolt(deck,M.edges,[side*.77+(i%2-.5)*.65,1.74,-2.35+(Math.floor(i/2)-.5)*1.08]);
    // 尾部外置燃油桶，固定带与盖帽。
    cylinder(deck,M.armorDark,.29,.95,[side*.78,1.43,-3.59],[0,0,Math.PI/2],48);
    for(let xoff of [-.33,.33])ring(deck,M.darkSteel,.299,.025,[side*.78+xoff,1.43,-3.59],[0,Math.PI/2,0]);
    cylinder(deck,M.steel,.06,.035,[side*.78,1.73,-3.59],[0,0,0],12);
    box(deck,M.armor,[.38,.17,.16],[side*1.25,1.6,3.35],[.25,0,0]);
    cylinder(deck,M.black,.108,.1,[side*1.25,1.6,3.46],[Math.PI/2,0,0],24);
    cylinder(deck,M.lamp,.077,.105,[side*1.25,1.6,3.465],[Math.PI/2,0,0],24);
    rod(deck,M.edges,[side*1.42,1.55,3.45],[side*1.42,1.81,3.45],.018);
    rod(deck,M.edges,[side*1.06,1.55,3.45],[side*1.06,1.81,3.45],.018);
    rod(deck,M.edges,[side*1.42,1.81,3.45],[side*1.06,1.81,3.45],.018);
    box(deck,M.rearLamp,[.16,.08,.04],[side*1.28,1.5,-3.45]);
  }
  for(let i=0;i<3;i++){box(deck,M.armor,[.36,.04,.64],[0,1.69,-1.75-i*.53]);for(let s of [-1,1])bolt(deck,M.edges,[s*.12,1.72,-1.75-i*.53]);}
  details.deck(deck);
  batch(deck);
  for(let side of [-1,1]){
    const skirts=part(side<0?'左侧裙甲':'右侧裙甲',root,[0,0,0],[side*1.4,.65,0],.38,.61);
    box(skirts,M.armorDark,[.78,.095,6.45],[side*1.57,1.53,-.05]);
    for(let i=0;i<7;i++){
      const z=-2.65+i*.89;
      box(skirts,i>4?M.armorLight:M.armor,[.115,.6,.85],[side*1.92,1.19,z],[0,0,side*.05],.012);
      box(skirts,M.armorDark,[.125,.055,.82],[side*1.93,1.45,z]);
      for(let k of [-1,1])bolt(skirts,M.edges,[side*1.991,1.38,z+k*.3],'x',.025);
      if(i<5){box(skirts,M.armorLight,[.13,.13,.78],[side*1.98,1.12,z]);box(skirts,M.armorDark,[.015,.025,.6],[side*2.05,1.12,z],[0,0,0],0);}
    }
    for(let end of [-1,1])box(skirts,M.rubber,[.71,.4,.045],[side*1.57,.97,end*3.36],[end*.14,0,0],.01);
    details.skirt(skirts,side);
    batch(skirts);
  }

  const turret=part('炮塔总成',root,[0,1.76,-.05],[0,3.6,-.35],.5,.78);
  // 99A前宽后窄、低矮的焊接炮塔，前脸两组尖楔式模块。
  convex(turret,M.armor,[[-1.15,.12,-1.78],[1.15,.12,-1.78],[-1.42,.1,.92],[1.42,.1,.92],[-.51,.12,1.57],[.51,.12,1.57],[-1.03,.84,-1.57],[1.03,.84,-1.57],[-1.19,.91,.45],[1.19,.91,.45],[-.46,.74,1.24],[.46,.74,1.24]]);
  for(let side of [-1,1]){
    convex(turret,M.armorLight,[[side*.42,.16,1.65],[side*1.48,.2,.98],[side*1.55,.48,.75],[side*1.15,1.02,.55],[side*.44,.87,1.25],[side*.43,.44,1.97],[side*1.5,.43,1.27]]);
    // 前装甲模块的拼缝与压边。
    for(let k=0;k<4;k++){
      const x=side*(.59+k*.235),z=1.66-k*.16;
      box(turret,M.armor,[.22,.055,.47],[x,.72,z-.18],[-.52,side*-.58,0],.008);
      box(turret,M.armorDark,[.015,.018,.46],[x+side*.113,.756,z-.18],[-.52,side*-.58,0],.001);
      bolt(turret,M.edges,[x,.78,z-.26],'y',.018);
    }
    for(let row=0;row<2;row++)for(let col=0;col<4;col++){
      const z=.45-col*.46;
      box(turret,(row+col)%3===0?M.armorDark:M.armor,[.19,.26,.435],[side*(1.35-row*.075),.35+row*.3,z],[0,0,side*-.16]);
      bolt(turret,M.edges,[side*(1.46-row*.075),.35+row*.3,z],'x',.018);
    }
    // 烟幕发射筒，四联斜置。
    box(turret,M.armorDark,[.15,.2,.72],[side*1.48,.53,-1.35]);
    for(let j=0;j<4;j++){
      cylinder(turret,M.armorDark,.075,.32,[side*1.57,.69,-1.62+j*.19],[0,0,side*-.9],20);
      cylinder(turret,M.black,.057,.035,[side*1.7,.79,-1.62+j*.19],[0,0,side*-.9],20);
    }
    // 后部储物架与栅格，不做整块黑盒。
    box(turret,M.armorDark,[.075,.5,.9],[side*1.23,.45,-1.85]);
    for(let j=0;j<5;j++)rod(turret,M.darkSteel,[side*1.27,.19,-2.23+j*.2],[side*1.27,.78,-2.23+j*.2],.019);
    rod(turret,M.edges,[side*1.27,.78,-2.23],[side*1.27,.78,-1.43],.025);
    for(let j=0;j<7;j++)bolt(turret,M.edges,[side*1.09,.91,-1.37+j*.28],'y',.018);
  }
  box(turret,M.armorDark,[2.45,.48,.15],[0,.44,-1.91]);
  for(let j=0;j<14;j++)box(turret,M.darkSteel,[.025,.46,.04],[-1.15+j*.177,.46,-2.01],[0,0,0],0);
  rod(turret,M.edges,[-1.25,.74,-2.04],[1.25,.74,-2.04],.025);
  for(let j=0;j<4;j++)rod(turret,M.darkSteel,[-1.23,.18+j*.17,-2.04],[1.23,.18+j*.17,-2.04],.014);
  for(let side of [-1,1]){
    const x=side*.63,z=side>0?-.66:-.46;
    cylinder(turret,M.darkSteel,.36,.08,[x,.95,z],[0,0,0],48);
    cylinder(turret,M.armor,.31,.075,[x,1.01,z],[0,0,0],48);
    ring(turret,M.edges,.3,.012,[x,1.05,z]);
    rod(turret,M.darkSteel,[x-.1,1.07,z],[x-.1,1.12,z],.018);
    rod(turret,M.darkSteel,[x+.1,1.07,z],[x+.1,1.12,z],.018);
    rod(turret,M.edges,[x-.1,1.12,z],[x+.1,1.12,z],.018);
    for(let k=0;k<6;k++){const a=k/6*Math.PI*2;box(turret,M.black,[.115,.1,.095],[x+Math.cos(a)*.34,1.02,z+Math.sin(a)*.34],[0,-a,0]);}
  }
  // 车长周视镜、炮长观瞄和激光告警器。
  box(turret,M.armorDark,[.38,.25,.38],[.61,1.21,-.18]);
  cylinder(turret,M.armor,.19,.15,[.61,1.39,-.18],[0,0,0],32);
  box(turret,M.black,[.28,.19,.26],[.61,1.48,-.16],[0,-.2,0]);
  box(turret,M.glass,[.205,.115,.015],[.63,1.49,-.018],[0,-.2,0]);
  box(turret,M.armorDark,[.42,.3,.49],[-.67,1.01,.47]);
  box(turret,M.black,[.32,.21,.025],[-.67,1.02,.729]);
  box(turret,M.glass,[.25,.14,.02],[-.67,1.04,.75]);
  box(turret,M.armor,[.22,.25,.24],[-.95,1.05,-1.1]);
  cylinder(turret,M.glass,.055,.025,[-.95,1.07,-.966],[Math.PI/2,0,0],16);
  for(let s of [-1,1]){
    cylinder(turret,M.darkSteel,.07,.19,[s*.95,1.03,-1.42],[0,0,0],16);
    rod(turret,M.darkSteel,[s*.95,1.11,-1.42],[s*1.01,2.72,-1.48],.009,8);
  }
  // 舱顶高射机枪：枪架、机匣、弹盒、准星与握把。
  cylinder(turret,M.darkSteel,.045,.45,[.72,1.3,-.92],[0,0,0],16);
  box(turret,M.darkSteel,[.13,.14,.49],[.72,1.57,-.67]);
  cylinder(turret,M.darkSteel,.026,.84,[.72,1.61,-.02],[Math.PI/2,0,0],16);
  cylinder(turret,M.edges,.035,.15,[.72,1.61,.34],[Math.PI/2,0,0],16);
  box(turret,M.armorDark,[.28,.22,.26],[.48,1.49,-.64]);
  rod(turret,M.black,[.77,1.55,-.95],[.8,1.4,-1.02],.02);
  ring(turret,M.edges,.043,.009,[.72,1.7,.19],[0,0,0]);
  details.turret(turret);
  batch(turret);

  const gunPivot=new THREE.Group();gunPivot.position.set(0,.52,1.12);turret.add(gunPivot);
  const gun=part('火炮系统',gunPivot,[0,0,0],[0,.35,3.8],.68,.96);
  box(gun,M.armorDark,[.73,.56,.67],[0,0,.04],[0,0,0],.09);
  cylinder(gun,M.armor,.19,.7,[0,0,.52],[Math.PI/2,0,0],48);
  cylinder(gun,M.armorDark,.127,3.7,[0,0,2.6],[Math.PI/2,0,0],48,.118);
  for(let j=0;j<7;j++){
    const z=.85+j*.5;
    cylinder(gun,j%2===0?M.armor:M.armorDark,.139-j*.002,.44,[0,0,z+.21],[Math.PI/2,0,0],40);
    ring(gun,M.edges,.14-j*.002,.009,[0,0,z],[0,0,0]);
  }
  cylinder(gun,M.armor,.207,.64,[0,0,2.6],[Math.PI/2,0,0],48,.187);
  ring(gun,M.edges,.204,.012,[0,0,2.3],[0,0,0]);
  ring(gun,M.edges,.191,.012,[0,0,2.92],[0,0,0]);
  cylinder(gun,M.steel,.105,.6,[0,0,4.58],[Math.PI/2,0,0],48);
  // 炮口真实开孔，黑色内膛后移，避免封闭实心圆。
  ring(gun,M.edges,.091,.018,[0,0,4.9],[0,0,0]);
  cylinder(gun,M.black,.077,.012,[0,0,4.89],[Math.PI/2,0,0],40);
  box(gun,M.armorDark,[.11,.11,.19],[0,.16,4.37]);
  box(gun,M.glass,[.07,.05,.015],[0,.16,4.47]);
  details.gun(gun);
  batch(gun);
  // 车号为独立贴花材质；保持程序化模型完全离线可用。
  const c=document.createElement('canvas');c.width=512;c.height=192;const ctx=c.getContext('2d');ctx.fillStyle='#d0d7bf';ctx.font='bold 126px Arial';ctx.textAlign='center';ctx.fillText('810',256,141);const tx=new THREE.CanvasTexture(c);tx.colorSpace=THREE.SRGBColorSpace;
  const decal=new THREE.MeshStandardMaterial({map:tx,transparent:true,depthWrite:false,roughness:.9,polygonOffset:true,polygonOffsetFactor:-2});
  for(let side of [-1,1]){const tag=mesh(turret,new THREE.PlaneGeometry(.62,.23),decal,[side*1.455,.6,-.1],[0,side*Math.PI/2,0]);tag.castShadow=false;}
  const clamp=THREE.MathUtils.clamp;
  function setProgress(p){
    const smooth=t=>t*t*t*(t*(t*6-15)+10);
    for(const part of parts){
      const t=clamp((p-part.start)/(part.end-part.start),0,1);
      // 主行程先加速再制动，末段单独低速对准接口，不使用弹跳式过冲。
      const ease=t<.8?smooth(t/.8)*.92:.92+smooth((t-.8)/.2)*.08;
      part.g.position.copy(part.at).addScaledVector(part.offset,1-ease);
      if(part.g.name.includes('侧裙甲'))part.g.rotation.z=(part.g.name.startsWith('左')?-1:1)*-.1*(1-ease);
      if(part.g.name==='上车体与发动机舱')part.g.rotation.x=-.055*(1-ease);
    }
  }
  setProgress(0);
  return {root,turret,gunPivot,parts,setProgress};
}
