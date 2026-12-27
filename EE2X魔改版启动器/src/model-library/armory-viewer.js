import {renderPixelRatio} from './render-quality.js';
import {startBudgetLoop} from './budget-loop.js';
import {compileScene} from './compile-scene.js';
import {assertModelBudget,getModelBudget} from '../lib/model-resource-budget';
import {createFrameBudget} from './frame-budget.js';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {acquireArmoryStage,releaseArmoryStage} from './armory-stage.js';
export {releaseArmoryStage} from './armory-stage.js';
import {WATER_LEVEL} from './service-environment.js';
import {measureHull,hullDraft} from './model-waterline.js';

function decode(text,Type=Float32Array){const raw=atob(text),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return new Type(bytes.buffer);}
const vector=v=>Array.isArray(v)?v:[v];
function sample(group,time){
  if(!group?.keys?.length)return null;const keys=group.keys;
  if(keys.length===1||time<=keys[0].t)return keys[0].v;
  if(time>=keys.at(-1).t)return keys.at(-1).v;
  let i=0;while(i+1<keys.length&&keys[i+1].t<=time)i++;
  const a=keys[i],b=keys[i+1],t=(time-a.t)/Math.max(.000001,b.t-a.t),av=vector(a.v),bv=vector(b.v);
  if(group.mode===5)return a.v;
  let values;
  if(group.mode===2&&a.out!==undefined&&b.in!==undefined){const out=vector(a.out),incoming=vector(b.in),t2=t*t,t3=t2*t;values=av.map((v,j)=>(2*t3-3*t2+1)*v+(t3-2*t2+t)*(out[j]??0)+(-2*t3+3*t2)*bv[j]+(t3-t2)*(incoming[j]??0));}
  else values=av.map((v,j)=>THREE.MathUtils.lerp(v,bv[j],t));
  return Array.isArray(a.v)?values:values[0];
}
function quaternion(group,time,out){
  const keys=group.keys;if(keys.length===1||time<=keys[0].t)return out.fromArray(keys[0].v).normalize();if(time>=keys.at(-1).t)return out.fromArray(keys.at(-1).v).normalize();
  let i=0;while(i+1<keys.length&&keys[i+1].t<=time)i++;const a=keys[i],b=keys[i+1],t=(time-a.t)/Math.max(.000001,b.t-a.t);
  return out.fromArray(a.v).normalize().slerp(new THREE.Quaternion().fromArray(b.v).normalize(),t);
}

