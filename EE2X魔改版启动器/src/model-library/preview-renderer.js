import {createAtmosphere} from './scene-atmosphere.js';
import {readClimate} from './scene-climate';
import {renderPixelRatio} from './render-quality.js';
import {startBudgetLoop} from './budget-loop.js';
import {compileScene} from './compile-scene.js';
import {modelRequestSignal,assertModelBudget,getModelBudget} from '../lib/model-resource-budget';
import {createFrameBudget} from './frame-budget.js';
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {createMaterials} from '../tank-background/materials.js';
import {createModel,prepareModel,disposeAsset} from './factory.js';
import {createServiceEnvironment,getService,placeModel} from './service-environment.js';
import {getModel} from './catalog';
import {createEquipmentCinema,combatService,skipsAssembly} from './equipment-cinema.js';
import {createPresentationMotion} from './presentation-motion.js';
import {prepareCarrierCinema,createCarrierCinema,isChineseCarrier} from './carrier-cinema.js';

let shared=null,leases=0;
function acquire(){if(!shared)shared=createMaterials();leases++;return shared;}
function release(){if(--leases<=0){shared?.dispose();shared=null;leases=0;}}
function miniScene(renderer){
  const scene=new THREE.Scene();scene.background=new THREE.Color(0x09121b);
  scene.add(new THREE.HemisphereLight(0xdce9ed,0x1b2730,.72));
  const key=new THREE.DirectionalLight(0xe7f0f0,1.75);key.position.set(4,8,7);scene.add(key);
  const rim=new THREE.DirectionalLight(0x8ab4c8,.95);rim.position.set(-5,5,-5);scene.add(rim);
  const floorMat=new THREE.MeshStandardMaterial({color:0x172733,metalness:.58,roughness:.58});
  const floor=new THREE.Mesh(new THREE.CylinderGeometry(6.38,6.5,.3,100),floorMat);floor.position.y=.15;scene.add(floor);
  const ringMat=new THREE.MeshBasicMaterial({color:0x3b667a}),rings=[];
  for(let r of [5.7,6.23]){const ring=new THREE.Mesh(new THREE.RingGeometry(r-.008,r+.008,128),ringMat);ring.rotation.x=-Math.PI/2;ring.position.y=.305;scene.add(ring);rings.push(ring);}
  const serviceEnvironment=createServiceEnvironment(scene,{basin:14});
  const studioLights=scene.children.filter(o=>o.isLight);
  const env=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment(),target=env.fromScene(room,.04);scene.environment=target.texture;scene.environmentIntensity=.6;room.dispose();env.dispose();
  return {scene,setService(service,epoch=14){serviceEnvironment.setService(service,epoch);floor.visible=service==='ground';rings.forEach(r=>r.visible=service==='ground');if(service==='ground'){scene.background=new THREE.Color(0x09121b);scene.backgroundIntensity=1;scene.fog=null;}},setOcean(value){serviceEnvironment.setOcean(value);studioLights.forEach(light=>light.visible=!value);},setAngle:serviceEnvironment.setAngle,setHull:serviceEnvironment.setHull,update:serviceEnvironment.update,dispose(){serviceEnvironment.dispose();target.dispose();scene.traverse(o=>{if(o!==floor&&o.geometry)o.geometry.dispose();});floor.geometry.dispose();floorMat.dispose();ringMat.dispose();}};
}
export {miniScene as createDisplayEnvironment};
function count(asset){let n=0;asset.root.traverse(o=>{if(o.isMesh)n+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3;});return n;}
export async function createModelViewer(canvas,{id='ztz99a',scale=1.35,signal,onProgress=()=>{}}={}){
  const [prepared]=await Promise.all([prepareModel(id),prepareCarrierCinema(id)]);if(signal?.aborted){prepared?.dispose();throw new DOMException('预览已关闭','AbortError');}
  assertModelBudget();
  if(signal?.aborted)throw new DOMException('已休眠','AbortError');
  const renderer=new THREE.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'});renderer.setPixelRatio(renderPixelRatio('high',devicePixelRatio,getModelBudget().maxDpr));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
  const M=acquire(),room=miniScene(renderer),scene=room.scene,camera=new THREE.PerspectiveCamera(35,1,.1,100),controls=new OrbitControls(camera,canvas);controls.enableDamping=true;controls.dampingFactor=.09;controls.minDistance=8;controls.maxDistance=46;controls.maxPolarAngle=Math.PI*.46;controls.minPolarAngle=.12;controls.enablePan=false;
  let asset=createModel(id,M,prepared),current=id,size=scale,disposed=false,playing=false,progress=1,last=performance.now(),frameLoop=null,tick=0,swapToken=0,carrier=null,combat=null,cinematicCamera=true,lastCarrierCameraKey='';
  const atmosphere=createAtmosphere(scene);
  let climate=readClimate(current);
  function setClimate(value){
    climate=value;
    const service=getService(getModel(current));
    atmosphere.set(value,service,size);
    renderer.shadowMap.enabled=service==='naval';
    renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.toneMappingExposure=1.1*atmosphere.exposure;
  }
  const presentation=createPresentationMotion(),motion=matchMedia('(prefers-reduced-motion: reduce)');let interacting=false,autoRotate=!motion.matches,follow=!motion.matches;
  const start=()=>{interacting=true;cinematicCamera=false;presentation.hold(performance.now());},end=()=>{interacting=false;presentation.hold(performance.now());};
  const pointer=e=>{if(interacting||progress<1||!follow)return;const r=canvas.getBoundingClientRect();presentation.pointer((e.clientX-r.x)/r.width*2-1,(e.clientY-r.y)/r.height*2-1,performance.now());};
  const leave=()=>presentation.leave(),change=()=>{if(motion.matches){autoRotate=false;follow=false;}};
  controls.addEventListener('start',start);controls.addEventListener('end',end);canvas.addEventListener('pointermove',pointer);canvas.addEventListener('pointerleave',leave);motion.addEventListener('change',change);
  function applyPlacement(){setClimate(climate);const service=getService(getModel(current));placeModel(asset,size,service);asset.baseDisplayY=asset.root.position.y;room.setService(service,getModel(current).epoch??14);room.setOcean(isChineseCarrier(current)||combatService(getModel(current))==='naval');if(asset.hullBounds){const s=asset.hullBounds.getSize(new THREE.Vector3());room.setHull(s.x*size,s.z*size);}canvas.dataset.serviceEnvironment=isChineseCarrier(current)?'carrier-ocean':combatService(getModel(current))==='naval'?'combat-ocean':service;canvas.dataset.modelBaseY=asset.root.position.y.toFixed(4);canvas.dataset.platformVisible=String(service==='ground');}
  scene.add(asset.root);asset.setProgress(1);applyPlacement();carrier=createCarrierCinema(scene,asset,current);combat=createEquipmentCinema(scene,asset,getModel(current));
  function resize(){const rect=canvas.getBoundingClientRect();renderer.setPixelRatio(renderPixelRatio('high',devicePixelRatio,getModelBudget().maxDpr));renderer.setSize(Math.max(1,rect.width),Math.max(1,rect.height),false);camera.aspect=Math.max(1,rect.width)/Math.max(1,rect.height);camera.updateProjectionMatrix();}
  function view(mode='hero'){
    controls.minDistance=carrier ? .7 : 8;controls.maxDistance=carrier?180:46;controls.maxPolarAngle=carrier?Math.PI*.48:Math.PI*.46;
    if(combat&&mode==='hero'){cinematicCamera=true;const frame=combat.cameraFrame({aspect:camera.aspect});camera.position.copy(frame.position);controls.target.copy(frame.target);camera.far=1800;camera.updateProjectionMatrix();controls.update();return;}
    if(carrier&&mode==='hero'){cinematicCamera=true;const frame=carrier.cameraFrame({aspect:camera.aspect});camera.position.copy(frame.position);controls.target.copy(frame.target);camera.far=1800;camera.updateProjectionMatrix();controls.update();return;}
    cinematicCamera=false;
    controls.target.set(0,asset.focusY,0);
    if(mode==='top')camera.position.set(.1,24,.1);
    else if(mode==='side')camera.position.set(22,5,.2);
    else camera.position.set(...asset.camera).multiplyScalar(1.16);
    camera.lookAt(controls.target);controls.update();
  }
  resize();view();const observer=new ResizeObserver(resize);observer.observe(canvas);
  const api={
    async setModel(value){if(disposed)return;const token=++swapToken;if(value===current)return;const [prepared]=await Promise.all([prepareModel(value),prepareCarrierCinema(value)]);if(disposed||token!==swapToken){prepared?.dispose();return;}const next=createModel(value,M,prepared);combat?.dispose();combat=null;carrier?.dispose();carrier=null;scene.remove(asset.root);disposeAsset(asset,M);asset=next;presentation.reset();current=value;climate=readClimate(current);delete canvas.dataset.fleetShips;scene.add(asset.root);progress=1;playing=false;asset.setProgress(1);applyPlacement();carrier=createCarrierCinema(scene,asset,current);combat=createEquipmentCinema(scene,asset,getModel(current));view();},
    setClimate,
    setScale(value){size=value;applyPlacement();controls.target.y=asset.focusY;},
    setView(value){presentation.reset();presentation.hold(performance.now(),6000);view(value);},
    replay(){if(combat&&skipsAssembly(getModel(current))){combat.replay();cinematicCamera=true;progress=1;playing=false;asset.setProgress(1);autoRotate=!motion.matches;return;}combat?.replay();if(carrier){carrier.replay();lastCarrierCameraKey='';cinematicCamera=true;return;}presentation.reset();progress=0;playing=true;asset.setProgress(0);},
    dispose(){if(disposed)return;disposed=true;frameLoop?.dispose();observer.disconnect();controls.removeEventListener('start',start);controls.removeEventListener('end',end);canvas.removeEventListener('pointermove',pointer);canvas.removeEventListener('pointerleave',leave);motion.removeEventListener('change',change);controls.dispose();combat?.dispose();carrier?.dispose();scene.remove(asset.root);disposeAsset(asset,M);atmosphere.dispose();room.dispose();renderer.dispose();renderer.forceContextLoss();release();signal?.removeEventListener('abort',api.dispose);window.removeEventListener('model-resources-suspended',api.dispose);}
  };
  const frameAllowed=createFrameBudget();
    function draw(now){if(disposed)return;const budget=getModelBudget();if(document.hidden||budget.paused||budget.suspended||canvas.closest('[hidden]')||!frameAllowed(now,budget.maxFps))return;const dt=Math.min(.1,(now-last)/1000);last=now;controls.update();room.update(dt);atmosphere.update(dt,camera);if(playing){progress=Math.min(1,progress+dt/10);asset.setProgress(progress);if(progress===1)playing=false;}const display=presentation.step(dt,now,{complete:progress===1,autoRotate,follow,interacting});asset.root.rotation.y=carrier||combat?.service==='naval'?0:display.idleYaw;if(asset.rig){asset.rig.rotation.y=carrier||combat?.service==='naval'?0:display.followYaw;asset.rig.rotation.x=asset.kind==='aircraft'?display.pitch:0;asset.rig.rotation.z=asset.kind==='aircraft'?-display.followYaw*.1:0;}else if(asset.turret){asset.turret.rotation.y=display.followYaw;asset.gunPivot.rotation.x=display.pitch;}if(carrier){const fleet=carrier.update(dt,{animated:autoRotate&&!interacting,reduced:motion.matches});canvas.dataset.carrierTime=fleet.time.toFixed(3);canvas.dataset.carrierShips=String(fleet.ships);canvas.dataset.carrierAirborne=String(fleet.airborne);canvas.dataset.carrierGroups=String(fleet.groups);canvas.dataset.carrierFighters=String(fleet.fighters);canvas.dataset.carrierAwacs=String(fleet.awacs);if(cinematicCamera&&!interacting){const frame=carrier.cameraFrame({aspect:camera.aspect});camera.position.copy(frame.position);canvas.dataset.carrierCutMode="hard";lastCarrierCameraKey=frame.cutKey;controls.target.copy(frame.target);camera.lookAt(controls.target);}}if(combat){const cg=combat.update(dt,{animated:autoRotate&&!interacting,reduced:motion.matches,complete:progress===1,solo:asset.kind==='aircraft'});canvas.dataset.fleetAircraft=String(combat.wing.length);canvas.dataset.combatTime=cg.time.toFixed(3);canvas.dataset.combatShot=cg.shot;if(combat.service==='naval')canvas.dataset.fleetShips=String(1+combat.escorts.length);else delete canvas.dataset.fleetShips;canvas.dataset.combatMissiles=String(cg.missiles);canvas.dataset.combatPhase=cg.phase;if(cinematicCamera&&!interacting&&progress===1){const frame=combat.cameraFrame({aspect:camera.aspect});camera.position.copy(frame.position);controls.target.copy(frame.target);camera.lookAt(controls.target);}}room.setAngle(display.idleYaw+display.followYaw);canvas.dataset.idleYaw=carrier?'0':display.idleYaw.toFixed(5);canvas.dataset.followYaw=display.followYaw.toFixed(5);canvas.dataset.presentationMode=display.mode;combat?.orientToCamera(camera);renderer.render(scene,camera);if((tick+=dt)>.15){tick=0;canvas.dataset.assetSource=asset.source??'prototype';canvas.dataset.model=current;canvas.dataset.progress=progress.toFixed(3);canvas.dataset.triangles=String(count(asset));onProgress(progress);}}
  signal?.addEventListener('abort',api.dispose,{once:true});
  window.addEventListener('model-resources-suspended',api.dispose);
  try{await compileScene(renderer,scene,camera,{signal,timeoutMs:750});if(disposed||signal?.aborted){api.dispose();return api;}signal?.addEventListener('abort',api.dispose,{once:true});frameLoop=startBudgetLoop(draw,()=>{last=performance.now();});return api;}catch(error){api.dispose();throw error;}
}

