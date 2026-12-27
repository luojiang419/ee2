import * as THREE from 'three';
import {aircraftCinemaFrame} from './aircraft-cinema.js';
import {sampleFormation} from './aircraft-formation.js';
import {fitFormationView} from './aircraft-formation.js';
import {isChineseCarrier} from './carrier-timeline.js';
import {hullDraft} from './model-waterline.js';
import {createCarrierAirWing} from './carrier-aircraft-instances.js';
import {FLIGHT_GROUP_SIZE,FLIGHT_GROUP_COUNT} from './carrier-fleet-layout.js';
import {sampleFleetJet,flightFormationName} from './fleet-flight.js';
import {calibrateDeck} from './carrier-cinema.js';
import {createOpenOcean} from './open-ocean.js';

export const AIR_COMBAT_SHOTS=[
  {id:'hero',label:'云端掠飞',start:0,end:10},
  {id:'wing',label:'侧倾机动',start:10,end:20},
  {id:'belly',label:'机腹投放与点火',start:20,end:30},
  {id:'missile',label:'导弹追踪',start:30,end:38},
  {id:'engine',label:'发射后爬升脱离',start:38,end:50},
  {id:'nose',label:'迎面巡航',start:50,end:60}
];
export const NAVAL_COMBAT_SHOTS=[
  {id:'fleet',label:'舰队全景',start:0,end:15},
  {id:'flank',label:'侧舷伴航',start:15,end:30},
  {id:'astern',label:'舰尾跟航',start:30,end:45}
];
const FLEET_CAMERA_SHOTS=[
  {id:'launch',label:'首架离舰',start:0,end:9},
  {id:'carrier',label:'旗舰侧舷',start:9,end:17},
  {id:'escort',label:'护航舰伴航',start:17,end:24},
  {id:'fleet',label:'舰队全景',start:24,end:32},
  {id:'airgroup',label:'舰载机编队',start:32,end:40},
  {id:'overhead',label:'舰队俯瞰',start:40,end:45},
  {id:'carrier',label:'旗舰巡览',start:45,end:55},
  {id:'airgroup',label:'舰载机编队',start:55,end:64},
  {id:'escort',label:'护航舰伴航',start:64,end:74},
  {id:'submarine',label:'潜艇水线跟拍',start:74,end:81},
  {id:'fleet',label:'舰队全景',start:81,end:90}
];
export const fleetCameraOptions=FLEET_CAMERA_SHOTS.filter((shot,i,shots)=>shots.findIndex(s=>s.id===shot.id)===i);
// 各段的方位角、仰角与取景距离按起止帧插值。方位相对舰艏，角度单位为度。
const fleetMoves={
  launch:[128,108,25,16,1,.92],
  carrier:[-115,-70,12,17,1.12,1],
  escort:[35,60,21,12,1.15,1.02],
  fleet:[-32,-65,31,44,1.04,1.18],
  airgroup:[112,139,12,24,1.14,1.03],
  overhead:[-155,-134,66,76,1.08,1.17],
  submarine:[-104,-79,10,13,1.16,1.02]
};
export const TANK_CG_SHOTS=[
  {id:'hero',label:'车间低机位',start:0,end:10},
  {id:'tracks',label:'履带与轮组',start:10,end:20},
  {id:'turret',label:'炮塔与炮管',start:20,end:30},
  {id:'rear',label:'动力舱巡览',start:30,end:40},
  {id:'overview',label:'装配成品全景',start:40,end:48}
];
export const combatService=meta=>meta?.category==='航空'||['aircraft','fighter','uav'].includes(meta?.kind)?'air':(!isChineseCarrier(meta?.id)&&(meta?.category==='海军'||meta?.kind==='naval'||['type055','ticonderoga'].includes(meta?.id)))?'naval':meta?.id==='leopard2a6'?'tank':null;
export const skipsAssembly=meta=>['air','naval'].includes(combatService(meta));
const clamp=THREE.MathUtils.clamp,up=new THREE.Vector3(0,1,0),forward=new THREE.Vector3(0,0,1);
export function combatShots(service){return service==='air'?AIR_COMBAT_SHOTS:service==='naval'?NAVAL_COMBAT_SHOTS:TANK_CG_SHOTS;}
export function sampleCombatShot(service,time,selection='auto'){
  const shots=combatShots(service),duration=shots.at(-1).end,t=((time%duration)+duration)%duration;
  return selection==='auto'?(shots.find(s=>t>=s.start&&t<s.end)??shots[0]):(shots.find(s=>s.id===selection)??shots[0]);
}

