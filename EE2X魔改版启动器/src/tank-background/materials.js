import * as THREE from 'three';

// 同一个种子让所有机器得到一致材质；颜色、粗糙度和法线各自使用正确色彩空间。
export function seededRandom(seed = 99) {
  return () => { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; };
}

function canvas(size) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  return [c, c.getContext('2d', { willReadFrequently: true })];
}

function texture(c, color = false, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createMaterials() {
  const random = seededRandom(99012), size = 2048;
  const [albedo, a] = canvas(size), [rough, r] = canvas(size), [normal, n] = canvas(size);
  const aImg = a.createImageData(size,size), rImg = r.createImageData(size,size), nImg = n.createImageData(size,size);
  for (let y=0; y<size; y++) for (let x=0; x<size; x++) {
    const i=(y*size+x)*4, noise=(random()-.5), grain=noise*11;
    const broad = 3*Math.sin(x*.008)*Math.cos(y*.01);
    aImg.data.set([154+grain+broad,161+grain+broad,148+grain+broad,255],i);
    const rv=172+noise*30; rImg.data.set([rv,rv,rv,255],i);
    nImg.data.set([128+noise*14,128+(random()-.5)*14,254,255],i);
  }
  a.putImageData(aImg,0,0); r.putImageData(rImg,0,0); n.putImageData(nImg,0,0);
  // 细小掉漆、断续拉丝和油污，仅作为微表面细节，不做夸张锈蚀。
  for(let j=0;j<4800;j++) {
    const x=random()*size,y=random()*size,l=1+random()*15;
    a.strokeStyle=`rgba(47,54,48,${.08+random()*.19})`; a.lineWidth=.4+random()*.8;
    a.beginPath(); a.moveTo(x,y); a.lineTo(x+l,y+(random()-.5)*3); a.stroke();
    r.strokeStyle='rgba(32,32,32,.4)'; r.lineWidth=1; r.beginPath();r.moveTo(x,y);r.lineTo(x+l,y);r.stroke();
  }
  const colorMap=texture(albedo,true), roughMap=texture(rough), normalMap=texture(normal);
  const base={map:colorMap,roughnessMap:roughMap,normalMap,normalScale:new THREE.Vector2(.25,.25),metalness:.5,roughness:.86};
  const armor=new THREE.MeshStandardMaterial({...base,color:0x647063});
  const armorLight=new THREE.MeshStandardMaterial({...base,color:0x75806d});
  const armorDark=new THREE.MeshStandardMaterial({...base,color:0x424b42});
  // 装甲采用物体空间三向投射，迷彩比例不随每块装甲的UV变化，也不会沿侧面拉伸。
  for(const material of [armor,armorLight,armorDark]){
    material.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 vArmorPosition; varying vec3 vArmorNormal;\n'+shader.vertexShader;
      shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvArmorPosition=position; vArmorNormal=normal;');
      shader.fragmentShader='varying vec3 vArmorPosition; varying vec3 vArmorNormal;\n'+shader.fragmentShader;
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#ifdef USE_MAP
        vec3 armorWeight=pow(abs(normalize(vArmorNormal)),vec3(8.0));
        armorWeight/=max(armorWeight.x+armorWeight.y+armorWeight.z,0.001);
        vec4 armorColor=texture2D(map,vArmorPosition.yz*.23)*armorWeight.x+texture2D(map,vArmorPosition.xz*.23)*armorWeight.y+texture2D(map,vArmorPosition.xy*.23)*armorWeight.z;
        diffuseColor*=armorColor;
      #endif`);
    };
    material.customProgramCacheKey=()=> 'armor-triplanar-v1';
  }
  const steel=new THREE.MeshStandardMaterial({...base,color:0x777c7c,metalness:.88,roughness:.56});
  const darkSteel=new THREE.MeshStandardMaterial({...base,color:0x323c40,metalness:.85,roughness:.58});
  const edges=new THREE.MeshStandardMaterial({color:0x6a736d,metalness:.8,roughness:.49});
  const rubber=new THREE.MeshStandardMaterial({color:0x15191a,roughness:.94,metalness:.02,normalMap,normalScale:new THREE.Vector2(.5,.5)});
  const black=new THREE.MeshStandardMaterial({color:0x080e11,roughness:.8,metalness:.3});
  const glass=new THREE.MeshPhysicalMaterial({color:0x10282e,metalness:.6,roughness:.12,clearcoat:1,emissive:0x123239,emissiveIntensity:.4});
  const lamp=new THREE.MeshStandardMaterial({color:0xd7e5d8,emissive:0xd3e9d7,emissiveIntensity:1.1,roughness:.2});
  const rearLamp=new THREE.MeshStandardMaterial({color:0x842b22,emissive:0x631408,emissiveIntensity:.8,roughness:.3});
  const light=new THREE.MeshStandardMaterial({color:0x90d1db,emissive:0x6ac8de,emissiveIntensity:3,toneMapped:false});
  const white=new THREE.MeshStandardMaterial({color:0xd9dbcc,roughness:.75,metalness:.1});
  const floor=new THREE.MeshStandardMaterial({color:0x19242c,metalness:.75,roughness:.44,normalMap,normalScale:new THREE.Vector2(.07,.07)});
  const wall=new THREE.MeshStandardMaterial({color:0x101b23,metalness:.5,roughness:.7});
  const deck=new THREE.MeshStandardMaterial({color:0x28343a,metalness:.78,roughness:.39,normalMap,normalScale:new THREE.Vector2(.1,.1),roughnessMap:roughMap});
  const [cam,c]=canvas(size);c.drawImage(albedo,0,0);c.globalCompositeOperation='multiply';
  c.fillStyle='#b1b5a2';c.fillRect(0,0,size,size);
  const palette=['#656c58','#424f4b','#b0b49c','#788474'];
  for(let i=0;i<600;i++) {c.fillStyle=palette[Math.floor(random()*palette.length)];const sx=Math.floor(random()*64)*32,sy=Math.floor(random()*64)*32;c.fillRect(sx,sy,32*(1+Math.floor(random()*5)),32*(1+Math.floor(random()*3)));}
  c.globalCompositeOperation='source-over';c.globalAlpha=.2;c.drawImage(albedo,0,0);c.globalAlpha=1;
  const camoMap=texture(cam,true);
  // 独立机械表面：铸钢的粗颗粒、机加工面的细纹和油脂接触区不复用装甲漆。
  const [metalCanvas,mc]=canvas(size),[metalRoughCanvas,mr]=canvas(size),[metalNormalCanvas,mn]=canvas(size);
  const metalColor=mc.createImageData(size,size),metalRough=mr.createImageData(size,size),metalNormal=mn.createImageData(size,size);
  const grainRand=seededRandom(810990),coarse=Array.from({length:128*128},()=>grainRand());
  const coarseAt=(x,y)=>{const u=x/16,v=y/16,ix=Math.floor(u)%128,iy=Math.floor(v)%128,fx=u-Math.floor(u),fy=v-Math.floor(v);return THREE.MathUtils.lerp(THREE.MathUtils.lerp(coarse[iy*128+ix],coarse[iy*128+(ix+1)%128],fx),THREE.MathUtils.lerp(coarse[((iy+1)%128)*128+ix],coarse[((iy+1)%128)*128+(ix+1)%128],fx),fy);};
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4,g=grainRand()-.5,broad=coarseAt(x,y)-.5;
    const value=153+g*22+broad*49;
    metalColor.data.set([value*.96,value*.985,value,255],i);
    const rv=160+g*35+broad*54;metalRough.data.set([rv,rv,rv,255],i);
    metalNormal.data.set([128+g*38,128+(grainRand()-.5)*38,250,255],i);
  }
  mc.putImageData(metalColor,0,0);mr.putImageData(metalRough,0,0);mn.putImageData(metalNormal,0,0);
  for(let i=0;i<7500;i++){
    const x=grainRand()*size,y=grainRand()*size,l=2+grainRand()*47;
    mc.strokeStyle=`rgba(215,222,226,${.1+grainRand()*.24})`;mc.lineWidth=.6;mc.beginPath();mc.moveTo(x,y);mc.lineTo(x+l,y+(grainRand()-.5)*1.8);mc.stroke();
    mr.strokeStyle='rgba(32,32,32,.35)';mr.lineWidth=1;mr.beginPath();mr.moveTo(x,y);mr.lineTo(x+l,y);mr.stroke();
  }
  const metalMap=texture(metalCanvas,true),metalRoughMap=texture(metalRoughCanvas),castNormal=texture(metalNormalCanvas);
  const castSteel=new THREE.MeshStandardMaterial({map:metalMap,roughnessMap:metalRoughMap,normalMap:castNormal,normalScale:new THREE.Vector2(.45,.45),color:0x6d777f,metalness:.94,roughness:.92});
  // 小连接环和螺钉在屏幕上只有几像素，使用稳定的粗糙度且不叠加颗粒法线，避免镜面走样闪点。
  const machined=new THREE.MeshStandardMaterial({map:metalMap,color:0x8d999f,metalness:.85,roughness:.64,envMapIntensity:.5});
  const innerPrimer=new THREE.MeshStandardMaterial({map:metalMap,roughnessMap:metalRoughMap,normalMap:castNormal,normalScale:new THREE.Vector2(.32,.32),color:0x6f7770,metalness:.54,roughness:.95});
  const weld=new THREE.MeshStandardMaterial({color:0x6d7477,metalness:.8,roughness:.78,normalMap:castNormal,normalScale:new THREE.Vector2(.12,.12)});
  const grease=new THREE.MeshStandardMaterial({color:0x101718,metalness:.05,roughness:.5,envMapIntensity:.4});
  const cutEdge=new THREE.MeshStandardMaterial({map:metalMap,color:0x858f94,metalness:.88,roughness:.72,normalMap:castNormal,normalScale:new THREE.Vector2(.06,.06),envMapIntensity:.6});
  for(const material of [machined,cutEdge,weld,grease])material.userData.microSurface=true;
  return {armor,armorLight,armorDark,steel,darkSteel,edges,rubber,black,glass,lamp,rearLamp,light,white,floor,wall,deck,castSteel,machined,innerPrimer,weld,grease,cutEdge,
    setFinish(finish){
      const colors=finish==='olive'?[0x87916b,0x9aa17b,0x59634b]:finish==='camo'?[0x9aab92,0x9aab92,0x778e77]:[0x647063,0x75806d,0x424b42];
      [armor,armorLight,armorDark].forEach((m,i)=>{m.color.setHex(colors[i]);m.map=finish==='camo'?camoMap:colorMap;m.needsUpdate=true;});
    },
    dispose(){Object.values(this).forEach(v=>{if(v?.isMaterial)v.dispose();});[colorMap,roughMap,normalMap,camoMap,metalMap,metalRoughMap,castNormal].forEach(t=>t.dispose());}
  };
}

