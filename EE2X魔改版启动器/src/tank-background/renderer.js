import {createAtmosphere} from '../model-library/scene-atmosphere.js';
import {readClimate} from '../model-library/scene-climate';
import {assertModelBudget,getModelBudget} from '../lib/model-resource-budget';
import {compileScene} from '../model-library/compile-scene.js';
import {modelPhase} from '../lib/model-diagnostics';
import {createFrameBudget} from '../model-library/frame-budget.js';
import {loadRenderQuality,normalizeRenderQuality,saveRenderQuality,renderPixelRatio} from '../model-library/render-quality.js';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {SubjectDofPass} from '../model-library/subject-dof-pass.js';
import { createMaterials } from './materials.js';
import { createModel,prepareModel,disposeAsset } from '../model-library/factory.js';
import { getModel } from '../model-library/catalog';
import { createEnvironment } from './environment.js';
import {getService,placeModel} from '../model-library/service-environment.js';
import {createPresentationMotion} from '../model-library/presentation-motion.js';
import {createAircraftFormation} from '../model-library/aircraft-formation.js';
import {createEquipmentCinema,skipsAssembly,combatService,AIR_COMBAT_SHOTS} from '../model-library/equipment-cinema.js';
import {prepareCarrierCinema,createCarrierCinema,isChineseCarrier,CARRIER_DURATION,CARRIER_SHOTS} from '../model-library/carrier-cinema.js';