export async function createArmoryViewer(canvas,bundle,{signal,theme,service='ground',autoRotate=true,onState=()=>{},onTiming=()=>{}}={}){
  assertModelBudget();
  if(signal?.aborted)throw new DOMException('已休眠','AbortError');
  const started=performance.now(),stage=acquireArmoryStage(canvas),renderer=stage.renderer;canvas.dataset.nativeReady='false';
  onTiming('stage',performance.now()-started);
  const subjectViewport=canvas.parentElement,previewFrame=canvas.closest('.armory-stage-viewport');
  const environment=stage.environment,scene=environment.scene,camera=new THREE.PerspectiveCamera(35,1,.05,100),controls=new OrbitControls(camera,subjectViewport);
  environment.turntable.rotation.y=0;environment.setService(service,theme?.epoch);canvas.dataset.serviceEnvironment=service;canvas.dataset.harborEra=service==='naval'?(theme?.epoch<=6?'ancient':theme?.epoch<=10?'sail':'industrial'):'';
  async function applyTheme(value){if(value&&await environment.setTheme(value)&&!disposed){environment.setService(service,value.epoch);canvas.dataset.harborEra=service==='naval'?(value.epoch<=6?'ancient':value.epoch<=10?'sail':'industrial'):'';canvas.dataset.nativeUiTheme=value.id;canvas.dataset.platformTop=value.topTexture;canvas.dataset.platformSide=value.sideTexture;}}
  controls.enableDamping=true;controls.enablePan=false;controls.minDistance=5;controls.maxDistance=35;controls.maxPolarAngle=Math.PI*.48;controls.minPolarAngle=.12;
  const key=scene.children.find(o=>o.isDirectionalLight);if(key){key.castShadow=true;key.shadow.mapSize.set(1024,1024);Object.assign(key.shadow.camera,{left:-8,right:8,top:10,bottom:-5,near:.5,far:40});key.shadow.bias=-.0005;}
  scene.traverse(o=>{if(o.isMesh)o.receiveShadow=true;});
  const root=new THREE.Group(),axis=new THREE.Group();axis.rotation.x=-Math.PI/2;root.add(axis);environment.turntable.add(root);
  const nodes=[],base=[],skins=[],materials=new Set(),geometries=new Set(),textures=new Map(),loader=new THREE.TextureLoader(),euler=new THREE.Euler();
  let disposed=false,frameLoop=null,observer,clip=null,animationTime=0,paused=false,loop=true,speed=1,last=performance.now(),updateTime=0,height=2,interacting=false,rotateAfter=0;
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  if(motion.matches)autoRotate=false;
  let interactionStart=()=>{},interactionEnd=()=>{},motionChange=()=>{};
  function dispose({retainStage=false}={}){if(disposed)return;disposed=true;frameLoop?.dispose();observer?.disconnect();controls.removeEventListener('start',interactionStart);controls.removeEventListener('end',interactionEnd);motion.removeEventListener('change',motionChange);controls.dispose();environment.turntable.remove(root);materials.forEach(m=>m.dispose());geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());signal?.removeEventListener('abort',cancel);if(stage.cleanup===cleanup)stage.cleanup=null;if(!retainStage)releaseArmoryStage(canvas);}
  const cleanup=()=>dispose({retainStage:true}),cancel=cleanup;stage.cleanup=cleanup;
  signal?.addEventListener('abort',cancel,{once:true});
  try{
    await applyTheme(theme);if(disposed||signal?.aborted){dispose();throw new DOMException('已休眠','AbortError');}
    for(const [name,t] of Object.entries(bundle.textures)){const texture=await loader.loadAsync(t.image);if(disposed||signal?.aborted){texture.dispose();dispose();throw new DOMException('已关闭','AbortError');}texture.colorSpace=THREE.SRGBColorSpace;texture.flipY=false;texture.anisotropy=8;textures.set(name,texture);if(disposed||signal?.aborted){dispose();throw new DOMException('已关闭','AbortError');}}
    bundle.nodes.forEach((node,i)=>{
      let object;
      if(node.mesh){const source=node.mesh,geometry=new THREE.BufferGeometry();geometries.add(geometry);const position=decode(source.position);geometry.setAttribute('position',new THREE.BufferAttribute(position.slice(),3));geometry.setIndex(new THREE.BufferAttribute(decode(source.index,Uint32Array),1));if(source.normal)geometry.setAttribute('normal',new THREE.BufferAttribute(decode(source.normal).slice(),3));else geometry.computeVertexNormals();if(source.uv)geometry.setAttribute('uv',new THREE.BufferAttribute(decode(source.uv),2));
        const m=source.material,material=new THREE.MeshStandardMaterial({color:new THREE.Color(...m.color),map:textures.get(m.texture)??null,metalness:.18,roughness:.72,side:m.alphaTest?THREE.DoubleSide:THREE.FrontSide,alphaTest:m.alphaTest ? .32 : 0,transparent:m.alpha<.98,opacity:m.alpha});materials.add(material);object=new THREE.Mesh(geometry,material);const depth=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,map:material.map,alphaTest:material.alphaTest});materials.add(depth);object.customDepthMaterial=depth;object.castShadow=true;object.receiveShadow=true;object.frustumCulled=false;
        if(source.skin)skins.push({mesh:object,position,normal:geometry.attributes.normal.array.slice(),skin:source.skin,bones:source.skin.bones.map(b=>({...b,indices:decode(b.indices,Uint32Array),weights:decode(b.weights),offset:new THREE.Matrix4().fromArray(b.offset)})),offset:new THREE.Matrix4().fromArray(source.skin.offset)});
      }else object=new THREE.Group();
      object.name=node.name;object.visible=node.visible;object.matrix.fromArray(node.matrix);object.matrix.decompose(object.position,object.quaternion,object.scale);base.push({p:object.position.clone(),q:object.quaternion.clone(),s:object.scale.clone(),visible:node.visible});nodes.push(object);
    });
    bundle.nodes.forEach((node,i)=>(node.parent>=0?nodes[node.parent]:axis).add(nodes[i]));
    const transform=new THREE.Matrix4(),inverse=new THREE.Matrix4(),normalMatrix=new THREE.Matrix3(),v=new THREE.Vector3(),n=new THREE.Vector3();
    function skin(){root.updateMatrixWorld(true);for(const item of skins){const result=item.mesh.geometry.attributes.position.array,normal=item.mesh.geometry.attributes.normal.array,weights=item.weights??(item.weights=new Float32Array(result.length/3));weights.fill(0);result.fill(0);normal.fill(0);inverse.copy(nodes[item.skin.root].matrixWorld).invert();
      for(const bone of item.bones){transform.copy(item.offset).multiply(inverse).multiply(nodes[bone.node].matrixWorld).multiply(bone.offset);normalMatrix.getNormalMatrix(transform);for(let i=0;i<bone.indices.length;i++){const index=bone.indices[i],at=index*3,w=bone.weights[i];v.fromArray(item.position,at).applyMatrix4(transform);n.fromArray(item.normal,at).applyMatrix3(normalMatrix);result[at]+=v.x*w;result[at+1]+=v.y*w;result[at+2]+=v.z*w;normal[at]+=n.x*w;normal[at+1]+=n.y*w;normal[at+2]+=n.z*w;weights[index]+=w;}}
      for(let i=0;i<weights.length;i++){const at=i*3;if(weights[i]<.0001){result.set(item.position.subarray(at,at+3),at);normal.set(item.normal.subarray(at,at+3),at);}else if(Math.abs(weights[i]-1)>.0001){result[at]/=weights[i];result[at+1]/=weights[i];result[at+2]/=weights[i];}n.fromArray(normal,at).normalize().toArray(normal,at);}item.mesh.geometry.attributes.position.needsUpdate=true;item.mesh.geometry.attributes.normal.needsUpdate=true;
    }}
    function pose(t){
      if(clip){for(const track of clip.tracks){for(const id of track.nodes){const node=nodes[id];if(track.position){const value=sample(track.position,t);if(value)node.position.fromArray(value);}if(track.quaternion)quaternion(track.quaternion,t,node.quaternion);else if(track.euler){euler.setFromQuaternion(base[id].q,'ZYX');['x','y','z'].forEach((axis,i)=>{const value=sample(track.euler[i],t);if(value!==null)euler[axis]=value;});node.quaternion.setFromEuler(euler);}if(track.scale){const value=sample(track.scale,t);if(value!==null)node.scale.setScalar(value);}}}
        for(const event of clip.events)if(event.time<=t)bundle.nodes.forEach((data,i)=>{if(data.name.toLowerCase()===event.node.toLowerCase())nodes[i].visible=event.type==='SHOW_NODE';});
      }skin();
    }
    function publish(){canvas.dataset.nativeAction=clip?.id??'none';canvas.dataset.nativeAnimationTime=animationTime.toFixed(3);canvas.dataset.nativeAnimationSpeed=String(speed);canvas.dataset.nativeAnimationLoop=String(loop);canvas.dataset.nativeTracks=String(clip?.tracks.length??0);canvas.dataset.nativeSkinMeshes=String(skins.length);canvas.dataset.nativeTriangles=String(bundle.triangles);canvas.dataset.nativeModel=bundle.model;canvas.dataset.animationPaused=String(paused);canvas.dataset.nativeAutoRotate=String(autoRotate);canvas.dataset.nativeTurntableAngle=environment.turntable.rotation.y.toFixed(5);canvas.dataset.nativeRotationSuspended=String(interacting||performance.now()<rotateAfter);let hash=2166136261;for(const node of nodes){for(const x of [...node.position.toArray(),...node.quaternion.toArray()])hash=Math.imul(hash^Math.round(x*100000),16777619);}canvas.dataset.nativePose=String(hash>>>0);onState({action:clip?.id??'',paused,loop,speed,autoRotate,time:animationTime,actions:bundle.actions.length});}
    function action(id){clip=bundle.actions.find(a=>a.id===id)??null;animationTime=clip?.poseOnly?clip.duration:0;paused=!!clip?.poseOnly;nodes.forEach((node,i)=>{node.position.copy(base[i].p);node.quaternion.copy(base[i].q);node.scale.copy(base[i].s);node.visible=base[i].visible;});pose(animationTime);publish();}
    interactionStart=()=>{interacting=true;publish();};
    interactionEnd=()=>{interacting=false;rotateAfter=performance.now()+3500;publish();};
    motionChange=()=>{if(motion.matches){autoRotate=false;publish();}};
    controls.addEventListener('start',interactionStart);controls.addEventListener('end',interactionEnd);motion.addEventListener('change',motionChange);
    const attack=a=>/^(?:Capture)?Attack\d*$/i.test(a.state??''),walk=a=>/^(?:Unpacked)?Walk\d*$/i.test(a.state??'');
    const attacks=bundle.actions.filter(attack).sort((a,b)=>Number(/^Capture/i.test(a.state))-Number(/^Capture/i.test(b.state)));
    action(attacks.find(a=>!a.poseOnly)?.id??attacks[0]?.id
      ??bundle.actions.find(a=>walk(a)&&!a.poseOnly)?.id??bundle.actions.find(walk)?.id
      ??bundle.actions.find(a=>a.state==='Idle'&&!a.poseOnly)?.id??bundle.actions.find(a=>!a.poseOnly)?.id??bundle.actions[0]?.id);
    root.updateMatrixWorld(true);for(const item of skins){item.mesh.geometry.computeBoundingBox();item.mesh.geometry.computeBoundingSphere();}
    const bounds=new THREE.Box3(),meshBounds=new THREE.Box3();root.updateMatrixWorld(true);root.traverseVisible(o=>{if(o.isMesh&&o.material.opacity>.01){o.geometry.computeBoundingBox();meshBounds.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);bounds.union(meshBounds);}});if(bounds.isEmpty())bounds.setFromObject(root);
    const size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),targetSize=size.y<Math.max(size.x,size.z)*.6?10.4:6.8,scale=targetSize/Math.max(size.x,size.y,size.z,.01);
    const hull=measureHull(root)??bounds,hullSize=hull.getSize(new THREE.Vector3());
    const draft=service==='naval'?(hull.min.y-bounds.min.y+hullDraft(hull,bundle.model))*scale:0,baseY=service==='naval'?WATER_LEVEL-draft:.32;
    environment.setHull(hullSize.x*scale,hullSize.z*scale);canvas.dataset.hullBottom=String((hull.min.y-bounds.min.y)*scale+baseY);canvas.dataset.hullDraft=String(hullDraft(hull,bundle.model)*scale);
    root.scale.setScalar(scale);root.position.set(-center.x*scale,baseY-bounds.min.y*scale,-center.z*scale);height=size.y*scale;
    canvas.dataset.waterLevel=service==='naval'?String(WATER_LEVEL):'';canvas.dataset.modelDraft=String(draft);canvas.dataset.platformVisible=String(service==='ground');
    // 场景铺满预览框；以右侧交互区取景，再向左/上延展投影，让属性后方也是同一场景。
    const modelRadius=Math.hypot(size.x,size.y,size.z)*scale*.5+height*.03;
    let fitDistance=0;
    function resize(){if(disposed)return;const r=subjectViewport.getBoundingClientRect(),frame=previewFrame?.getBoundingClientRect(),width=Math.max(1,previewFrame?.clientWidth??r.width),viewHeight=Math.max(1,previewFrame?.clientHeight??r.height),left=frame?r.left-frame.left-previewFrame.clientLeft:0,top=frame?r.top-frame.top-previewFrame.clientTop:0;
      Object.assign(canvas.style,{left:`${-left}px`,top:`${-top}px`,right:'auto',bottom:'auto',width:`${width}px`,height:`${viewHeight}px`});
      renderer.setPixelRatio(renderPixelRatio('high',devicePixelRatio,getModelBudget().maxDpr));renderer.setSize(width,viewHeight,false);camera.setViewOffset(Math.max(1,r.width),Math.max(1,r.height),-left,-top,width,viewHeight);
      const vertical=THREE.MathUtils.degToRad(camera.fov),horizontal=2*Math.atan(Math.tan(vertical/2)*camera.aspect);
      const direction=fitDistance?camera.position.clone().sub(controls.target).normalize():new THREE.Vector3(service==='naval'?10:12,Math.max(service==='naval'?4.2:6,height*.75),service==='naval'?9:14).normalize(),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),direction).normalize(),up=new THREE.Vector3().crossVectors(direction,right).normalize();
      let required=0;for(let angle=0;angle<16;angle++)for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5]){const point=new THREE.Vector3(size.x*scale*x,height*y,size.z*scale*z).applyAxisAngle(new THREE.Vector3(0,1,0),angle*Math.PI/8);point.y+=height*.03;const depth=point.dot(direction);required=Math.max(required,depth+Math.abs(point.dot(up))/Math.tan(vertical/2),depth+Math.abs(point.dot(right))/Math.tan(horizontal/2));}
      const next=Math.max(5,required*1.12);
      if(fitDistance>0)camera.position.sub(controls.target).multiplyScalar(next/fitDistance).add(controls.target);fitDistance=next;
      controls.minDistance=Math.max(2,modelRadius*1.2);controls.maxDistance=Math.max(35,fitDistance*3);camera.far=Math.max(100,fitDistance*5+modelRadius*2);camera.updateProjectionMatrix();controls.update();
      canvas.dataset.nativeFitDistance=fitDistance.toFixed(3);canvas.dataset.nativeModelRadius=modelRadius.toFixed(3);canvas.dataset.nativeCameraDistance=camera.position.distanceTo(controls.target).toFixed(3);canvas.dataset.nativeViewportAspect=camera.aspect.toFixed(4);
      canvas.dataset.nativeSubjectViewport=JSON.stringify({x:left,y:top,width:r.width,height:r.height});
    }
    function resetView(){controls.target.set(0,baseY+height*.47,0);const direction=new THREE.Vector3(service==='naval'?10:12,Math.max(service==='naval'?4.2:6,height*.75),service==='naval'?9:14).normalize();camera.position.copy(controls.target).addScaledVector(direction,fitDistance);camera.lookAt(controls.target);controls.update();}
    resize();resetView();observer=new ResizeObserver(resize);observer.observe(subjectViewport);if(previewFrame)observer.observe(previewFrame);const compileStarted=performance.now();await compileScene(renderer,scene,camera,{signal,timeoutMs:750});canvas.dataset.shaderWaitMs=(performance.now()-compileStarted).toFixed(2);onTiming('shaders',performance.now()-compileStarted);if(disposed||signal?.aborted){dispose();throw new DOMException('已关闭','AbortError');}signal?.addEventListener('abort',cancel,{once:true});renderer.render(scene,camera);canvas.dataset.nativeReady='true';canvas.dataset.gpuGeometries=String(renderer.info.memory.geometries);canvas.dataset.gpuTextures=String(renderer.info.memory.textures);canvas.dataset.stagePrepareMs=(performance.now()-started).toFixed(2);
    const frameAllowed=createFrameBudget();
    function frame(now){if(disposed)return;const budget=getModelBudget();if(document.hidden||budget.paused||budget.suspended||!frameAllowed(now,budget.maxFps))return;const dt=Math.min(.1,(now-last)/1000);last=now;controls.update();environment.update(dt);if(autoRotate&&!interacting&&now>=rotateAfter)environment.turntable.rotation.y=(environment.turntable.rotation.y+dt*.08)%(Math.PI*2);if(clip&&!paused){const next=animationTime+dt*speed;if(loop&&!clip.poseOnly)animationTime=next%clip.duration;else{animationTime=Math.min(next,clip.duration);if(animationTime===clip.duration)paused=true;}pose(animationTime);}environment.setAngle(environment.turntable.rotation.y);renderer.render(scene,camera);if((updateTime+=dt)>.15){updateTime=0;publish();}}
    frameLoop=startBudgetLoop(frame,()=>{last=performance.now();});
    return {setAutoRotate(value){autoRotate=!!value;if(autoRotate)rotateAfter=0;publish();},setTheme(value){applyTheme(value).catch(error=>{if(!disposed&&error.name!=='AbortError')canvas.dataset.platformError='展台纹理加载失败';});},setAction:action,setPaused(value){paused=value;if(!value&&clip&&animationTime>=clip.duration)animationTime=0;publish();},setLoop(value){loop=value;publish();},setSpeed(value){speed=value;publish();},resetView,dispose};
  }catch(error){dispose({retainStage:true});throw error;}
}



