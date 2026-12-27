import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export const harborEra=epoch=>epoch<=6?'ancient':epoch<=10?'sail':'industrial';

/** 有实际材质和结构的静态港湾布景；按材质合批，避免细节增加大量draw call。 */
export function createShipyard({basin=11}={}){
  const root=new THREE.Group(),variants=new Map(),textures=new Set(),materials=new Set(),geometries=new Set();
  let seed=427;const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
  function surface(kind){
    const c=document.createElement('canvas');c.width=c.height=512;const ctx=c.getContext('2d');
    ctx.fillStyle=kind==='wood'?'#a79b81':kind==='stone'?'#a2a59b':'#9ea5a7';ctx.fillRect(0,0,512,512);
    for(let i=0;i<11000;i++){const v=rand()>.5?255:0;ctx.fillStyle=`rgba(${v},${v},${v},${.02+rand()*.05})`;ctx.fillRect(rand()*512,rand()*512,1+rand()*4,1+rand()*2);}
    if(kind==='wood'){
      for(let x=0;x<512;x+=64){ctx.fillStyle='#302b254d';ctx.fillRect(x,0,3,512);for(let i=0;i<38;i++){ctx.strokeStyle=`rgba(44,37,28,${.04+rand()*.09})`;ctx.beginPath();ctx.moveTo(x+rand()*60,0);ctx.bezierCurveTo(x+rand()*60,150,x+rand()*60,320,x+rand()*60,512);ctx.stroke();}for(const y of [18,260,495]){ctx.fillStyle='#35312b';ctx.fillRect(x+9,y,2,2);ctx.fillRect(x+52,y,2,2);}}
    }else if(kind==='stone'){
      for(let y=0;y<512;y+=64){ctx.fillStyle='#262f2b99';ctx.fillRect(0,y,512,3);for(let x=(y/64%2)*64;x<512;x+=128){ctx.fillRect(x,y,3,64);ctx.fillStyle=`rgba(31,40,32,${rand()*.13})`;ctx.fillRect(x+3,y+3,125,61);ctx.fillStyle='#262f2b99';}}
    }else{
      for(let x=0;x<512;x+=32){ctx.fillStyle='#25333b44';ctx.fillRect(x,0,3,512);ctx.fillStyle='#d0d5d133';ctx.fillRect(x+3,0,2,512);}
      ctx.fillStyle='#3c30271a';for(let i=0;i<50;i++)ctx.fillRect(rand()*512,rand()*512,2,20+rand()*120);
    }
    const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=4;textures.add(t);return t;
  }
  const maps={wood:surface('wood'),stone:surface('stone'),metal:surface('metal')};
  function mat(color,kind,metalness=.05){const map=maps[kind]??null;const m=new THREE.MeshStandardMaterial({color,map,roughness:kind==='metal'?.8:.96,metalness,bumpMap:map,bumpScale:kind==='stone'?.045:.018});materials.add(m);return m;}
  const stone=mat(0x8a9288,'stone'),cap=mat(0xadb2a1,'stone'),wet=mat(0x384b40,'stone'),wood=mat(0x938368,'wood'),darkWood=mat(0x5c5545,'wood'),roof=mat(0x7b6152,'wood'),iron=mat(0x4f626a,'metal',.5),blue=mat(0x4d6673,'metal',.35),rust=mat(0x796457,'metal',.3),rope=mat(0x8a8871,'wood'),black=mat(0x28353c),mark=mat(0xb4a16a),glass=mat(0x607d88);
  function mesh(parent,geo,material,pos,rot=[0,0,0]){geometries.add(geo);const o=new THREE.Mesh(geo,material);o.position.set(...pos);o.rotation.set(...rot);o.receiveShadow=true;parent.add(o);return o;}
  function box(parent,s,p,m=wood,rot){const g=new THREE.BoxGeometry(...s),uv=g.attributes.uv;for(let f=0;f<6;f++){const [w,h]=f<2?[s[2],s[1]]:f<4?[s[0],s[2]]:[s[0],s[1]];for(let i=f*4;i<f*4+4;i++){uv.setXY(i,uv.getX(i)*w/2,uv.getY(i)*h/2);}}return mesh(parent,g,m,p,rot);}
  function cylinder(parent,r,h,p,m=wood,rot=[0,0,0]){return mesh(parent,new THREE.CylinderGeometry(r,r*.96,h,12),m,p,rot);}
  function beam(parent,a,b,w,m=wood){const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),o=box(parent,[w,va.distanceTo(vb),w],[0,0,0],m);o.position.copy(va).add(vb).multiplyScalar(.5);o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),vb.sub(va).normalize());return o;}
  function coiledRope(parent,x,z){for(let i=0;i<3;i++)mesh(parent,new THREE.TorusGeometry(.3-i*.07,.025,5,24),rope,[x,.91,z],[-Math.PI/2,0,0]);}
  function crate(parent,x,y,z,s=1){box(parent,[s,s*.8,s],[x,y+s*.4,z],wood);for(const sign of [-1,1]){box(parent,[s+.025,.07,.07],[x,y+s*.4+sign*s*.28,z+s*.51],darkWood);box(parent,[.075,s*.8+.02,s+.025],[x+sign*s*.32,y+s*.4,z],darkWood);}}
  function barrel(parent,x,z){cylinder(parent,.3,.8,[x,1.2,z],wood);for(const y of [.88,1.15,1.5])cylinder(parent,.308,.055,[x,y,z],iron);}
  function house(parent,x,z,w,industrial){
    const wall=industrial?blue:stone,height=industrial?3.3:2.4;box(parent,[w,height,4],[x,.8+height*.5,z],wall);
    for(const sign of [-1,1])box(parent,[w+.4,.16,2.35],[x,.8+height+.36,z+sign*1.04],industrial?iron:roof,[sign*.32,0,0]);
    for(let i=0;i<3;i++){const xx=x-w*.32+i*w*.32;box(parent,[w*.22,1.65,.045],[xx,1.62,z+2.03],darkWood);box(parent,[w*.2,.48,.07],[xx,3.05,z+2.07],industrial?glass:wood);}
    for(const dx of [-w*.48,0,w*.48])box(parent,[.12,height,.13],[x+dx,.8+height*.5,z+2.06],industrial?iron:darkWood);
  }
  function crane(parent,x,z,industrial){
    const g=new THREE.Group();g.position.set(x,0,z);parent.add(g);const m=industrial?iron:darkWood,h=industrial?8.5:5.2;
    for(const dx of [-.8,.8]){beam(g,[dx,.85,-.7],[dx*.5,h,0],.17,m);beam(g,[dx,.85,.7],[dx*.5,h,0],.17,m);}
    beam(g,[-1,h,0],[4,h+1.3,0],.22,m);beam(g,[-1,h+1,0],[4,h+1.3,0],.12,m);
    for(let i=0;i<5;i++)beam(g,[i-1,h+i*.26,0],[i,h+1+(i+1)*.06,0],.065,m);
    beam(g,[3.7,h+1.2,0],[3.7,2.4,0],.025,rope);cylinder(g,.18,.32,[3.7,2.3,0],iron);box(g,[1.1,.7,1.1],[-.3,h-.5,0],industrial?blue:wood);
    if(!industrial){cylinder(g,.6,.13,[0,1.8,0],wood,[Math.PI/2,0,0]);for(let i=0;i<8;i++){const a=i/8*Math.PI*2;beam(g,[0,1.8,-.1],[Math.cos(a)*.65,1.8+Math.sin(a)*.65,-.1],.05,darkWood);}}
  }
  function build(era){
    const g=new THREE.Group(),industrial=era==='industrial';root.add(g);
    for(const sign of [-1,1]){
      const x=sign*(basin+2.2);box(g,[4.4,1.6,basin*3],[x,-.02,-basin*.35],stone);
      box(g,[.24,.24,basin*3],[sign*basin,.87,-basin*.35],cap);box(g,[.04,.4,basin*3],[sign*(basin-.13),.18,-basin*.35],wet);
      for(let i=0;i<11;i++){
        const z=-basin*1.6+i*basin*.24;
        cylinder(g,.14,.65,[sign*(basin+.55),1.12,z],industrial?iron:wood);
        cylinder(g,.21,.09,[sign*(basin+.55),1.4,z],industrial?iron:darkWood);
        if(industrial){box(g,[.25,.6,.5],[sign*(basin-.2),.35,z],black);box(g,[.28,.08,.6],[sign*(basin+.2),1,z],i%2?iron:mark);}
        else{cylinder(g,.12,2.2,[sign*(basin-.25),.15,z],darkWood);box(g,[1.8,.12,1.25],[sign*(basin-.5),.89,z],wood);beam(g,[sign*(basin+.2),.85,z],[sign*(basin-1.1),-.4,z],.16,darkWood);}
        if(i%3===0){crate(g,x,.8,z,.75);crate(g,x+.9,.8,z-.4,.55);coiledRope(g,x-.6,z+.65);if(!industrial)barrel(g,x+1.1,z+1);}
      }
      if(industrial){for(const dx of [-.65,.65])box(g,[.07,.03,basin*3],[x+dx,.8,-basin*.35],iron);}
      else{for(let i=0;i<5;i++)cylinder(g,.15,4,[x+i*.25,.98,-basin*.95],wood,[Math.PI/2,0,0]);}
    }
    box(g,[basin*2+9,1.6,5],[0,-.02,-basin*1.9],stone);box(g,[basin*2,.22,.3],[0,.9,-basin*1.66],cap);
    for(let i=0;i<4;i++)house(g,-basin+2+i*basin*.62,-basin*2.05,basin*.48,industrial);
    crane(g,-basin-1.4,-basin*.8,industrial);if(era!=='ancient')crane(g,basin+1.6,-basin*1.35,industrial);
    if(industrial){
      for(let i=0;i<3;i++){box(g,[3.5,1.35,1.5],[-basin*.6+i*4.2,1.47,-basin*1.83],i%2?rust:blue);for(let j=0;j<8;j++)box(g,[.04,1.2,.05],[-basin*.6+i*4.2-1.5+j*.42,1.5,-basin*1.83+.77],iron);}
      for(const x of [-basin-4,basin+4]){cylinder(g,1.1,3.8,[x,2.7,-basin*1.1],iron);cylinder(g,1.14,.12,[x,4.63,-basin*1.1],cap);}
    }else{
      // 木制修船棚、肋骨架与靠岸堆放的原木，使港湾不只是一圈空岸墙。
      const x=-basin-1.8,z=basin*.2;
      for(const dx of [-1.3,1.3])for(const dz of [-2,2])cylinder(g,.13,3.3,[x+dx,2.4,z+dz],darkWood);
      for(const dz of [-2,0,2]){beam(g,[x-1.5,4,z+dz],[x,4.8,z+dz],.14,wood);beam(g,[x,4.8,z+dz],[x+1.5,4,z+dz],.14,wood);}
      for(let i=0;i<7;i++)box(g,[3.3,.09,.55],[x,4.4,z-1.8+i*.6],roof,[0,0,.08]);
      for(let i=0;i<6;i++){beam(g,[x-.9,1,z-1.5+i*.55],[x-.5,1.6,z-1.5+i*.55],.09,wood);beam(g,[x-.5,1.6,z-1.5+i*.55],[x+.6,1.6,z-1.5+i*.55],.09,wood);}
    }
    // 将细节合并到少量静态批次，保留真正的木纹/石缝/锈蚀与空间结构。
    g.updateMatrixWorld(true);const batches=new Map();
    g.traverse(o=>{if(o.isMesh){if(!batches.has(o.material))batches.set(o.material,[]);const geo=o.geometry.clone().applyMatrix4(o.matrixWorld);batches.get(o.material).push(geo);geometries.delete(o.geometry);o.geometry.dispose();}});
    g.clear();for(const [m,list] of batches){const merged=mergeGeometries(list);list.forEach(geo=>geo.dispose());if(merged){geometries.add(merged);const o=new THREE.Mesh(merged,m);o.receiveShadow=true;g.add(o);}}
    variants.set(era,g);return g;
  }
  return {root,setEpoch(epoch=14){const era=harborEra(epoch);if(!variants.has(era))build(era);variants.forEach((g,key)=>g.visible=key===era);root.userData.era=era;},dispose(){geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
}
