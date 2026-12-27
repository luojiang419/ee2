import * as THREE from 'three';
import {registerModelSource,prepareGameModel,createGameModel} from './game-models.js';
import {hullDraft} from './model-waterline.js';
import {createOpenOcean} from './open-ocean.js';
import {carrierCamera,carrierTime,sampleCarrierFlight,sampleAwacs,CARRIER_DURATION,isChineseCarrier} from './carrier-timeline.js';
import {CARRIER_STATIONS,ESCORT_LAYOUT,STATIC_DECK_PARKING} from './carrier-fleet-layout.js';
import {createCarrierAirWing} from './carrier-aircraft-instances.js';

export {CARRIER_DURATION,CARRIER_SHOTS,isChineseCarrier} from './carrier-timeline.js';
const SPECS=[['cinema-055a','type055a','naval'],['cinema-054a','type054a','naval'],['cinema-j15','j15','rigid'],['cinema-fujian','fujian','naval'],['cinema-kj2000','kj2000','rigid'],['cinema-support','support','naval']];
export async function prepareCarrierCinema(id){
  if(!isChineseCarrier(id))return;
  await Promise.all(SPECS.map(async([key,file,kind])=>{registerModelSource(key,{url:`/carrier-cinema/${file}.glb`,kind,source:'game',requireMaps:true});await prepareGameModel(key);}));
  if(id==='game-a7d28f1c2aa9a717e28a')await prepareGameModel('shandong');
}

export function lowerDeckDeflector(asset,id){
  const changes=[],fujian=/fujian|a7d28f1c2aa9a717e28a/i.test(id);if(id!=='shandong'&&!fujian)return ()=>{};
  const length=(asset.displayBounds??new THREE.Box3().setFromObject(asset.rig)).getSize(new THREE.Vector3()).z,factor=length/(fujian?11.5:11.3);
  // 两舰原网格的当前起飞通道挡焰板处于升起姿态；仅放平展示实例，不改变原GLB。
  asset.rig.traverse(mesh=>{if(!mesh.isMesh||!(fujian?/^ChinaType003$/i:/^jiaban$/i).test(mesh.name))return;const original=mesh.geometry,geometry=original.clone(),p=geometry.attributes.position,n=geometry.attributes.normal;let count=0;
    for(let i=0;i<p.count;i++){const x=p.getX(i)/factor,y=p.getY(i)/factor,z=p.getZ(i)/factor,inside=fujian?x>-.2&&x<.23&&z>1.05&&z<1.3&&y>1.22&&y<1.55:x>.05&&x<.56&&z>.8&&z<1.1&&y>1.14&&y<1.5;if(inside){const deck=fujian?1.20765:1.214,hinge=fujian?1.24:1.05;p.setXYZ(i,x*factor,(fujian?1.209:1.216)*factor,(hinge-Math.hypot(y-deck,z-hinge))*factor);n?.setXYZ(i,0,1,0);count++;}}
    if(count){p.needsUpdate=true;if(n)n.needsUpdate=true;geometry.computeBoundingBox();geometry.computeBoundingSphere();mesh.geometry=geometry;changes.push([mesh,original,geometry]);}else geometry.dispose();
  });
  return ()=>changes.forEach(([mesh,original,geometry])=>{mesh.geometry=original;geometry.dispose();});
}

