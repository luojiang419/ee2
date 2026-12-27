import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { box, cylinder, batch } from '../tank-background/tank.js';

export {box,cylinder,batch};
const up=new THREE.Vector3(0,1,0);
export function mesh(g,geometry,material,p=[0,0,0],r=[0,0,0]){const o=new THREE.Mesh(geometry,material);o.position.set(...p);o.rotation.set(...r);o.castShadow=!material.userData.microSurface;o.receiveShadow=true;g.add(o);return o;}
export function rod(g,m,a,b,r=.02,segments=10){const av=new THREE.Vector3(...a),bv=new THREE.Vector3(...b),v=bv.clone().sub(av);const o=cylinder(g,m,r,v.length(),av.add(bv).multiplyScalar(.5).toArray(),[0,0,0],segments);o.quaternion.setFromUnitVectors(up,v.normalize());return o;}
export function ring(g,m,r,t,p,rot=[Math.PI/2,0,0],n=64){return mesh(g,new THREE.TorusGeometry(r,t,7,n),m,p,rot);}
export function convex(g,m,points){const geo=new ConvexGeometry(points.map(p=>new THREE.Vector3(...p)));const p=geo.attributes.position,uv=[];for(let i=0;i<p.count;i++)uv.push(p.getX(i)*.25,p.getZ(i)*.25);geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));return mesh(g,geo,m);}
export function plate(g,m,points,height,y,bevel=.008){
  const s=new THREE.Shape();points.forEach(([x,z],i)=>i?s.lineTo(x,-z):s.moveTo(x,-z));s.closePath();
  const geo=new THREE.ExtrudeGeometry(s,{depth:height,bevelEnabled:bevel>0,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2,steps:1,curveSegments:24});geo.rotateX(-Math.PI/2);return mesh(g,geo,m,[0,y,0]);
}
// 沿机体/船体纵向放样；截面独立定义，避免将所有飞机画成同一个拉长盒子。
export function loft(g,m,sections,segments=32,angular=false){
  const positions=[],uv=[],indices=[];
  for(let j=0;j<sections.length;j++){
    const [z,width,centerY,top,bottom]=sections[j];
    for(let k=0;k<=segments;k++){
      const a=k/segments*Math.PI*2,sin=Math.sin(a),cos=Math.cos(a);
      const x=cos*width,y=centerY+sin*(sin>=0?top:bottom);
      positions.push(x,y,z);uv.push(k/segments,j/(sections.length-1));
      if(j<sections.length-1&&k<segments){const a0=j*(segments+1)+k,b=a0+segments+1;indices.push(a0,a0+1,b,a0+1,b+1,b);}
    }
  }
  for(const [row,flip]of [[0,true],[sections.length-1,false]]){const at=positions.length/3;positions.push(0,sections[row][2],sections[row][0]);uv.push(.5,.5);for(let k=0;k<segments;k++){const a=row*(segments+1)+k;indices.push(...(flip?[at,a+1,a]:[at,a,a+1]));}}
  const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(indices);geo.computeVertexNormals();return mesh(g,angular?geo.toNonIndexed():geo,m);
}
export function wheel(g,M,x,y,z,r=.4,width=.24){
  cylinder(g,M.rubber,r,width,[x,y,z],[0,0,Math.PI/2],40);
  cylinder(g,M.castSteel,r*.69,width+.014,[x,y,z],[0,0,Math.PI/2],32);
  cylinder(g,M.armorDark,r*.48,width+.024,[x,y,z],[0,0,Math.PI/2],24);
  cylinder(g,M.machined,r*.22,width+.04,[x,y,z],[0,0,Math.PI/2],20);
  for(let k=0;k<8;k++){const a=k*Math.PI/4;for(let s of [-1,1])cylinder(g,M.cutEdge,.022,.012,[x+s*(width/2+.018),y+Math.sin(a)*r*.4,z+Math.cos(a)*r*.4],[0,0,Math.PI/2],6);}
  for(let k=0;k<28;k++){const a=k/28*Math.PI*2;const o=box(g,M.rubber,[width+.012,.035,.055],[x,y+Math.sin(a)*(r+.006),z+Math.cos(a)*(r+.006)],[a,0,0],.003);}
}
export function createAsset(M,{height=1.3,camera=[11.4,7.3,13.8],kind='rigid'}={}){
  const root=new THREE.Group(),rig=new THREE.Group();root.add(rig);root.position.y=.37;
  const parts=[],ownedMaterials=[],ownedTextures=[];
  function material(params,physical=false){const mat=physical?new THREE.MeshPhysicalMaterial(params):new THREE.MeshStandardMaterial(params);ownedMaterials.push(mat);return mat;}
  function texture(c){const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;ownedTextures.push(t);return t;}
  function part(name,offset,start,end,parent=rig){const g=new THREE.Group();g.name=name;parent.add(g);parts.push({g,at:new THREE.Vector3(),offset:new THREE.Vector3(...offset),start,end});return g;}
  const smooth=t=>t*t*t*(t*(t*6-15)+10);
  function setProgress(p){for(const item of parts){const t=THREE.MathUtils.clamp((p-item.start)/(item.end-item.start),0,1),e=t<.8?smooth(t/.8)*.92:.92+smooth((t-.8)/.2)*.08;item.g.position.copy(item.at).addScaledVector(item.offset,1-e);}}
  function mark(g,text,p,rot=[0,0,0],size=[.6,.24],color='#c3c7c4'){
    const c=document.createElement('canvas');c.width=512;c.height=160;const ctx=c.getContext('2d');ctx.textAlign='center';ctx.font='bold 104px Arial';ctx.fillStyle=color;ctx.fillText(text,256,119);const mat=material({map:texture(c),transparent:true,depthWrite:false,roughness:.8,polygonOffset:true,polygonOffsetFactor:-2});const o=mesh(g,new THREE.PlaneGeometry(...size),mat,p,rot);o.castShadow=false;return o;
  }
  function finish(){for(const {g}of parts)batch(g);setProgress(0);return api;}
  function dispose(){root.traverse(o=>o.geometry?.dispose());ownedMaterials.forEach(m=>m.dispose());ownedTextures.forEach(t=>t.dispose());}
  const api={root,rig,parts,part,material,texture,mark,finish,setProgress,dispose,height,camera,kind,setFinish(){}};
  return api;
}
export function disposeAsset(asset,M){
  if(asset.dispose){asset.dispose();return;}
  const shared=new Set(Object.values(M).filter(x=>x?.isMaterial)),own=new Set();asset.root.traverse(o=>{o.geometry?.dispose();if(o.isMesh&&!shared.has(o.material))own.add(o.material);});own.forEach(m=>{m.map?.dispose();m.dispose();});
}
