import * as THREE from 'three';

// 按物体空间投射的涂装/PBR面板图集，避免蒙皮与箱体成为无层次的纯色大面。
export function createSurface(A,{base=[80,96,107],seed=22,type='airframe',metalness=.28,camo=false}={}){
  const size=2048,make=()=>{const c=document.createElement('canvas');c.width=c.height=size;return [c,c.getContext('2d',{willReadFrequently:true})];};
  const [color,c]=make(),[rough,r]=make(),[height,h]=make(),[normal,n]=make();
  let state=seed;const rand=()=>{state=(1664525*state+1013904223)>>>0;return state/4294967296;};
  const rgb=(v=0)=>`rgb(${base.map(x=>Math.max(0,Math.min(255,x+v))).join(',')})`;
  c.fillStyle=rgb();c.fillRect(0,0,size,size);r.fillStyle='#c2c2c2';r.fillRect(0,0,size,size);h.fillStyle='#808080';h.fillRect(0,0,size,size);
  const xs=[0,245,660,1080,1530,2048],ys=[0,330,790,1210,1650,2048];
  for(let y=0;y<ys.length-1;y++)for(let x=0;x<xs.length-1;x++){
    const left=xs[x]+3,top=ys[y]+3,w=xs[x+1]-xs[x]-6,hh=ys[y+1]-ys[y]-6;
    c.fillStyle=rgb((rand()-.5)*16);c.fillRect(left,top,w,hh);
    r.fillStyle=`rgb(${Math.round(176+rand()*39)},${Math.round(176+rand()*39)},190)`;r.fillRect(left,top,w,hh);
    c.strokeStyle=rgb(-25);c.lineWidth=2;c.strokeRect(left,top,w,hh);
    c.strokeStyle=rgb(12);c.lineWidth=1;c.strokeRect(left+3,top+3,w-6,hh-6);
    h.strokeStyle='#414141';h.lineWidth=2;h.strokeRect(left,top,w,hh);
    const spacing=type==='airframe'?31:43;
    for(let xx=left+15;xx<left+w-12;xx+=spacing)for(let yy of [top+10,top+hh-10]){c.fillStyle=rgb(-16);c.beginPath();c.arc(xx,yy,type==='naval'?1.7:1.25,0,Math.PI*2);c.fill();h.fillStyle='#9c9c9c';h.fillRect(xx-1,yy-1,2,2);}
    for(let yy=top+22;yy<top+hh-10;yy+=spacing)for(let xx of [left+10,left+w-10]){c.fillStyle=rgb(-16);c.fillRect(xx-1,yy-1,2,2);}
    if((x+y)%3===0){
      const px=left+w*.27,py=top+hh*.28,pw=w*.43,ph=hh*.35;
      c.strokeStyle=rgb(23);c.lineWidth=6;c.strokeRect(px,py,pw,ph);c.strokeStyle=rgb(-25);c.lineWidth=2;c.strokeRect(px+3,py+3,pw-6,ph-6);
      h.strokeStyle='#565656';h.lineWidth=2;h.strokeRect(px,py,pw,ph);
      for(let j=0;j<6;j++){c.fillStyle=rgb(-28);c.fillRect(px+10+j*7,py+ph*.42,3,ph*.24);h.fillStyle='#5d5d5d';h.fillRect(px+10+j*7,py+ph*.42,2,ph*.24);}
    }
  }
  if(camo){
    c.globalAlpha=.52;
    const poly=[[[0,0],[390,0],[710,490],[150,1000],[0,820]],[[1200,0],[2048,0],[2048,960],[950,1220],[710,970]],[[220,1450],[1100,1030],[1600,2048],[390,2048]],[[1450,1510],[2048,1130],[2048,2048],[1730,2048]]];
    poly.forEach((p,i)=>{c.fillStyle=i%2?'#344c65':'#748b98';c.beginPath();p.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fill();});c.globalAlpha=1;
  }
  // 颗粒、细划痕和少量擦亮边缘：保持低对比，避免重做成亮点闪烁。
  for(let j=0;j<47000;j++){const x=rand()*size,y=rand()*size,v=(rand()-.5)*16;c.fillStyle=rgb(v);c.globalAlpha=.18;c.fillRect(x,y,1+rand()*2,1+rand()*2);}
  c.globalAlpha=1;
  for(let j=0;j<2400;j++){const x=rand()*size,y=rand()*size,l=2+rand()*26;c.strokeStyle=rgb(rand()>.5?18:-18);c.globalAlpha=.18;c.lineWidth=.6;c.beginPath();c.moveTo(x,y);c.lineTo(x+l,y+(rand()-.5)*2);c.stroke();}
  c.globalAlpha=1;
  if(type==='naval')for(let j=0;j<55;j++){const x=rand()*size,y=rand()*size,g=c.createLinearGradient(x,y,x,y+80);g.addColorStop(0,'rgba(48,34,25,.16)');g.addColorStop(1,'rgba(48,34,25,0)');c.fillStyle=g;c.fillRect(x,y,2+rand()*4,30+rand()*65);}
  const heights=h.getImageData(0,0,size,size).data,normals=n.createImageData(size,size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,dx=heights[(y*size+(x+1)%size)*4]-heights[(y*size+(x+size-1)%size)*4],dy=heights[(((y+1)%size)*size+x)*4]-heights[(((y+size-1)%size)*size+x)*4];
    normals.data.set([128-dx*.35,128-dy*.35,252,255],i);
  }
  n.putImageData(normals,0,0);
  const map=A.texture(color),roughMap=A.texture(rough),normalMap=A.texture(normal);
  roughMap.colorSpace=normalMap.colorSpace=THREE.NoColorSpace;
  for(const t of [map,roughMap,normalMap])t.wrapS=t.wrapT=THREE.RepeatWrapping;
  const material=A.material({map,roughnessMap:roughMap,normalMap,color:0xffffff,roughness:.67,metalness,envMapIntensity:.62});
  material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 vPaintPosition;varying vec3 vPaintNormal;varying mat3 vPaintToView;\n'+shader.vertexShader;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvPaintPosition=position;vPaintNormal=normal;vPaintToView=normalMatrix;');
    shader.fragmentShader='varying vec3 vPaintPosition;varying vec3 vPaintNormal;varying mat3 vPaintToView;\n'+shader.fragmentShader;
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`vec3 pw=pow(abs(normalize(vPaintNormal)),vec3(8.0));pw/=max(pw.x+pw.y+pw.z,.001);vec2 pu=vPaintPosition.yz*.35,pv=vPaintPosition.xz*.35,pt=vPaintPosition.xy*.35;diffuseColor*=texture2D(map,pu)*pw.x+texture2D(map,pv)*pw.y+texture2D(map,pt)*pw.z;`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`float roughnessFactor=roughness;roughnessFactor*=max(.84,texture2D(roughnessMap,pu).g*pw.x+texture2D(roughnessMap,pv).g*pw.y+texture2D(roughnessMap,pt).g*pw.z);`);
    shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`vec3 nx=texture2D(normalMap,pu).xyz*2.0-1.0,ny=texture2D(normalMap,pv).xyz*2.0-1.0,nz=texture2D(normalMap,pt).xyz*2.0-1.0;vec3 pn=vec3(nx.z*sign(vPaintNormal.x),nx.x,nx.y)*pw.x+vec3(ny.x,ny.z*sign(vPaintNormal.y),ny.y)*pw.y+vec3(nz.x,nz.y,nz.z*sign(vPaintNormal.z))*pw.z;normal=normalize(vPaintToView*normalize(vPaintNormal+(pn-normalize(vPaintNormal))*.08));`);
  };
  material.customProgramCacheKey=()=> 'layered-paint-v2';
  return material;
}