/** 真实启动器背景渲染器；不依赖实验室DOM，也不捕获前景界面的点击。 */
export async function mountTankBackground(host,{signal,onState=()=>{},modelId='ztz99a',modelScale=1.35}={}){
  assertModelBudget();host.dataset.ready='false';
  let disposed=false,raf=0,last=performance.now(),elapsed=0,frames=0,fpsTime=0,uiTime=0,measureTime=0;
  const params=new URLSearchParams(location.search);
  // 普通预览（包括旧的assembly链接）始终播放入场；只有明确检视模式才固定时间轴。
  const review=params.get('inspect')==='1'?params.get('assembly'):null;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');let reduce=motion.matches;
  const presentation=createPresentationMotion();
  const model=getModel(modelId),complete=isChineseCarrier(model.id)||skipsAssembly(model);
  const state={ready:false,progress:reduce||complete?1:review!==null?THREE.MathUtils.clamp(Number(review)||0,0,1):0,playing:!reduce&&!complete&&review===null,follow:false,autoRotate:!reduce,formation:!reduce&&model.category==='航空',aircraftShot:'auto',carrierShot:'auto',carrierTime:0,carrierPhase:'fleet',carrierDuration:CARRIER_DURATION,combatTime:0,combatDuration:0,combatShot:'auto',combatPhase:'',combatMissiles:0,depthOfField:false,exhaust:true,exhaustAvailable:false,quality:loadRenderQuality(),finish:'original',exposure:1.15,yaw:0,fps:0,page:'home',modelId:model.id,modelScale};
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(35,1,.15,110);
  let renderer,composer,renderPass,ao,bloom,bokeh,environment,tank,materials,envTarget,formation,flightFrame,cinemaFrame,combat,carrier,lastCarrierCameraKey='',carrierCuts=0,aircraftTime=0,cinemaBlend=0;
  const target=new THREE.Vector3(0,1.4,.3),desiredTarget=target.clone(),desiredPosition=new THREE.Vector3();
  let targetYaw=0,pitch=0,targetPitch=0,w=1,h=1,focusX=0,focusY=0,layout={x:0,y:0,scale:1},modelTriangles=0,visible=true,swapToken=0;
  let dragging=false,dragPointer=-1,lastDragX=0,lastDragY=0,orbitYaw=0,orbitElevation=0,orbitZoom=1,orbitYawTarget=0,orbitElevationTarget=0,orbitZoomTarget=1;
  const listeners=[];
  const listen=(target,event,fn,options)=>{target.addEventListener(event,fn,options);listeners.push(()=>target.removeEventListener(event,fn,options));};
  const publish=()=>{if(!disposed){host.dataset.ready=String(state.ready);if(tank){state.exhaustAvailable=!!tank.exhaust;host.dataset.exhaustMounts=String(tank.exhaust?.mounts??0);}onState({...state});}};
  function updateEquipmentName(){const meta=getModel(state.modelId);environment.setEquipment(meta.name,meta.english,meta.code);host.dataset.equipmentChinese=meta.name;host.dataset.equipmentEnglish=meta.english;}
  const atmosphere=createAtmosphere(scene);
  function refreshClimate(){
    const service=getService(getModel(state.modelId));
    atmosphere.set(readClimate(state.modelId),service,state.modelScale);
    if(renderer)renderer.shadowMap.enabled=service==='naval'||state.quality!=='balanced';
    if(renderer)renderer.toneMappingExposure=state.exposure*atmosphere.exposure;
  }
  function climateChanged(event){if(event.detail.id===state.modelId)refreshClimate();}
  window.addEventListener('model-climate-changed',climateChanged);
  function applyScale(){refreshClimate();if(!tank)return;const meta=getModel(state.modelId),service=getService(meta);placeModel(tank,state.modelScale,service);tank.baseDisplayY=tank.root.position.y;environment?.setService(service,meta.epoch??14);environment?.setOcean(isChineseCarrier(state.modelId)||combatService(meta)==='naval');if(tank.hullBounds){const size=tank.hullBounds.getSize(new THREE.Vector3());environment?.setHull(size.x*state.modelScale,size.z*state.modelScale);}host.dataset.serviceEnvironment=isChineseCarrier(state.modelId)?'carrier-ocean':combatService(meta)==='naval'?'combat-ocean':service;host.dataset.platformVisible=String(service==='ground');host.dataset.modelBaseY=tank.root.position.y.toFixed(4);}
  function updateCount(){state.exhaustAvailable=!!tank.exhaust;host.dataset.exhaustMounts=String(tank.exhaust?.mounts??0);host.dataset.assetSource=tank.source??'prototype';modelTriangles=0;tank.root.traverse(o=>{if(o.isMesh)modelTriangles+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3;});host.dataset.triangles=String(modelTriangles);}
  function measure(){
    if(disposed)return;
    const hostRect=host.getBoundingClientRect();if(hostRect.width<=0||hostRect.height<=0)return;w=hostRect.width;h=hostRect.height;
    const gap=state.page==='home'?document.querySelector('.home-main-fill')?.getBoundingClientRect():null;
    if(gap&&gap.width>50){
      const modelWidth=THREE.MathUtils.clamp(gap.width+160,430,w*.64);
      layout={x:gap.x-hostRect.x+gap.width*.5,y:gap.y-hostRect.y+gap.height*.5,scale:THREE.MathUtils.clamp(h/960*700/modelWidth,.85,2.1),width:gap.width,height:gap.height};
    }else layout={x:w*.56,y:h*.54,scale:Math.max(.95,h/960*1.18),width:w*.7,height:h*.7};
  }
  function resize(){
    if(!visible||host.getBoundingClientRect().width<=0)return;measure();if(!renderer)return;
    const dpr=renderPixelRatio(state.quality,devicePixelRatio,getModelBudget().maxDpr);
    renderer.setPixelRatio(dpr);composer?.setPixelRatio(dpr);
    camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);composer?.setSize(w,h);
    host.dataset.renderDpr=String(dpr);
  }
  function ensureComposer(){
    if(composer)return;
    composer=new EffectComposer(renderer,new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType,samples:Math.min(4,renderer.capabilities.maxSamples)}));renderPass=new RenderPass(scene,camera);composer.addPass(renderPass);ao=new SSAOPass(scene,camera,1,1,16);ao.kernelRadius=.65;ao.minDistance=.0015;ao.maxDistance=.12;const renderOpaque=ao.renderOverride.bind(ao);ao.renderOverride=(...args)=>{const hidden=[];scene.traverse(o=>{if(o.userData.cgTransparent&&o.visible){hidden.push(o);o.visible=false;}});try{return renderOpaque(...args);}finally{hidden.forEach(o=>o.visible=true);}};composer.addPass(ao);bokeh=new SubjectDofPass(scene,camera);bokeh.setSubject(tank.root);bokeh.enabled=false;composer.addPass(bokeh);bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.06,.25,2.4);composer.addPass(bloom);composer.addPass(new OutputPass());
    ao.enabled=state.quality!=='balanced';bloom.enabled=state.quality!=='balanced';composer.setPixelRatio(renderer.getPixelRatio());composer.setSize(w,h);
  }
  function renderScene(){if(composer&&(state.quality!=='balanced'||state.depthOfField))composer.render();else renderer.render(scene,camera);}
  function applyQuality(value){
    if(disposed)return;
    value=normalizeRenderQuality(value);state.quality=value;saveRenderQuality(value);
    const dpr=renderPixelRatio(value,devicePixelRatio,getModelBudget().maxDpr);
    renderer.setPixelRatio(dpr);if(value!=='balanced')ensureComposer();composer?.setPixelRatio(dpr);if(ao)ao.enabled=value!=='balanced';if(bloom)bloom.enabled=value!=='balanced';renderer.shadowMap.enabled=value!=='balanced'||getService(getModel(state.modelId))==='naval';
    const res=value==='ultra'?4096:value==='high'?2048:1024;
    atmosphere.setShadowSize(res);
    environment.key.shadow.mapSize.set(res,res);environment.key.shadow.map?.dispose();environment.key.shadow.map=null;environment.key.shadow.needsUpdate=true;
    host.dataset.quality=value;host.dataset.shadows=String(renderer.shadowMap.enabled);host.dataset.shadowSize=String(res);host.dataset.postprocess=String(value!=='balanced');host.dataset.postprocessSamples=String(composer?.renderTarget1.samples??0);host.dataset.postprocessHdr=String(composer?.renderTarget1.texture.type===THREE.HalfFloatType);
    resize();publish();
  }
  function cameraFrame(dt){
    let carrierCut=false;
    const spread=1-THREE.MathUtils.smoothstep(state.progress,0,.85);
    desiredTarget.set(0,tank.focusY+spread*1.35,.3);
    // 地面/海军保持原观察逻辑，飞机完成后按长机和特写焦点取景。
    desiredPosition.set(...tank.camera).sub(desiredTarget).multiplyScalar(layout.scale*(1+spread*.17));
    desiredPosition.add(desiredTarget);
    desiredPosition.y+=spread*.7;
    const orbitResponse=dragging?24:12;
    orbitYaw=THREE.MathUtils.damp(orbitYaw,orbitYawTarget,orbitResponse,dt);orbitElevation=THREE.MathUtils.damp(orbitElevation,orbitElevationTarget,orbitResponse,dt);orbitZoom=THREE.MathUtils.damp(orbitZoom,orbitZoomTarget,12,dt);
    const spherical=new THREE.Spherical().setFromVector3(desiredPosition.clone().sub(desiredTarget));spherical.theta+=orbitYaw;spherical.phi=THREE.MathUtils.clamp(spherical.phi+orbitElevation,.15,Math.PI*.48);spherical.radius*=orbitZoom;desiredPosition.copy(desiredTarget).add(new THREE.Vector3().setFromSpherical(spherical));
    const fullView=!!host.closest('.tank-ui-hidden');
    const cinematic=tank.kind==='aircraft'&&state.progress===1;
    if(cinematic){
      cinemaFrame=combat.cameraFrame({reference:flightFrame?.active?flightFrame.cameraQuaternion:tank.root.quaternion,width:w,height:h,fullView,yaw:orbitYaw,elevation:orbitElevation,zoom:orbitZoom});
      desiredTarget.copy(cinemaFrame.target);desiredPosition.copy(cinemaFrame.position);camera.far=Math.max(180,cinemaFrame.distance+160);
      host.dataset.aircraftShot=cinemaFrame.shot;host.dataset.aircraftShotLabel=cinemaFrame.label;host.dataset.cinemaTime=(combat?.time??aircraftTime).toFixed(3);host.dataset.cinemaDistance=cinemaFrame.distance.toFixed(3);
    }else{cinemaFrame=null;camera.far=110;delete host.dataset.aircraftShot;delete host.dataset.aircraftShotLabel;}
    if(combat&&tank.kind!=='aircraft'&&state.progress===1){const view=combat.cameraFrame({aspect:w/h,width:w,height:h,fullView,yaw:orbitYaw,elevation:orbitElevation,zoom:orbitZoom});desiredPosition.copy(view.position);desiredTarget.copy(view.target);camera.far=1800;host.dataset.combatShot=view.shot;host.dataset.combatShotLabel=view.label;}
    if(carrier){const view=carrier.cameraFrame({aspect:w/h,yaw:orbitYaw+state.yaw*.4,elevation:orbitElevation+pitch*.25,zoom:orbitZoom});desiredPosition.copy(view.position);desiredTarget.copy(view.target);carrierCut=lastCarrierCameraKey!==view.cutKey;lastCarrierCameraKey=view.cutKey;if(carrierCut)carrierCuts++;camera.far=1800;host.dataset.carrierShot=view.shot;host.dataset.carrierShotLabel=view.label;host.dataset.carrierCameraKey=view.cutKey;host.dataset.carrierCutMode='hard';host.dataset.carrierCutCount=String(carrierCuts);state.carrierPhase=view.phase;}
    // 航母CG轨迹本身连续，直接跟随可避免离舰加速时主体被慢追镜头甩出画面。
    // 直接跟随已平滑的手动轨道，避免再次缓动造成拖拽延迟。
    const orbitActive=dragging||Math.abs(orbitYawTarget)+Math.abs(orbitElevationTarget)+Math.abs(orbitZoomTarget-1)+Math.abs(orbitYaw)+Math.abs(orbitElevation)+Math.abs(orbitZoom-1)>.001;
    const alpha=reduce||carrier||orbitActive||(combat&&state.progress===1)?1:1-Math.exp(-dt*3.5);
    camera.position.lerp(desiredPosition,alpha);target.lerp(desiredTarget,alpha);camera.lookAt(target);
    if(carrierCut)host.dataset.carrierLastCutError=(camera.position.distanceTo(desiredPosition)+target.distanceTo(desiredTarget)).toFixed(8);
    focusX=THREE.MathUtils.damp(focusX,(cinematic||carrier)&&fullView?w*.5:layout.x,4,dt);focusY=THREE.MathUtils.damp(focusY,(cinematic||carrier)&&fullView?h*.5:layout.y,4,dt);
    camera.setViewOffset(w,h,w/2-focusX,h/2-focusY,w,h);camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    if(bokeh){
      bokeh.enabled=cinematic&&state.depthOfField;
      if(bokeh.enabled){const depth=Math.max(camera.near*2,-cinemaFrame.focus.clone().applyMatrix4(camera.matrixWorldInverse).z),bounds=tank.displayBounds,point=new THREE.Vector3();let near=Infinity,far=0;tank.rig.updateWorldMatrix(true,true);for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z]){point.set(x,y,z).applyMatrix4(tank.rig.matrixWorld).applyMatrix4(camera.matrixWorldInverse);near=Math.min(near,-point.z);far=Math.max(far,-point.z);}bokeh.setFocusRange(Math.max(camera.near,near),Math.max(near+1,far),depth);bokeh.maximum=state.quality==='balanced'?2.8:3.8;host.dataset.sharpNear=near.toFixed(3);host.dataset.sharpFar=far.toFixed(3);host.dataset.dofStrategy='subject-protected-background';host.dataset.dofMaxRadius=String(bokeh.maximum);}
      host.dataset.depthOfField=String(bokeh.enabled);host.dataset.focusDistance=Number(bokeh.uniforms.focus.value).toFixed(3);
    }
  }
  function isBlank(target){
    if(!target?.closest||target.closest('button,input,select,textarea,a,[role="dialog"],dialog,.topbar,.player-board,.tank-preview-controls,.model-preview,.model-settings-card,.summary-block'))return false;
    if(host.closest('.tank-ui-hidden'))return true;
    if(state.page!=='home')return false;
    return !!target.closest('.home-main-fill')||target.matches('.app-viewport,.app-stage,.app-shell,.home-stage,.state-cluster,.content-shell,.tank-background-host,.background-layer');
  }
  function dragStart(e){if(disposed||!visible||!state.ready||e.button!==0||!isBlank(e.target))return;dragging=true;presentation.hold(performance.now());dragPointer=e.pointerId;lastDragX=e.clientX;lastDragY=e.clientY;host.closest('.app-viewport')?.classList.add('tank-orbit-dragging');try{e.target.setPointerCapture?.(e.pointerId);}catch{}e.preventDefault();}
  function dragMove(e){if(!dragging||e.pointerId!==dragPointer)return;orbitYawTarget-=(e.clientX-lastDragX)*.006;orbitElevationTarget+=(e.clientY-lastDragY)*.004;orbitElevationTarget=THREE.MathUtils.clamp(orbitElevationTarget,-1.1,1.1);lastDragX=e.clientX;lastDragY=e.clientY;e.preventDefault();}
  function dragEnd(){if(dragging)presentation.hold(performance.now());dragging=false;dragPointer=-1;host.closest('.app-viewport')?.classList.remove('tank-orbit-dragging');}
  function wheelView(e){if(!visible||!state.ready||!isBlank(e.target))return;presentation.hold(performance.now());orbitZoomTarget=THREE.MathUtils.clamp(orbitZoomTarget*Math.exp(e.deltaY*.0007),.65,1.65);e.preventDefault();}
  function onPointer(e){
    if(disposed||!visible||dragging||!state.ready||!state.follow||state.progress<1||e.target.closest('button,input,select,textarea,a,dialog,.topbar,.player-board,.tank-preview-controls,.model-preview,.model-size-control'))return;
    const bounds=host.getBoundingClientRect(),gap=state.page==='home'?document.querySelector('.home-main-fill')?.getBoundingClientRect():null;
    const focus=gap&&gap.width>50?gap:{x:bounds.x,y:bounds.y,width:w,height:h};
    presentation.pointer((e.clientX-focus.x)/focus.width*2-1,(e.clientY-focus.y)/focus.height*2-1,performance.now());
  }
  const frameAllowed=createFrameBudget();
  function frame(now){
    if(disposed)return;raf=requestAnimationFrame(frame);
    const budget=getModelBudget();
    if(document.hidden||budget.paused||budget.suspended||!visible){cancelAnimationFrame(raf);raf=0;return;}
    if(!state.ready||!frameAllowed(now,budget.maxFps))return;
    const raw=(now-last)/1000;last=now;
    const dt=Math.min(raw,.1);elapsed+=dt;uiTime+=raw;measureTime+=dt;
    if(measureTime>1){measure();measureTime=0;}
    if(state.playing&&state.progress<1){state.progress=Math.min(1,state.progress+dt/12);tank.setProgress(state.progress);if(state.progress===1)state.playing=false;}
    const display=presentation.step(dt,now,{complete:state.progress===1,autoRotate:state.autoRotate,follow:state.follow,interacting:dragging});state.yaw=display.followYaw;pitch=display.pitch;tank.root.rotation.set(0,combat?.service==='naval'?0:display.idleYaw,0);
    if(tank.kind==='tank'){tank.turret.rotation.y=state.yaw;tank.gunPivot.rotation.x=pitch;}
    else{tank.rig.rotation.y=carrier||combat?.service==='naval'?0:state.yaw;tank.rig.rotation.x=tank.kind==='aircraft'?pitch:0;tank.rig.rotation.z=tank.kind==='aircraft'?-state.yaw*.1:0;}
    if(carrier){tank.root.rotation.set(0,0,0);const fleet=carrier.update(dt,{animated:state.autoRotate&&!dragging,reduced:reduce});state.carrierTime=fleet.time;host.dataset.carrierCinema='true';host.dataset.carrierTime=fleet.time.toFixed(3);host.dataset.carrierAircraft=String(fleet.aircraft);host.dataset.carrierAirborne=String(fleet.airborne);host.dataset.carrierShips=String(fleet.ships);host.dataset.carrierCarriers=String(fleet.carriers);host.dataset.carrierDestroyers=String(fleet.destroyers);host.dataset.carrierFrigates=String(fleet.frigates);host.dataset.carrierSupply=String(fleet.supply);host.dataset.carrierGroups=String(fleet.groups);host.dataset.carrierFighters=String(fleet.fighters);host.dataset.carrierAwacs=String(fleet.awacs);host.dataset.carrierParked=String(fleet.parked);host.dataset.carrierAircraftBatches=String(fleet.aircraftDrawBatches);host.dataset.carrierFlightPhases=fleet.phases.join(',');}else{host.dataset.carrierCinema='false';delete host.dataset.carrierTime;delete host.dataset.carrierShips;delete host.dataset.carrierAirborne;delete host.dataset.carrierAircraft;delete host.dataset.carrierFlightPhases;delete host.dataset.carrierShot;delete host.dataset.carrierShotLabel;for(const key of ['carrierCarriers','carrierDestroyers','carrierFrigates','carrierSupply','carrierGroups','carrierFighters','carrierAwacs','carrierParked','carrierAircraftBatches'])delete host.dataset[key];}
    tank.exhaust?.update(dt,state.exhaust&&state.progress===1&&!reduce,state.autoRotate&&!dragging);host.dataset.nativeExhaust=String(!!tank.exhaust?.group.visible);
    if(combat){const cg=combat.update(dt,{animated:state.autoRotate&&!dragging,reduced:reduce,complete:state.progress===1,solo:tank.kind==='aircraft'});host.dataset.fleetAircraft=String(combat.wing.length);state.combatTime=cg.time;state.combatDuration=cg.duration;state.combatPhase=cg.phase;state.combatMissiles=cg.missiles;host.dataset.combatService=combat.service;host.dataset.combatTime=cg.time.toFixed(3);host.dataset.combatPhase=cg.phase;host.dataset.combatMissiles=String(cg.missiles);}
    flightFrame=formation?.update(dt,{complete:state.progress===1,enabled:state.formation,animated:state.autoRotate,interacting:dragging,reduced:reduce,scale:state.modelScale,baseY:tank.baseDisplayY,camera,followYaw:display.followYaw,followPitch:pitch,cinematicTime:combat?.service==='air'?combat.time:undefined});
    if(combat?.service==='air'&&!flightFrame?.active)combat.sampleAt(combat.time,{reduced:reduce,solo:true});
    if(tank.kind==='aircraft'&&state.progress===1){if(state.autoRotate&&!dragging&&display.mode==='rotating')aircraftTime+=dt;cinemaBlend=reduce?1:THREE.MathUtils.damp(cinemaBlend,1,1.8,dt);}else{aircraftTime=0;cinemaBlend=0;}
    host.dataset.formationPhase=flightFrame?.phase??'solo';host.dataset.formationCount=String(flightFrame?.active?flightFrame.count:1);host.dataset.formationTime=(flightFrame?.time??0).toFixed(3);host.dataset.formationCameraFactor=(flightFrame?.cameraFactor??1).toFixed(3);host.dataset.formationEnabled=String(state.formation);
    host.dataset.idleYaw=display.idleYaw.toFixed(5);host.dataset.followYaw=display.followYaw.toFixed(5);host.dataset.followPitch=pitch.toFixed(5);host.dataset.presentationMode=display.mode;host.dataset.autoRotate=String(state.autoRotate);
    cameraFrame(dt);atmosphere.update(dt,camera);combat?.orientToCamera(camera);environment.setAngle(display.idleYaw+(tank.rig?.rotation.y??0));environment.update(dt,state.progress);renderer.info.reset();renderScene();
    frames++;fpsTime+=raw;if(fpsTime>1){state.fps=Math.round(frames/fpsTime);frames=0;fpsTime=0;host.dataset.triangles=String(modelTriangles);host.dataset.calls=String(renderer.info.render.calls);}
    if(uiTime>.12){uiTime=0;host.dataset.progress=state.progress.toFixed(3);host.dataset.yaw=state.yaw.toFixed(4);host.dataset.fps=String(state.fps);host.dataset.quality=state.quality;host.dataset.model=state.modelId;host.dataset.modelScale=String(state.modelScale);host.dataset.viewYaw=orbitYaw.toFixed(4);host.dataset.viewElevation=orbitElevation.toFixed(4);host.dataset.viewZoom=orbitZoom.toFixed(3);publish();}
  }
  function dispose(){
    if(disposed)return;disposed=true;window.removeEventListener('model-climate-changed',climateChanged);atmosphere.dispose();host.dataset.ready='false';host.dataset.renderingActive='false';cancelAnimationFrame(raf);observer?.disconnect();listeners.forEach(fn=>fn());formation?.dispose();combat?.dispose();carrier?.dispose();environment?.dispose();
    dragEnd();
    composer?.passes.forEach(p=>p.dispose?.());composer?.dispose();envTarget?.dispose();
    const textures=new Set(),mats=new Set();scene.traverse(o=>{o.geometry?.dispose();o.shadow?.dispose();if(o.isMesh||o.isPoints){const array=Array.isArray(o.material)?o.material:[o.material];array.forEach(m=>{if(m)mats.add(m);});}});
    mats.forEach(m=>{Object.values(m).forEach(v=>{if(v?.isTexture)textures.add(v);});m.dispose();});textures.forEach(t=>t.dispose());materials?.dispose();renderer?.dispose();renderer?.forceContextLoss();renderer?.domElement.remove();
  }
  const controller={
    replay(){if(combat&&skipsAssembly(getModel(state.modelId))){combat.replay();formation?.reset();state.progress=1;state.playing=false;state.autoRotate=!reduce;state.combatTime=0;state.combatShot=state.aircraftShot='auto';presentation.reset();tank.setProgress(1);publish();return;}combat?.replay();if(carrier){carrier.replay();state.carrierTime=0;state.carrierShot='auto';state.autoRotate=!reduce;publish();return;}aircraftTime=cinemaBlend=0;presentation.reset();formation?.reset();state.progress=0;state.playing=true;state.yaw=targetYaw=pitch=targetPitch=0;tank.setProgress(0);publish();},
    togglePlay(){if(combat&&skipsAssembly(getModel(state.modelId))){state.autoRotate=!state.autoRotate;publish();return;}if(carrier){state.autoRotate=!state.autoRotate;publish();return;}if(state.progress===1){this.replay();return;}state.playing=!state.playing;publish();},
    setProgress(value){if(combat&&skipsAssembly(getModel(state.modelId))){combat.seek(value);state.combatTime=combat.time;state.autoRotate=false;state.progress=1;tank.setProgress(1);publish();return;}if(carrier){carrier.seek(value);state.carrierTime=carrier.time;state.autoRotate=false;cameraFrame(10);publish();return;}aircraftTime=cinemaBlend=0;presentation.reset();formation?.reset();state.progress=THREE.MathUtils.clamp(value,0,1);state.playing=false;state.yaw=targetYaw=pitch=targetPitch=0;tank.setProgress(state.progress);publish();},
    setCombatShot(value){if(!combat)return;combat.setShot(value);state.combatShot=combat.shot;state.combatTime=combat.time;orbitYawTarget=orbitElevationTarget=0;orbitZoomTarget=1;publish();},
    setCarrierShot(value){if(!carrier)return;state.carrierShot=value==='auto'||CARRIER_SHOTS.some(s=>s.id===value)?value:'auto';carrier.setShot(state.carrierShot);orbitYawTarget=orbitElevationTarget=0;orbitZoomTarget=1;cameraFrame(10);publish();},
    setFollow(value){state.follow=value;if(!value)presentation.leave();publish();},
    setAutoRotate(value){state.autoRotate=!!value;publish();},
    setFormation(value){state.formation=!!value;formation?.reset();presentation.reset();publish();},
    setAircraftShot(value){state.aircraftShot=value==='auto'||AIR_COMBAT_SHOTS.some(s=>s.id===value)?value:'auto';combat?.setShot(state.aircraftShot);orbitYawTarget=orbitElevationTarget=0;orbitZoomTarget=1;publish();},
    setDepthOfField(value){state.depthOfField=!!value;if(value)ensureComposer();publish();},
    setExhaust(value){state.exhaust=!!value;publish();},
    setQuality:applyQuality,
    setFinish(value){materials.setFinish(value);tank.setFinish?.(value);state.finish=value;publish();},
    setExposure(value){state.exposure=value;renderer.toneMappingExposure=value*atmosphere.exposure;publish();},
    setPage(value){state.page=value;if(value==='home')requestAnimationFrame(()=>{if(!disposed)measure();});},
    setVisible(value){visible=value;host.dataset.renderingActive=String(value&&!getModelBudget().paused);last=performance.now();presentation.hold(last,1100);if(value){resize();if(!raf&&!disposed)raf=requestAnimationFrame(frame);}else{cancelAnimationFrame(raf);raf=0;}},
    setScale(value){state.modelScale=THREE.MathUtils.clamp(value,.7,2);applyScale();publish();},
    resetView(){orbitYawTarget=orbitElevationTarget=0;orbitZoomTarget=1;presentation.reset();},
    async setModel(value){
      const model=getModel(value),id=model.id;if(disposed)return;
      if(id===state.modelId){++swapToken;tank.root.visible=true;state.ready=true;publish();return;}
      const token=++swapToken;state.ready=false;publish();await new Promise(requestAnimationFrame);if(disposed||token!==swapToken)return;
      const old=tank;let next;
      try{
        const [prepared]=await Promise.all([prepareModel(id),prepareCarrierCinema(id)]);if(disposed||token!==swapToken){prepared?.dispose();return;}
        const complete=isChineseCarrier(id)||skipsAssembly(model);
        next=createModel(id,materials,prepared);next.setFinish?.(state.finish);next.setProgress(complete?1:0);old.root.visible=false;scene.add(next.root);
        modelPhase('compiling',state.modelId);await compileScene(renderer,scene,camera,{signal,timeoutMs:state.quality==='balanced'?750:5000,onFallback:()=>modelPhase('compile-fallback',state.modelId)});
        if(disposed||token!==swapToken){scene.remove(next.root);disposeAsset(next,materials);return;}
        formation?.dispose();combat?.dispose();combat=null;carrier?.dispose();carrier=null;lastCarrierCameraKey='';scene.remove(old.root);disposeAsset(old,materials);tank=next;aircraftTime=cinemaBlend=0;formation=createAircraftFormation(scene,tank);bokeh?.setSubject(tank.root);flightFrame=null;presentation.reset();
        state.modelId=id;state.formation=!reduce&&model.category==='航空';state.progress=reduce||complete?1:0;state.playing=!reduce&&!complete;state.combatTime=0;state.combatDuration=0;state.combatShot=state.aircraftShot='auto';state.carrierTime=0;state.carrierShot='auto';state.yaw=targetYaw=pitch=targetPitch=0;orbitYawTarget=orbitElevationTarget=0;orbitZoomTarget=1;scene.environmentIntensity=getService(getModel(state.modelId))==='ground'?(tank.kind==='tank'?.7:1):.6;applyScale();tank.setProgress(state.progress);carrier=createCarrierCinema(scene,tank,id);combat=createEquipmentCinema(scene,tank,model);state.combatDuration=combat?.duration??0;updateCount();updateEquipmentName();state.ready=true;measure();publish();
      }catch(error){if(next){scene.remove(next.root);disposeAsset(next,materials);}if(!disposed&&token===swapToken){old.root.visible=true;state.ready=true;publish();}throw error;}
    },
    dispose
  };
  let observer;
  try{
    if(signal?.aborted){disposed=true;return controller;}
    listen(window,'model-resources-suspended',dispose);
    renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=state.exposure;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.info.autoReset=false;host.appendChild(renderer.domElement);if(signal)listen(signal,'abort',dispose,{once:true});
    modelPhase('loading-model',state.modelId);const [prepared]=await Promise.all([prepareModel(state.modelId),prepareCarrierCinema(state.modelId)]);modelPhase('model-loaded',state.modelId);if(disposed||signal?.aborted){prepared?.dispose();dispose();return controller;}
    materials=createMaterials();tank=createModel(state.modelId,materials,prepared);formation=createAircraftFormation(scene,tank);updateCount();applyScale();scene.add(tank.root);environment=createEnvironment(scene,materials);applyScale();carrier=createCarrierCinema(scene,tank,state.modelId);combat=createEquipmentCinema(scene,tank,getModel(state.modelId));state.combatDuration=combat?.duration??0;updateEquipmentName();
    const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment();envTarget=pmrem.fromScene(room,.04);scene.environment=envTarget.texture;scene.environmentIntensity=getService(getModel(state.modelId))==='ground'?(tank.kind==='tank'?.7:1):.6;room.dispose();pmrem.dispose();

    applyQuality(state.quality);tank.setProgress(state.progress);focusX=layout.x;focusY=layout.y;camera.position.set(11.4,7.3,13.8);cameraFrame(10);environment.update(0,state.progress);
    modelPhase('compiling',state.modelId);await compileScene(renderer,scene,camera,{signal,timeoutMs:state.quality==='balanced'?750:5000,onFallback:()=>modelPhase('compile-fallback',state.modelId)});if(disposed||signal?.aborted){dispose();return controller;}renderScene();
    observer=new ResizeObserver(resize);observer.observe(host);listen(window,'pointerdown',dragStart,{passive:false});listen(window,'pointermove',dragMove,{passive:false});listen(window,'pointerup',dragEnd);listen(window,'pointercancel',dragEnd);listen(window,'blur',dragEnd);listen(window,'wheel',wheelView,{passive:false});listen(window,'pointermove',onPointer);listen(window,'pointerout',e=>{if(!e.relatedTarget)presentation.leave();});listen(motion,'change',()=>{reduce=motion.matches;if(reduce){state.autoRotate=false;state.follow=false;state.formation=false;state.exhaust=false;formation?.reset();state.progress=1;state.playing=false;tank.setProgress(1);presentation.hold(performance.now());publish();}});listen(document,'visibilitychange',()=>{last=performance.now();dragEnd();});listen(renderer.domElement,'webglcontextlost',e=>{e.preventDefault();state.ready=false;state.playing=false;publish();});
    if(signal)listen(signal,'abort',dispose,{once:true});state.ready=true;host.dataset.ready='true';modelPhase('ready',state.modelId);publish();last=performance.now();raf=requestAnimationFrame(frame);
    return controller;
  }catch(error){dispose();throw error;}
}











