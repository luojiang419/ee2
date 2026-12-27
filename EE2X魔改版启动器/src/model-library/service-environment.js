import * as THREE from 'three';
import {createShipyard,harborEra} from './shipyard.js';
import {createHarborWater} from './harbor-water.js';
import {hullDraft} from './model-waterline.js';
import {isChineseCarrier} from './carrier-timeline.js';

export const WATER_LEVEL=.08;
export const getService=meta=>isChineseCarrier(meta?.id)||meta?.category==='海军'||meta?.kind==='naval'?'naval':meta?.category==='航空'||['fighter','uav','aircraft'].includes(meta?.kind)?'air':'ground';

// 原游戏资产没有统一的水线字段。山东舰按原舰体标定，其余按外形保守估算。
export function placeModel(asset,scale,service){
  const anchor=asset.anchor??(asset.anchor=asset.root.position.y);
  asset.root.scale.setScalar(scale);
  const bounds=asset.hullBounds??asset.displayBounds;
  asset.root.position.y=service==='naval'&&bounds
    ?WATER_LEVEL-(bounds.min.y+hullDraft(bounds,asset.modelName))*scale
    :.34+(anchor-.34)*scale;
  asset.focusY=asset.root.position.y+(asset.height-anchor)*scale;
}

function skyTexture(){
  const canvas=document.createElement('canvas');canvas.width=2048;canvas.height=1024;
  const ctx=canvas.getContext('2d'),gradient=ctx.createLinearGradient(0,0,0,1024);
  gradient.addColorStop(0,'#0b1829');gradient.addColorStop(.34,'#223b50');gradient.addColorStop(.52,'#445765');gradient.addColorStop(.64,'#243948');gradient.addColorStop(1,'#101e2b');ctx.fillStyle=gradient;ctx.fillRect(0,0,2048,1024);
  // 柔和的层云，无高亮太阳，接缝两侧使用相同的周期性云层。
  for(let i=0;i<24;i++){
    const x=(i*317)%2048,y=330+(i*67)%230,w=180+(i%5)*80;
    for(const offset of [-2048,0,2048]){ctx.save();ctx.translate(x+offset,y);ctx.scale(w,20+i%4*8);const cloud=ctx.createRadialGradient(0,0,0,0,0,1);cloud.addColorStop(0,'rgba(151,164,173,.13)');cloud.addColorStop(1,'rgba(151,164,173,0)');ctx.fillStyle=cloud;ctx.fillRect(-1,-1,2,2);ctx.restore();}
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.mapping=THREE.EquirectangularReflectionMapping;return texture;
}

/** 海空环境共用于武备库、首页背景、实时预览和缩略图。仅布景，单位网格保持原样。 */
export function createServiceEnvironment(scene,{basin=11}={}){
  const sky=skyTexture(),dock=new THREE.Group();
  dock.name='floating-shipyard';dock.visible=false;scene.add(dock);
  let service='ground',openOcean=false,shipyard,water,hull,angle=0,epoch=14;
  function prepareDock(){
    if(shipyard)return;
    shipyard=createShipyard({basin});water=createHarborWater(basin,WATER_LEVEL);dock.add(shipyard.root,water.mesh);
    if(hull)water.setHull(...hull);water.setAngle(angle);shipyard.setEpoch(epoch);
  }
  function setService(value,nextEpoch=14){
    epoch=nextEpoch;
    service=value;dock.visible=value==='naval'&&!openOcean;
    if(value==='naval'){if(!openOcean)prepareDock();shipyard?.setEpoch(epoch);dock.userData.era=harborEra(epoch);}
    if(value!=='ground'){scene.background=sky;scene.backgroundIntensity=value==='air'?.7:.57;scene.fog=value==='naval'?new THREE.FogExp2(0x263c4b,.012):null;}
  }
  return {dock,setService,setOcean(value){openOcean=!!value;dock.visible=service==='naval'&&!openOcean;if(openOcean){scene.background=sky;scene.backgroundIntensity=.7;scene.fog=new THREE.FogExp2(0x263c4b,.0018);}else if(service==='naval'){prepareDock();scene.fog=new THREE.FogExp2(0x263c4b,.012);}},setHull(...values){hull=values;water?.setHull(...values);},setAngle(value){angle=value;water?.setAngle(value);},update(dt){if(water&&service==='naval'&&!openOcean&&!matchMedia('(prefers-reduced-motion: reduce)').matches)water.update(dt);},dispose(){scene.remove(dock);shipyard?.dispose();water?.dispose();sky.dispose();}};
}