/** 绝对时间导弹轨迹；飞机先投放再点火，舰艇先垂直升空再转向。 */
export function sampleMissile(service,age,origin,length,side=1){
  const active=age>=0&&age<12,t=Math.max(0,age),position=origin.clone(),tangent=new THREE.Vector3();
  if(service==='naval'){
    const turn=Math.max(0,t-1.45);
    position.add(new THREE.Vector3(side*length*.11*turn*turn,length*(.3*t+.13*t*t),length*.12*turn*turn));
    tangent.set(side*length*.22*turn,length*(.3+.26*t),length*.24*turn);
  }else{
    const burn=Math.max(0,t-.52);
    position.add(new THREE.Vector3(side*length*.018*burn*burn,-length*.09*Math.min(t,.65)+length*.012*burn*burn,length*(.06*t+.19*burn*burn)));
    tangent.set(side*length*.036*burn,t<.52?-length*.09:length*.024*burn,length*(.06+.38*burn));
  }
  return {active,position,tangent:tangent.normalize(),ignited:service==='naval'||t>=.52};
}

function flightTransform(time,dimensions,scale,baseY){
  const width=Math.max(dimensions.x,dimensions.z*.55),length=Math.max(dimensions.z,dimensions.x*.7),pose=sampleFormation(time,width,length);
  return new THREE.Matrix4().compose(pose.center.clone().multiplyScalar(scale).add(new THREE.Vector3(0,baseY,0)),new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.pitch,.65+pose.yaw,pose.roll,'YXZ')),new THREE.Vector3(scale,scale,scale));
}

