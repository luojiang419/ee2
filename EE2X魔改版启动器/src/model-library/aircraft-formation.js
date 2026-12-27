import * as THREE from 'three';

const smooth=t=>t*t*t*(t*(t*6-15)+10);
const clamp=THREE.MathUtils.clamp;

/** 可独立采样的编队时间轴。入场保持位置/速度连续，成队后保持机间距。 */
export function sampleFormation(time,width,length){
  const joined=time>=8,phase=Math.max(0,time-8)*Math.PI*2/36,envelope=smooth(clamp((time-8)/3,0,1));
  const yaw=Math.sin(phase)*.3*envelope,pitch=Math.sin(phase*2)*.14*envelope,roll=-Math.sin(phase)*.55*envelope;
  const center=new THREE.Vector3(Math.sin(phase)*length*.2*envelope,Math.sin(phase*2)*length*.11*envelope,(1-Math.cos(phase))*length*.12*envelope);
  const members=[],memberExhaust=[];
  for(let i=0;i<4;i++){
    const side=i%2?-1:1,rank=i<2?1:2,delay=[.9,1.6,2.5,3.2][i],u=clamp((time-delay)/4.3,0,1),e=smooth(u);
    const slot=new THREE.Vector3(side*width*.98*rank,(i%2?.035:-.035)*length,-length*.96*rank);
    const start=new THREE.Vector3(side*width*(17+rank*2),length*(.42+rank*.1),-length*(3.5+rank*.4));
    const p1=new THREE.Vector3(side*width*(5+rank),length*.2,slot.z-length*2.1),p2=new THREE.Vector3(slot.x+side*width*.55,slot.y,slot.z-length*.8);
    const inv=1-e,position=start.clone().multiplyScalar(inv**3).addScaledVector(p1,3*inv*inv*e).addScaledVector(p2,3*inv*e*e).addScaledVector(slot,e**3);
    const derivative=p1.clone().sub(start).multiplyScalar(3*inv*inv).addScaledVector(p2.clone().sub(p1),6*inv*e).addScaledVector(slot.clone().sub(p2),3*e*e);
    const turn=clamp(Math.atan2(derivative.x,Math.max(.001,derivative.z)),-.65,.65)*(1-smooth(clamp((u-.55)/.45,0,1)));
    members.push({visible:time>=delay,progress:u,position,slot,entryYaw:turn,entryRoll:-turn*.4*Math.sin(Math.PI*u)});
  }
  return {phase:time<.9?'waiting':joined?'maneuvering':'joining',center,yaw,pitch,roll,members};
}

/** 按可用画幅拟合计划编队，入场中的画外飞机不参与取景，避免镜头追着僚机跑。 */
export function fitFormationView(points,view,width,height,screenHeight,minDistance=12){
  const bounds=new THREE.Box3().setFromPoints(points),center=bounds.getCenter(new THREE.Vector3()),direction=view.clone().normalize(),right=new THREE.Vector3().crossVectors(new THREE.Vector3(0,1,0),direction).normalize(),up=new THREE.Vector3().crossVectors(direction,right),relative=new THREE.Vector3();
  const tan=Math.tan(35*Math.PI/360),horizontal=tan*width/screenHeight,vertical=tan*height/screenHeight;
  let distance=minDistance;
  for(const p of points){relative.copy(p).sub(center);const depth=relative.dot(direction);distance=Math.max(distance,depth+Math.abs(relative.dot(right))*1.12/horizontal,depth+Math.abs(relative.dot(up))*1.12/vertical);}
  return {center,distance,radius:bounds.getSize(new THREE.Vector3()).length()*.5};
}

