import * as THREE from 'three';
import {fitFormationView} from './aircraft-formation.js';

export const AIRCRAFT_SHOTS=[
  {id:'hero',label:'长机跟拍',direction:[.85,.52,1.3],anchor:[0,0,0],zoom:1,aperture:.00065},
  {id:'wing',label:'机翼近景',direction:[-1.4,.48,.48],anchor:[-.29,.05,-.025],zoom:.64,aperture:.001},
  {id:'belly',label:'机腹仰拍',direction:[.55,-.82,1.15],anchor:[0,-.16,.025],zoom:.86,aperture:.00085},
  {id:'nose',label:'机头特写',direction:[.38,.3,1.45],anchor:[0,.1,.29],zoom:.71,aperture:.0011},
  {id:'engine',label:'尾部近景',direction:[-.52,.28,-1.45],anchor:[0,-.035,-.32],zoom:.7,aperture:.0011}
];
const smooth=t=>t*t*t*(t*(t*6-15)+10);
function shortest(a,b,t){return a+Math.atan2(Math.sin(b-a),Math.cos(b-a))*t;}

export function sampleAircraftShot(time,selection='auto'){
  const index=selection==='auto'?Math.floor(Math.max(0,time)/14)%AIRCRAFT_SHOTS.length:Math.max(0,AIRCRAFT_SHOTS.findIndex(s=>s.id===selection));
  const a=AIRCRAFT_SHOTS[index],b=AIRCRAFT_SHOTS[(index+1)%AIRCRAFT_SHOTS.length],phase=Math.max(0,time)%14;
  const blend=selection==='auto'?smooth(THREE.MathUtils.clamp((phase-8)/6,0,1)):0;
  const sa=new THREE.Spherical().setFromVector3(new THREE.Vector3(...a.direction)),sb=new THREE.Spherical().setFromVector3(new THREE.Vector3(...b.direction));
  const direction=new THREE.Vector3().setFromSpherical(new THREE.Spherical(1,THREE.MathUtils.lerp(sa.phi,sb.phi,blend),shortest(sa.theta,sb.theta,blend)));
  if(selection==='auto'){const sway=Math.sin(time*.2)*.035;direction.applyAxisAngle(new THREE.Vector3(0,1,0),sway);}
  return {id:a.id,label:a.label,direction,anchor:new THREE.Vector3(...a.anchor).lerp(new THREE.Vector3(...b.anchor),blend),zoom:THREE.MathUtils.lerp(a.zoom,b.zoom,blend),aperture:THREE.MathUtils.lerp(a.aperture,b.aperture,blend)};
}

/** 只按长机取景：僚机留在纵深中，近景允许机身局部出画，避免为五机缩成缩略图。 */
export function aircraftCinemaFrame(asset,{time=0,shot='auto',reference=asset.root.quaternion,width,height,fullView=false,yaw=0,elevation=0,zoom=1}){
  const view=sampleAircraftShot(time,shot),scale=asset.root.scale.x,bounds=asset.displayBounds,dimensions=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
  const anchor=center.clone().add(new THREE.Vector3(view.anchor.x*dimensions.x,view.anchor.y*dimensions.y,view.anchor.z*dimensions.z));
  const target=anchor.clone().multiplyScalar(scale).applyQuaternion(asset.root.quaternion).add(asset.root.position);
  const spherical=new THREE.Spherical().setFromVector3(view.direction);spherical.theta+=yaw;spherical.phi=THREE.MathUtils.clamp(spherical.phi+elevation,.18,Math.PI-.18);
  const direction=new THREE.Vector3().setFromSpherical(spherical).applyQuaternion(reference);
  const corners=[];for(const x of [bounds.min.x,bounds.max.x])for(const y of [bounds.min.y,bounds.max.y])for(const z of [bounds.min.z,bounds.max.z])corners.push(new THREE.Vector3(x,y,z).multiplyScalar(scale).applyQuaternion(asset.root.quaternion).add(asset.root.position));
  const fit=fitFormationView(corners,direction,width*(fullView?.76:.6),height*(fullView?.8:.69),height);
  const distance=Math.max(dimensions.length()*scale*.36,fit.distance*view.zoom*zoom);
  return {position:target.clone().addScaledVector(direction,distance),target,focus:target,aperture:view.aperture,shot:view.id,label:view.label,distance};
}