let thumbPromise=null;const thumbCache={};let subscribers=new Set();
export function loadModelThumbnails(ids,onItem){
  Object.entries(thumbCache).forEach(([id,url])=>onItem(id,url));subscribers.add(onItem);
  if(!thumbPromise){thumbPromise=(async()=>{
    const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});renderer.setSize(440,290);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.1;
    const M=acquire(),room=miniScene(renderer),camera=new THREE.PerspectiveCamera(35,440/290,.1,100);
    try{for(const id of ids){assertModelBudget();if(!subscribers.size)break;const prepared=await prepareModel(id);assertModelBudget();const asset=createModel(id,M,prepared),service=getService(getModel(id));room.scene.add(asset.root);asset.setProgress(1);placeModel(asset,1,service);room.setService(service,getModel(id).epoch??14);if(asset.hullBounds){const s=asset.hullBounds.getSize(new THREE.Vector3());room.setHull(s.x,s.z);}camera.position.set(...asset.camera).multiplyScalar(.98);camera.lookAt(0,asset.focusY,0);await compileScene(renderer,room.scene,camera,{signal:modelRequestSignal()});assertModelBudget();renderer.render(room.scene,camera);thumbCache[id]=renderer.domElement.toDataURL('image/webp',.86);subscribers.forEach(fn=>fn(id,thumbCache[id]));room.scene.remove(asset.root);disposeAsset(asset,M);await new Promise(requestAnimationFrame);}}finally{room.dispose();renderer.dispose();renderer.forceContextLoss();release();}
  })().catch(error=>{thumbPromise=null;throw error;});}
  return {done:thumbPromise,unsubscribe(){subscribers.delete(onItem);}};
}