/** 僚机共享长机的几何、材质和贴图，只创建变换节点；关闭时不释放长机资源。 */
export function createAircraftFormation(scene,asset){
  if(asset.kind!=='aircraft'||!asset.rig)return null;
  const group=new THREE.Group();group.name='aircraft-formation-wingmen';group.visible=false;scene.add(group);
  const dimensions=asset.displayBounds.getSize(new THREE.Vector3()),width=Math.max(dimensions.x,dimensions.z*.55),length=Math.max(dimensions.z,dimensions.x*.7);
  const members=[],memberExhaust=[];
  for(let i=0;i<4;i++){
    const root=new THREE.Group(),rig=asset.rig.clone(true);root.name=`wingman-${i+1}`;root.visible=false;rig.rotation.set(0,0,0);rig.position.set(0,0,0);
    for(let j=0;j<rig.children.length;j++){const part=asset.parts[j];if(part){rig.children[j].position.copy(part.at??new THREE.Vector3());rig.children[j].quaternion.identity();}}
    rig.traverse(o=>{if(o.isMesh)o.castShadow=false;});root.add(rig);group.add(root);members.push(root);memberExhaust.push(rig.children.find(o=>o.userData.nativeExhaust));
  }
  let time=0,mix=0,heading=null,holdFor=0,disposed=false,activeLast=false;
  const framingPoints=Array.from({length:40},()=>new THREE.Vector3()),shapeCorners=[];
  for(const x of [asset.displayBounds.min.x,asset.displayBounds.max.x])for(const y of [asset.displayBounds.min.y,asset.displayBounds.max.y])for(const z of [asset.displayBounds.min.z,asset.displayBounds.max.z])shapeCorners.push(new THREE.Vector3(x,y,z));
  const center=new THREE.Vector3(),offset=new THREE.Vector3(),baseQuaternion=new THREE.Quaternion(),cameraQuaternion=new THREE.Quaternion(),memberQuaternion=new THREE.Quaternion(),euler=new THREE.Euler(0,0,0,'YXZ');
  const inactive={active:false,cameraFactor:1,targetOffset:new THREE.Vector3(),count:1,time:0,phase:'solo'};
  function reset(){time=mix=holdFor=0;heading=null;group.visible=false;members.forEach(m=>m.visible=false);activeLast=false;}
  function update(dt,{complete,enabled=true,animated=true,interacting=false,reduced=false,scale=1,baseY=.35,camera,followYaw=0,followPitch=0,cinematicTime}){
    if(disposed)return inactive;
    const active=complete&&enabled&&!reduced;
    if(!active){if(activeLast)reset();asset.root.position.set(0,baseY,0);group.visible=false;return inactive;}
    activeLast=true;group.visible=true;
    if(heading===null)heading=cinematicTime!==undefined?.65:Math.atan2(camera.position.x,camera.position.z);
    if(interacting)holdFor=2.8;else holdFor=Math.max(0,holdFor-dt);
    if(cinematicTime!==undefined)time=cinematicTime;else if(animated&&!interacting&&holdFor===0)time+=dt;
    if(animated&&!interacting&&holdFor===0)mix=THREE.MathUtils.damp(mix,1,.95,dt);
    const state=sampleFormation(time,width,length),headingBlend=cinematicTime!==undefined?1:smooth(clamp(time/3.6,0,1));
    const yaw=heading*headingBlend+state.yaw+followYaw*.65,pitch=state.pitch+followPitch*.6;
    cameraQuaternion.setFromEuler(euler.set(state.pitch,heading*headingBlend+state.yaw,state.roll,'YXZ'));
    baseQuaternion.setFromEuler(euler.set(pitch,yaw,state.roll,'YXZ'));
    center.copy(state.center).multiplyScalar(scale);center.y+=baseY;
    asset.root.position.copy(center);asset.root.quaternion.copy(baseQuaternion);asset.rig.rotation.set(0,0,0);
    let count=1;
    for(let i=0;i<members.length;i++){
      const pose=state.members[i],root=members[i];root.visible=pose.visible;if(memberExhaust[i])memberExhaust[i].visible=!!asset.exhaust?.group.visible;if(!pose.visible)continue;count++;
      offset.copy(pose.position).multiplyScalar(scale).applyQuaternion(baseQuaternion);root.position.copy(center).add(offset);root.scale.setScalar(scale);
      memberQuaternion.setFromEuler(euler.set(0,pose.entryYaw,pose.entryRoll,'YXZ'));root.quaternion.copy(baseQuaternion).multiply(memberQuaternion);
    }
    const slots=[new THREE.Vector3(),...state.members.map(m=>m.slot)];let at=0;
    for(const slot of slots)for(const corner of shapeCorners)framingPoints[at++].copy(corner).add(slot).multiplyScalar(scale).applyQuaternion(baseQuaternion).add(center);
    // 拉开镜头并跟踪编队中部，保持五架飞机的完整轮廓。
    const targetOffset=new THREE.Vector3(0,0,-length*.82*scale*mix).applyQuaternion(baseQuaternion).addScaledVector(state.center,scale);
    return {active:true,cameraFactor:1+2.0*mix,mix,framingPoints,targetOffset,count,time,phase:state.phase,wingmen:members,cameraQuaternion};
  }
  return {group,update,reset,dispose(){if(disposed)return;disposed=true;scene.remove(group);group.clear();members.length=0;}};
}