/** 本模块只拥有CG布景与特效，绝不释放游戏机体或共享编队资源。 */
export function createEquipmentCinema(scene,asset,meta){
  const service=combatService(meta);if(!service)return null;
  const root=new THREE.Group();root.name='equipment-combat-cinema';scene.add(root);
  const bounds=asset.displayBounds,dimensions=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),length=Math.max(dimensions.z,dimensions.x*.7),shots=asset.aircraft?FLEET_CAMERA_SHOTS:combatShots(service),duration=shots.at(-1).end;
  const ocean=service==='naval'?createOpenOcean(scene.userData.skyUniforms):null;if(ocean)root.add(ocean.mesh);
  const escorts=[];
  if(ocean){
    for(const [i,member] of (asset.escorts??[{ship:asset,size:1},{ship:asset,size:1}]).entries()){
      const escort=member.ship.rig.clone(true),box=member.ship.displayBounds;
      const dims=box.getSize(new THREE.Vector3()),hull=member.ship.hullBounds??box;
      escort.name='fleet-escort-'+(i+1);
      escort.userData.fleet={box,dims,ratio:member.size*length/Math.max(dims.z,dims.x*.7),waterline:hull.min.y+hullDraft(hull,meta.fleet?.[i+1]?.name.includes('潜艇')?'潜艇':member.ship.modelName)};
      root.add(escort);escorts.push(escort);
    }
  }
  const aircraftSpan=asset.aircraft?.displayBounds.getSize(new THREE.Vector3()).length();
  const wing=asset.aircraft?Array.from({length:FLIGHT_GROUP_COUNT*FLIGHT_GROUP_SIZE},()=>new THREE.Object3D()):[];
  const airWing=asset.aircraft?createCarrierAirWing(root,asset.aircraft,wing.length):null;
  const deckRatio=length/11.3;
  const deck=wing.length?calibrateDeck(asset,deckRatio):null;
  const lane=Math.min(.040,dimensions.x/length*.20);
  const jetScale=Math.min(.094,lane*2.1)/aircraftSpan;
  const ownedGeometry=new Set(),ownedMaterials=new Set();
  function mesh(geometry,material,parent=root){ownedGeometry.add(geometry);ownedMaterials.add(material);const node=new THREE.Mesh(geometry,material);node.userData.cgTransparent=material.transparent&&!material.depthWrite;parent.add(node);return node;}
  const bodyMaterial=new THREE.MeshStandardMaterial({color:0xdce1db,roughness:.42,metalness:.48}),noseMaterial=new THREE.MeshStandardMaterial({color:0x323c42,roughness:.38,metalness:.5});
  const flameMaterial=new THREE.MeshBasicMaterial({color:0xffbd65,transparent:true,opacity:.93,blending:THREE.AdditiveBlending,depthWrite:false}),coreMaterial=new THREE.MeshBasicMaterial({color:0xfff1c4,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false});
  const bodyGeometry=new THREE.CylinderGeometry(length*.009,length*.012,length*.2,10),noseGeometry=new THREE.ConeGeometry(length*.01,length*.055,10),finGeometry=new THREE.BoxGeometry(length*.055,length*.045,length*.004),flameGeometry=new THREE.ConeGeometry(length*.03,length*.3,10),coreGeometry=new THREE.ConeGeometry(length*.014,length*.19,8);
  for(const geometry of [bodyGeometry,noseGeometry,finGeometry,flameGeometry,coreGeometry])ownedGeometry.add(geometry);
  for(const material of [bodyMaterial,noseMaterial,flameMaterial,coreMaterial])ownedMaterials.add(material);
  const specs=service==='air'?[22,24.1,26.2,28.3]:[];
  const launches=specs.map((start,i)=>{
    const side=i%2?-1:1,bomber=meta.id==='tu160'||/bomber|轰炸/i.test(meta.name??'');
    const local=new THREE.Vector3(center.x+(bomber?side*dimensions.x*.045:side*dimensions.x*.25),bounds.min.y-length*.025,center.z+(bomber?-.015:.01)*length);
    const group=new THREE.Group();group.name='cg-missile';root.add(group);
    mesh(bodyGeometry,bodyMaterial,group);const nose=mesh(noseGeometry,noseMaterial,group);nose.position.y=length*.127;
    for(let n=0;n<2;n++){const fin=mesh(finGeometry,bodyMaterial,group);fin.position.y=-length*.065;fin.rotation.y=n*Math.PI*.5;}
    const flame=mesh(flameGeometry,flameMaterial,group);flame.rotation.z=Math.PI;flame.position.y=-length*.22;
    const core=mesh(coreGeometry,coreMaterial,group);core.rotation.z=Math.PI;core.position.y=-length*.17;
    const pixels=new Uint8Array(64*64*4);
    for(let y=0;y<64;y++)for(let x=0;x<64;x++){const dx=(x-31.5)/31.5,dy=(y-31.5)/31.5,r=Math.hypot(dx,dy),p=(y*64+x)*4,noise=.85+.15*Math.sin(x*.53+Math.sin(y*.7)*2);pixels[p]=pixels[p+1]=pixels[p+2]=255;pixels[p+3]=Math.round(255*Math.max(0,1-r*r)**2*noise);}
    const smokeTexture=new THREE.DataTexture(pixels,64,64);smokeTexture.magFilter=smokeTexture.minFilter=THREE.LinearFilter;smokeTexture.needsUpdate=true;
    const smokeMaterial=new THREE.MeshBasicMaterial({color:0xa8b3b8,map:smokeTexture,transparent:true,opacity:.16,depthWrite:false,side:THREE.DoubleSide}),smokeGeometry=new THREE.PlaneGeometry(1,1);
    ownedMaterials.add(smokeMaterial);ownedGeometry.add(smokeGeometry);
    const smoke=new THREE.InstancedMesh(smokeGeometry,smokeMaterial,38);smoke.frustumCulled=false;smoke.name='cg-missile-plume';smoke.userData.cgTransparent=true;root.add(smoke);
    return {start,side,local,group,flame,core,smoke,smokeTexture,smokeMaterial,world:new THREE.Vector3(),tangent:new THREE.Vector3(),active:false};
  });
  // 甲板闪光采用单个共享光源，避免每枚导弹增加阴影pass。
  const flash=new THREE.PointLight(0xffa557,0,30,2);if(launches.length)root.add(flash);
  let time=0,selection='auto',disposed=false,missiles=0,phase=shots[0].label;
  const dummy=new THREE.Object3D(),billboard=new THREE.Quaternion();
  function currentShot(t){
    if(!wing.length)return sampleCombatShot(service,t,selection);
    return shots.find(s=>selection==='auto'?t>=s.start&&t<s.end:s.id===selection)??shots[shots.length-1];
  }
  function sampleAt(seconds,{reduced=false,solo=false}={}){
    time=clamp(Number(seconds)||0,0,duration);const t=time===duration?duration-.0001:time,scale=asset.root.scale.x,baseY=asset.baseDisplayY??asset.root.position.y;
    if(service==='air'&&solo){const matrix=flightTransform(t,dimensions,scale,baseY);matrix.decompose(asset.root.position,asset.root.quaternion,asset.root.scale);asset.rig.rotation.set(0,0,0);}
    if(ocean){
      ocean.setTime(reduced?0:t);
      const wakes=[[0,0,dimensions.x*scale*.5,dimensions.z*scale*.5]];
      escorts.forEach((escort,i)=>{
        const side=i%2===0?-1:1,row=Math.floor(i/2),cycle=2*Math.PI*t/duration;
        const formation=asset.escorts,wide=formation && row%2===1;
        let stationX=side*(wide?1.05:.68),stationZ=(formation?.length>2 ? .42 : -.62)-row*.94-(i%2)*.19;
        if(meta.fleetLayout==='diamond'){
          const angle=2*Math.PI*i/escorts.length;
          stationX=Math.sin(angle)*(escorts.length>6?1.6:.93);stationZ=Math.cos(angle)*(escorts.length>6?1.95:1.16);
        }else if(meta.fleetLayout==='echelon'){
          stationX=side*(.54+row*.30);stationZ=.74-row*.82-(i%2)*.49;
        }
        if(escorts.length>6 && meta.fleetLayout!=='diamond'){
          const column=Math.floor(i/2)%2, rank=Math.floor(i/4);
          stationX=side*(.67+column*.83);
          stationZ=1.33-rank*1.18-column*.20-(i%2)*(meta.fleetLayout==='echelon'?.50:.15);
        }
        const x=length*scale*(stationX+.035*Math.sin(cycle+row));
        const z=length*scale*(stationZ+.06*Math.sin(cycle+side));
        const {ratio,dims,waterline}=escort.userData.fleet,shipScale=scale*ratio;
        escort.position.set(x,asset.escorts ? .08-waterline*shipScale : baseY,z);escort.scale.setScalar(shipScale);
        wakes.push([x,z,dims.x*shipScale*.5,dims.z*shipScale*.5]);
      });
      ocean.setShips(wakes);
      const radius=length*scale;
      wing.forEach((plane,i)=>{
        const height=z=>(baseY+deck(z*11.3)*deckRatio*scale)/radius-asset.aircraft.displayBounds.min.y*jetScale;
        const pose=sampleFleetJet(t,i,height,lane);
        plane.position.copy(pose.position).multiplyScalar(radius);
        plane.rotation.set(pose.pitch,pose.yaw,pose.bank,'YXZ');
        plane.scale.setScalar(radius*jetScale);
        plane.gear=pose.gear;plane.userData.phase=pose.phase;
      });
      airWing?.update(wing);
    }
    phase=wing.length?(t<22?'甲板起飞':t<28?'空中集结':flightFormationName(t)):sampleCombatShot(service,t,selection).label;missiles=0;flash.intensity=0;
    for(const launch of launches){
      const age=t-launch.start,transform=service==='air'?flightTransform(launch.start,dimensions,scale,baseY):new THREE.Matrix4().compose(new THREE.Vector3(0,baseY,0),new THREE.Quaternion(),asset.root.scale);
      const origin=launch.local.clone().applyMatrix4(transform),pose=sampleMissile(service,age,new THREE.Vector3(),length,launch.side),rotation=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(transform));
      launch.active=!reduced&&pose.active;launch.group.visible=launch.smoke.visible=launch.active;if(!launch.active)continue;missiles++;
      launch.world.copy(pose.position).multiplyScalar(scale).applyQuaternion(rotation).add(origin);launch.tangent.copy(pose.tangent).applyQuaternion(rotation);
      launch.group.position.copy(launch.world);launch.group.quaternion.setFromUnitVectors(up,launch.tangent);launch.group.scale.setScalar(scale*(service==='naval'?.45:.75));
      launch.flame.visible=launch.core.visible=pose.ignited;const flicker=1+Math.sin(age*55)*.12;launch.flame.scale.set(1,flicker,1);
      const count=pose.ignited?38:0;launch.smoke.count=count;
      for(let j=0;j<count;j++){
        const trailAge=(j+1)/count*Math.min(age,2.6),trailTime=Math.max(service==='air'?.52:0,age-trailAge),trail=sampleMissile(service,trailTime,new THREE.Vector3(),length,launch.side);
        dummy.position.copy(trail.position).multiplyScalar(scale).applyQuaternion(rotation).add(origin);dummy.position.x+=Math.sin(j*.55+launch.start)*length*.006*trailAge;dummy.position.z+=Math.cos(j*.47+launch.start)*length*.006*trailAge;
        dummy.scale.setScalar(length*scale*(.018+trailAge*.035));dummy.quaternion.copy(billboard);dummy.updateMatrix();launch.smoke.setMatrixAt(j,dummy.matrix);
      }
      launch.smoke.instanceMatrix.needsUpdate=true;launch.smokeMaterial.opacity=.16*clamp((12-age)/2,0,1);
      if(age<.45){flash.position.copy(origin);flash.intensity=Math.max(flash.intensity,(1-age/.45)*9);}
    }
    return {time,duration,phase,missiles,shot:currentShot(t).id};
  }
  function frame({aspect=1.7,width=aspect*800,height=800,fullView=true,yaw=0,elevation=0,zoom=1,reference}={}){
    const shot=currentShot(time),localTime=clamp(((time%shots.at(-1).end)-shot.start)/(shot.end-shot.start),0,1),scale=asset.root.scale.x;
    if(service==='air'&&shot.id!=='missile')return {...aircraftCinemaFrame(asset,{time,shot:shot.id,width,height,fullView,yaw,elevation,zoom,reference:reference??asset.root.quaternion}),label:shot.label};
    let anchor=center.clone(),direction=new THREE.Vector3(.9,.45,1.25),distanceFactor=1;
    if(service==='air'){
      const launch=launches.find(l=>l.active&&l.start>=26)??launches.find(l=>l.active);
      if(launch){const position=launch.world.clone().add(new THREE.Vector3(length*.6,length*.22,-length*.8).multiplyScalar(scale).applyQuaternion(asset.root.quaternion));return {position,target:launch.world.clone(),focus:launch.world.clone(),shot:shot.id,label:shot.label,distance:position.distanceTo(launch.world)};}
      return {...aircraftCinemaFrame(asset,{time,shot:'hero',width,height,fullView,yaw,elevation,zoom}),label:shot.label};
    }
    if(service==='naval'){
      const move=wing.length?fleetMoves[shot.id]:null;
      const u=THREE.MathUtils.smoothstep(localTime,0,1);
      const interpolate=(a,b)=>THREE.MathUtils.lerp(a,b,u);
      if(move){
        const radians=THREE.MathUtils.degToRad;
        direction.setFromSphericalCoords(1,clamp(Math.PI/2-radians(interpolate(move[2],move[3]))+elevation,.12,Math.PI*.48),radians(interpolate(move[0],move[1]))+yaw);
        distanceFactor=interpolate(move[4],move[5]);
      }
      if(shot.id==='launch'){
        const lead=wing[0].position;
        const target=lead.clone(),distance=length*scale*.68*zoom*distanceFactor;
        return {position:target.clone().addScaledVector(direction,distance),target,focus:lead,shot:shot.id,label:'甲板放飞',distance};
      }
      if(!move){
        const views={fleet:[.82,.19,1.2],flank:[1.35,.69,-.25],astern:[-.42,.82,-1.4]};
        direction.fromArray(views[shot.id]);
        if(asset.escorts&&shot.id==='flank')direction.set(1.18,.19,.85-localTime*1.5);
        direction.applyAxisAngle(up,yaw+(localTime-.5)*(asset.escorts?.48:.23));
        const polar=new THREE.Spherical().setFromVector3(direction);
        polar.phi=clamp(polar.phi+elevation,.15,Math.PI*.46);direction.setFromSpherical(polar).normalize();
      }
      let subjects=[asset.root,...escorts];
      const corners=[];
      if(shot.id==='carrier')subjects=[asset.root];
      if(shot.id==='escort')subjects=[escorts[time<45?0:Math.min(2,escorts.length-1)]??asset.root];
      if(shot.id==='submarine'){
        const i=meta.fleet?.slice(1).findIndex(member=>member.name.includes('潜艇'));
        subjects=[escorts[i]??escorts[0]??asset.root];
      }
      if(shot.id==='airgroup'){
        subjects=[];
        for(const plane of wing)corners.push(plane.position.clone());
      }
      for(const ship of subjects){
        const box=ship===asset.root?bounds:ship.userData.fleet.box;
        for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
          corners.push(new THREE.Vector3(x,y,z).multiplyScalar(ship.scale.x).add(ship.position));
        }
      }
      const fit=fitFormationView(corners,direction,width*(fullView?.94:.70),height*.84,height,wing.length?length*scale*.12:12);
      const distance=fit.distance*zoom*distanceFactor;
      return {position:fit.center.clone().addScaledVector(direction,distance),target:fit.center,focus:fit.center,shot:shot.id,label:shot.label,distance};
    }else{
      if(shot.id==='hero'){anchor.y=bounds.min.y+dimensions.y*.35;direction.set(1,.24,1.4);}
      if(shot.id==='tracks'){anchor.set(center.x+dimensions.x*.4,bounds.min.y+dimensions.y*.15,center.z);direction.set(1,.16,.4);distanceFactor=.6;}
      if(shot.id==='turret'){anchor.y=bounds.min.y+dimensions.y*.76;anchor.z+=dimensions.z*.1;direction.set(-.65,.54,1.2);distanceFactor=.65;}
      if(shot.id==='rear'){anchor.z-=dimensions.z*.22;direction.set(-.8,.55,-1.3);distanceFactor=.78;}
      if(shot.id==='overview')direction.set(1,1,1.4);
    }
    direction.applyAxisAngle(up,(localTime-.5)*.18+yaw);const spherical=new THREE.Spherical().setFromVector3(direction);spherical.phi=clamp(spherical.phi+elevation,.18,Math.PI*.48);direction.setFromSpherical(spherical).normalize().applyQuaternion(asset.root.quaternion);
    const target=anchor.multiplyScalar(scale).applyQuaternion(asset.root.quaternion).add(asset.root.position),corners=[];
    for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])corners.push(new THREE.Vector3(x,y,z).multiplyScalar(scale).applyQuaternion(asset.root.quaternion).add(asset.root.position));
    const fit=fitFormationView(corners,direction,width*(fullView?.85:.62),height*.78,height),distance=Math.max(length*scale*.6,fit.distance*distanceFactor*zoom);
    return {position:target.clone().addScaledVector(direction,distance),target,focus:target.clone(),shot:shot.id,label:shot.label,distance};
  }
  function baseHeight(){return asset.baseDisplayY??asset.root.position.y;}
  const api={service,duration,shots,root,launches,escorts,wing,get time(){return time;},get shot(){return selection;},
    update(dt,{animated=true,reduced=false,complete=true,solo=false}={}){return sampleAt(complete?(animated&&!reduced?(time+dt>=duration&&wing.length?45+(time+dt-duration)%45:(time+dt)%duration):time):0,{reduced,solo});},
    sampleAt,orientToCamera(camera){billboard.copy(camera.quaternion);for(const launch of launches){if(!launch.active)continue;for(let i=0;i<launch.smoke.count;i++){launch.smoke.getMatrixAt(i,dummy.matrix);dummy.matrix.decompose(dummy.position,dummy.quaternion,dummy.scale);dummy.quaternion.copy(billboard);dummy.updateMatrix();launch.smoke.setMatrixAt(i,dummy.matrix);}launch.smoke.instanceMatrix.needsUpdate=true;}},seek(progress){return sampleAt(clamp(progress,0,1)*duration);},
    replay(){selection='auto';return sampleAt(0);},setShot(value){selection=value==='auto'||shots.some(s=>s.id===value)?value:'auto';if(selection!=='auto')sampleAt(shots.find(s=>s.id===selection).start+Math.min(2,(shots.find(s=>s.id===selection).end-shots.find(s=>s.id===selection).start)/2));},cameraFrame:frame,
    dispose(){if(disposed)return;disposed=true;scene.remove(root);airWing?.dispose();for(const launch of launches){launch.smoke.dispose();launch.smokeTexture.dispose();}ocean?.dispose();ownedGeometry.forEach(g=>g.dispose());ownedMaterials.forEach(m=>m.dispose());root.clear();}
  };
  sampleAt(0);return api;
}