export function calibrateDeck(asset,ratio){
  const meshes=[];asset.rig.traverseVisible(o=>{if(o.isMesh)meshes.push(o);});asset.root.updateWorldMatrix(true,true);
  const ray=new THREE.Raycaster(),heights=[];
  for(let i=0;i<=96;i++){
    const z=-5+i/96*10.4,origin=new THREE.Vector3(.14*ratio,6*ratio,z*ratio);asset.root.localToWorld(origin);ray.set(origin,new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObjects(meshes,false).find(h=>h.face&&h.face.normal.y>.3);
    heights.push(hit?asset.root.worldToLocal(hit.point.clone()).y/ratio:1.21);
  }
  return z=>{const f=THREE.MathUtils.clamp((z+5)/10.4*96,0,96),i=Math.min(95,Math.floor(f));return THREE.MathUtils.lerp(heights[i],heights[i+1],f-i);};
}

/** 双航母与三组舰载机展示；所有坐标为CG构图，不代表实际战术部署。 */
export function createCarrierCinema(scene,asset,id){
  if(!isChineseCarrier(id))return null;
  asset.setProgress(1);asset.root.rotation.set(0,0,0);asset.rig.rotation.set(0,0,0);
  const primaryFujian=id==='game-a7d28f1c2aa9a717e28a',secondary=createGameModel(primaryFujian?'shandong':'cinema-fujian');
  secondary.setProgress(1);secondary.root.position.set(0,0,0);
  const secondaryType=primaryFujian?'shandong':'fujian',hidden=[];
  for(const model of [asset,secondary])model.rig.traverse(o=>{if(o.isMesh&&/^(?:J15|J35|111$|222$|Haiying$)/i.test(o.name)){hidden.push([o,o.visible]);o.visible=false;}});
  const restorePrimary=lowerDeckDeflector(asset,id),restoreSecondary=lowerDeckDeflector(secondary,secondaryType==='shandong'?'shandong':'fujian');
  const ratio=asset.displayBounds.getSize(new THREE.Vector3()).z/11.3,primaryDeck=calibrateDeck(asset,ratio),secondaryDeck=calibrateDeck(secondary,1),root=new THREE.Group();
  root.name='dual-carrier-strike-group';scene.add(root);root.add(secondary.root);
  const carriers=[{...CARRIER_STATIONS[0],name:primaryFujian?'福建舰':'山东舰',mode:primaryFujian?'catapult':'ski-jump',height:primaryDeck},{...CARRIER_STATIONS[1],name:primaryFujian?'山东舰':'福建舰',mode:primaryFujian?'ski-jump':'catapult',height:z=>secondary.root.position.y+secondaryDeck(z)}];
  const ocean=createOpenOcean(scene.userData.skyUniforms);scene.add(ocean.mesh);
  const hemisphere=new THREE.HemisphereLight(0xb8cfdf,0x173546,1.5),rim=new THREE.DirectionalLight(0x8cbcd2,.7);rim.position.set(15,8,-20);scene.add(hemisphere,rim);
  const destroyer=createGameModel('cinema-055a'),frigate=createGameModel('cinema-054a'),support=createGameModel('cinema-support'),jet=createGameModel('cinema-j15'),awacs=createGameModel('cinema-kj2000');
  const owned=[secondary,destroyer,frigate,support,jet,awacs];for(const model of [destroyer,frigate,support,jet,awacs]){model.setProgress(1);model.root.position.set(0,0,0);}
  const models={'055a':destroyer,'054a':frigate,support};
  const escorts=ESCORT_LAYOUT.map(spec=>{const model=models[spec.type],group=model.rig.clone(true);root.add(group);return {...spec,model,group,draft:spec.type==='support' ? .18 : hullDraft(model.hullBounds,spec.type),bounds:model.hullBounds.getSize(new THREE.Vector3())};});
  root.add(awacs.root);const airWing=createCarrierAirWing(root,jet,16);
  const secondarySize=secondary.hullBounds.getSize(new THREE.Vector3()),secondaryDraft=secondaryType==='fujian' ? .46 : .44;
  let time=0,disposed=false,scale=1,baseY=0,shot='auto',poses=[],frame=null;
  function placement(){
    scale=asset.root.scale.x*ratio;baseY=asset.root.position.y;root.scale.setScalar(scale);root.position.set(0,baseY,0);const water=(.08-baseY)/scale;
    secondary.root.position.set(carriers[1].x,water-secondary.hullBounds.min.y-secondaryDraft,carriers[1].z);
    escorts.forEach(({group,x,z,draft,model})=>group.position.set(x,water-model.hullBounds.min.y-draft,z));
    const primarySize=asset.hullBounds.getSize(new THREE.Vector3());ocean.setShips([[0,0,primarySize.x*asset.root.scale.x*.5,primarySize.z*asset.root.scale.x*.5],[carriers[1].x*scale,carriers[1].z*scale,secondarySize.x*scale*.5,secondarySize.z*scale*.5],...escorts.map(e=>[e.x*scale,e.z*scale,e.bounds.x*scale*.5,e.bounds.z*scale*.5])]);
  }
  function update(dt,{animated=true,reduced=false}={}){
    if(disposed)return;if(animated&&!reduced){time+=dt;ocean.update(dt);}placement();
    poses=Array.from({length:16},(_,i)=>{
      if(i<12)return sampleCarrierFlight(time,i,carriers);
      const carrier=Math.floor((i-12)/2),ship=carriers[carrier],slot=STATIC_DECK_PARKING[i%2];return {position:new THREE.Vector3(ship.x+slot.x,ship.height(slot.z)+.04,ship.z+slot.z),quaternion:new THREE.Quaternion(),gear:1,phase:'parked'};
    });airWing.update(poses);const patrol=sampleAwacs(time);awacs.root.position.copy(patrol.position);awacs.root.quaternion.copy(patrol.quaternion);
    return {time:carrierTime(time),duration:CARRIER_DURATION,airborne:poses.slice(0,12).filter(p=>['climbing','formation','returning','approach'].includes(p.phase)).length,phases:poses.slice(0,12).map(p=>p.phase),ships:12,carriers:2,destroyers:3,frigates:6,supply:1,groups:3,fighters:12,parked:4,awacs:1,aircraft:17,aircraftDrawBatches:airWing.drawBatches,shot:frame?.shot??'fleet',label:frame?.label??'双航母 · 海面巡航'};
  }
  // 离线渲染以绝对时间同步机群和海水，不依赖墙钟或累计步进。
  function sampleAt(seconds){time=seconds;ocean.setTime(seconds);return update(0,{animated:false});}
  function cameraFrame(options={}){frame=carrierCamera(time,{...options,shot,decks:carriers});return {...frame,position:frame.position.clone().multiplyScalar(scale).add(root.position),target:frame.target.clone().multiplyScalar(scale).add(root.position)};}
  update(0);
  return {root,aircraft:airWing,escorts,carriers,decks:carriers,deck:primaryDeck,cameraFrame,update,sampleAt,get time(){return carrierTime(time);},seek(value){time=THREE.MathUtils.clamp(value,0,1)*CARRIER_DURATION;update(0);},replay(){time=0;shot='auto';update(0);},setShot(value){shot=value;},dispose(){if(disposed)return;disposed=true;hidden.forEach(([o,visible])=>o.visible=visible);restorePrimary();restoreSecondary();airWing.dispose();scene.remove(root,ocean.mesh,hemisphere,rim);ocean.dispose();hemisphere.dispose();rim.dispose();root.clear();owned.forEach(model=>model.dispose());}};
}
