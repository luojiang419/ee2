import * as THREE from 'three';
import {createAsset,box,cylinder,mesh,rod,ring,plate,loft,convex} from './geometry.js';
import {createSurface} from './surfaces.js';

function hullGeometry(){
  const sections=[[-5.6,.83,.83],[-5.1,1.0,.83],[-4.0,1.18,.83],[-2,1.24,.83],[1,1.24,.83],[3.7,1.1,.85],[4.7,.75,.91],[5.35,.3,1.04],[5.65,.015,1.23]];
  const cross=[[-1,.48],[-.93,-.08],[-.65,-.48],[0,-.55],[.65,-.48],[.93,-.08],[1,.48],[0,.51]],p=[],uv=[],idx=[];
  sections.forEach(([z,w,y],j)=>cross.forEach(([x,h],k)=>{p.push(x*w,y+h,z);uv.push(k/8,j/8);if(j<sections.length-1){const a=j*8+k,b=j*8+(k+1)%8;idx.push(a,b,a+8,b,b+8,a+8);}}));
  for(const [j,rev]of [[0,true],[sections.length-1,false]]){const c=p.length/3;p.push(0,sections[j][2],sections[j][0]);uv.push(.5,.5);for(let k=0;k<8;k++){const a=j*8+k,b=j*8+(k+1)%8;idx.push(...(rev?[c,b,a]:[c,a,b]));}}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(p,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(idx);geo.computeVertexNormals();return geo;
}
function deckMap(A){
  const c=document.createElement('canvas');c.width=1024;c.height=2048;const x=c.getContext('2d');x.fillStyle='#34454c';x.fillRect(0,0,1024,2048);
  let seed=17;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
  for(let j=0;j<60000;j++){x.fillStyle=random()>.5?'rgba(176,192,195,.08)':'rgba(0,0,0,.09)';x.fillRect(random()*1024,random()*2048,.6+random()*2,.6+random()*3);}
  x.strokeStyle='#bfc4b7';x.lineWidth=6;x.beginPath();x.moveTo(125,100);x.lineTo(125,1940);x.lineTo(900,1940);x.lineTo(900,100);x.stroke();
  x.strokeStyle='#b8bdb3';x.lineWidth=7;x.beginPath();x.moveTo(210,1935);x.lineTo(505,425);x.moveTo(425,1935);x.lineTo(720,425);x.stroke();
  x.strokeStyle='#c9b875';x.lineWidth=5;x.setLineDash([32,22]);x.beginPath();x.moveTo(315,1940);x.lineTo(610,430);x.stroke();x.setLineDash([]);
  x.strokeStyle='#c7c9bc';x.lineWidth=11;for(let j=0;j<7;j++){const y=1560-j*120,xx=250+(1560-y)*.19;x.beginPath();x.moveTo(xx,y);x.lineTo(xx+138,y);x.stroke();}
  x.strokeStyle='#d4bf78';x.lineWidth=5;x.beginPath();x.moveTo(420,180);x.lineTo(420,1890);x.stroke();
  x.strokeStyle='#151e25';x.lineWidth=3;for(let j=0;j<19;j++){const y=470+j*61;x.beginPath();x.moveTo(273,y);x.lineTo(342,y+170);x.stroke();}
  x.fillStyle='#d0c7a3';x.font='bold 166px Arial';x.textAlign='center';x.fillText('17',530,305);
  x.strokeStyle='#c3b879';x.lineWidth=3;for(let j=0;j<12;j++){const yy=480+j*112;x.strokeRect(760,yy,105,83);}
  return A.texture(c);
}
function miniJet(g,M,x,z,rot){
  const t=new THREE.Group();t.position.set(x,1.6,z);t.rotation.y=rot;
  loft(t,M.armorLight,[[-.3,.035,.05,.025,.025],[-.2,.07,.06,.04,.04],[.1,.055,.06,.04,.03],[.32,.005,.06,.005,.005]],12);
  plate(t,M.armorLight,[[-.04,.18],[-.25,-.05],[-.2,-.13],[.2,-.13],[.25,-.05],[.04,.18]],.014,.055,.002);
  for(let s of [-1,1])convex(t,M.armorDark,[[s*.04,.07,-.16],[s*.085,.19,-.24],[s*.1,.18,-.3],[s*.09,.07,-.26],[s*.045,.07,-.16]]);
  mesh(t,new THREE.SphereGeometry(.038,10,6),M.glass,[0,.1,.13]).scale.set(.7,.7,1.7);
  for(let s of [-1,1])cylinder(t,M.rubber,.02,.025,[s*.05,.015,-.05],[0,0,Math.PI/2],8);
  t.updateMatrix();for(const o of [...t.children]){o.updateMatrix();o.matrix.premultiply(t.matrix);o.matrix.decompose(o.position,o.quaternion,o.scale);g.add(o);}
}
export function createCarrier(M){
  const A=createAsset(M,{height:1.55,camera:[12.7,10.0,15.8],kind:'ship'});A.root.position.y=.33;
  const hullPaint=createSurface(A,{base:[62,78,90],seed:17,type:'naval',metalness:.68});
  const towerPaint=createSurface(A,{base:[83,101,111],seed:71,type:'naval',metalness:.56});
  const deckPaint=A.material({map:deckMap(A),roughness:.91,metalness:.21});
  A.setFinish=value=>{hullPaint.color.setHex(value==='graphite'?0x93a3ae:value==='olive'?0xa1b1a4:0xffffff);towerPaint.color.setHex(value==='graphite'?0xa4b4bf:0xffffff);};
  const keel=A.part('龙骨与支撑',[0,.65,0],0,.29);
  box(keel,M.darkSteel,[.54,.22,10.15],[0,.4,-.15],[0,0,0],.045);
  for(let z of [-3.9,-2.1,-.2,1.7,3.5]){
    box(keel,M.castSteel,[.9,.2,.44],[0,.11,z],[0,0,0],.025);
    box(keel,M.rubber,[1.15,.035,.54],[0,.015,z],[0,0,0],.008);
    for(let x of [-.32,.32])rod(keel,M.cutEdge,[x,.24,z],[x*.6,.63,z],.035);
  }
  for(let j=0;j<20;j++){
    const z=-4.9+j*.51,w=1.11-Math.max(0,z-3)*.17;
    box(keel,M.castSteel,[w*1.8,.075,.065],[0,.97,z],[0,0,0],.004);
    for(let s of [-1,1])rod(keel,M.castSteel,[s*w*.55,.46,z],[s*w,.97,z],.035);
  }
  const hull=A.part('舰体与舷侧',[0,.9,-.1],.1,.49);mesh(hull,hullGeometry(),hullPaint);
  for(let side of [-1,1]){
    for(let j=0;j<16;j++){
      const z=-4.8+j*.56,x=side*(1.16-Math.max(0,z-2.6)*.085);
      box(hull,M.armorDark,[.017,.17,.34],[x,1.02,z],[0,0,0],.01);
      box(hull,hullPaint,[.021,.13,.3],[x+side*.006,1.025,z],[0,0,0],.009);
      if(j%2===0){cylinder(hull,M.black,.027,.014,[x+side*.022,1.18,z],[0,0,Math.PI/2],12);}
    }
    for(let z of [-3.6,-1.8,.1,2.0]){
      cylinder(hull,M.white,.08,.42,[side*1.23,1.09,z],[Math.PI/2,0,0],20);
      for(let dz of [-.15,.15])ring(hull,M.darkSteel,.084,.012,[side*1.23,1.09,z+dz],[0,0,0],20);
      rod(hull,M.castSteel,[side*1.07,1.26,z-.18],[side*1.29,1.26,z-.18],.022);
    }
    A.mark(hull,'17',[side*1.15,1.12,3.0],[0,side*Math.PI/2,0],[.41,.27],'#c3c9c8');
    for(let z of [-4.2,0,3.35])for(let j=0;j<8;j++)rod(hull,M.cutEdge,[side*1.25,.73+j*.07,z-.065],[side*1.25,.73+j*.07,z+.065],.009);
  }
  box(hull,M.armorDark,[1.48,.16,.06],[0,.83,-5.6]);
  for(let x of [-.45,.45]){cylinder(hull,M.darkSteel,.075,.55,[x,.52,-5.55],[Math.PI/2,0,0],16);for(let i=0;i<4;i++){const p=box(hull,M.castSteel,[.1,.39,.04],[x,.52,-5.83],[0,0,i*Math.PI/2],.008);}}
  const deck=A.part('滑跃飞行甲板',[0,1.7,0],.3,.65);
  const outline=[[-1.16,-5.57],[1.24,-5.57],[1.62,-4.81],[1.72,-2.8],[1.66,.7],[1.56,2.8],[1.23,4.15],[.63,5.45],[0,5.72],[-.63,5.45],[-1.19,4.04],[-1.67,2.45],[-1.75,.12],[-1.7,-3.65]];
  const deckMesh=plate(deck,deckPaint,outline,.14,1.44,.012),pos=deckMesh.geometry.attributes.position,uv=[];
  for(let j=0;j<pos.count;j++){const z=pos.getZ(j);pos.setY(j,pos.getY(j)+(z>3.65?Math.pow((z-3.65)/2.05,2)*.39:0));uv.push(pos.getX(j)/3.7+.5,z/11.6+.5);}
  deckMesh.geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));pos.needsUpdate=true;deckMesh.geometry.computeVertexNormals();
  for(let side of [-1,1]){
    for(let j=0;j<36;j++){
      const z=-4.85+j*.245,x=side*(1.78-Math.max(0,z-2)*.22);
      box(deck,towerPaint,[.16,.075,.19],[x,1.43,z],[0,0,0],.008);
      rod(deck,M.cutEdge,[x,1.46,z],[x,1.61,z],.007,6);
      if(j<35)rod(deck,M.darkSteel,[x,1.6,z],[x-side*.001,1.6,z+.22],.006,6);
    }
    for(let j=0;j<18;j++)box(deck,M.darkSteel,[.055,.2,.07],[side*1.39,1.34,-4.8+j*.51],[0,0,0],.003);
  }
  // 舰岛分层上建、舰桥窗带和桅杆均为独立三维结构。
  const island=A.part('舰岛与指挥桥',[.8,1.5,-.2],.46,.81);
  box(island,towerPaint,[.68,.72,2.25],[1.02,1.93,-.78],[0,0,0],.04);
  box(island,M.armorDark,[.72,.09,2.28],[1.02,2.32,-.78],[0,0,0],.02);
  box(island,towerPaint,[.76,.38,1.58],[1.0,2.53,-.37],[0,0,0],.035);
  box(island,towerPaint,[.66,.29,1.1],[1.0,2.86,-.3],[0,0,0],.025);
  for(let side of [-1,1]){
    for(let j=0;j<9;j++)box(island,M.glass,[.018,.13,.11],[1.0+side*.389,2.56,-1.04+j*.16],[0,0,0],.004);
    for(let j=0;j<6;j++)box(island,M.glass,[.018,.1,.1],[1.0+side*.338,2.88,-.78+j*.17],[0,0,0],.003);
  }
  for(let j=0;j<5;j++)box(island,M.glass,[.11,.14,.02],[.75+j*.13,2.56,.431],[0,0,0],.004);
  box(island,M.black,[.41,.025,.55],[1.05,2.71,-1.24],[0,0,0],.02);
  for(let j=0;j<8;j++)box(island,M.darkSteel,[.39,.02,.025],[1.05,2.735,-1.49+j*.068],[0,0,0],.002);
  A.mark(island,'17',[.61,2.02,-.52],[0,-Math.PI/2,0],[.44,.34]);
  const sensors=A.part('桅杆与雷达',[0,1.1,0],.6,.9);
  cylinder(sensors,M.castSteel,.05,.97,[1.0,3.43,-.21],[0,0,0],20);
  for(let j=0;j<3;j++){
    const y=3.21+j*.26;
    box(sensors,towerPaint,[.58,.05,.16],[1.0,y,-.21],[0,0,0],.006);
    for(let s of [-1,1])rod(sensors,M.darkSteel,[1.0,3.05,-.21],[1.0+s*.25,y,-.21],.009,6);
  }
  box(sensors,M.armorDark,[.38,.24,.045],[1,3.82,-.2],[0,0,0],.012);
  for(let x of [.79,1.23])cylinder(sensors,M.cutEdge,.01,.54,[x,3.9,-.24],[0,0,0],8);
  for(let z of [-1.63,.62]){mesh(sensors,new THREE.SphereGeometry(.1,20,12),M.white,[1.05,3.07,z]);cylinder(sensors,towerPaint,.065,.2,[1.05,2.94,z],[0,0,0],16);}
  const airwing=A.part('舰载机与甲板设备',[0,.85,.2],.67,1);
  for(let j=0;j<6;j++)miniJet(airwing,M,1.0,-4.52+j*.44,Math.PI/2);
  miniJet(airwing,M,-1.05,-3.9,-Math.PI*.1);miniJet(airwing,M,-1.05,-3.1,-Math.PI*.1);
  for(let j=0;j<4;j++){box(airwing,M.white,[.12,.065,.19],[1.48,1.66,-4.45+j*.55],[0,0,0],.012);cylinder(airwing,M.rubber,.025,.12,[1.48,1.62,-4.45+j*.55],[0,0,Math.PI/2],8);}
  return A.finish();
}

