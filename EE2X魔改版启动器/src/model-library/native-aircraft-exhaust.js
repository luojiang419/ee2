import {gameFetch,gameResourceUrl} from '../lib/game-resources';
import * as THREE from 'three';

let shared=null,pending=null;
export async function prepareAircraftExhaust(){
  if(shared)return;
  if(!pending)pending=(async()=>{const response=await gameFetch('/armory/aircraft-effects/catalog.json');if(!response.ok)throw new Error('原生尾迹索引不可用');const catalog=await response.json();if(!catalog.texture){shared={catalog,texture:null};return;}const texture=await new THREE.TextureLoader().loadAsync(await gameResourceUrl(catalog.texture));texture.colorSpace=THREE.SRGBColorSpace;shared={catalog,texture};})();
  await pending.catch(error=>{pending=null;throw error;});
}
function colorAt(keys,t){let a=keys[0],b=keys.at(-1);for(let i=1;i<keys.length;i++)if(t<=keys[i].time){a=keys[i-1];b=keys[i];break;}const u=THREE.MathUtils.clamp((t-a.time)/Math.max(.0001,b.time-a.time),0,1);return a.rgba.map((v,i)=>THREE.MathUtils.lerp(v,b.rgba[i],u));}

/** 原NiParticle参数和TrailA_2贴图的Three显示适配，不冒充独立加力KF。 */
export function createNativeAircraftExhaust(id){
  const spec=shared?.catalog.models[id];if(!spec)return null;
  const source=shared.catalog,parameters=source.parameters,group=new THREE.Group();group.name='native-engine-trails';group.userData.nativeExhaust=true;group.visible=false;
  const count=48,positions=new Float32Array(count*3),colors=new Float32Array(count*3),geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(positions,3).setUsage(THREE.DynamicDrawUsage));geometry.setAttribute('color',new THREE.BufferAttribute(colors,3).setUsage(THREE.DynamicDrawUsage));
  const texture=shared.texture.clone(),material=new THREE.PointsMaterial({map:texture,color:0xffffff,vertexColors:true,size:parameters.size*spec.effectScale*.22,sizeAttenuation:true,transparent:true,opacity:.65,depthWrite:false,alphaTest:.002,blending:THREE.AdditiveBlending,toneMapped:false});
  for(const mount of spec.mounts){const points=new THREE.Points(geometry,material);points.position.fromArray(mount.position);points.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(...mount.axis));points.frustumCulled=false;group.add(points);}
  let time=0,disposed=false;
  return {group,mounts:spec.mounts.length,update(dt,enabled,animated=true){if(disposed)return;group.visible=enabled;if(!enabled)return;if(animated)time+=dt;for(let i=0;i<count;i++){const random=((i+1)*.61803398875)%1,life=parameters.lifetime+parameters.lifetime_random*random,u=(time/Math.max(.01,life)+i*.381966)%1,age=u*life,at=i*3;positions[at]=positions[at+1]=0;positions[at+2]=(parameters.speed+parameters.speed_random*random)*spec.effectScale*age;const rgba=colorAt(source.colors,u);for(let c=0;c<3;c++)colors[at+c]=rgba[c]*rgba[3];}geometry.attributes.position.needsUpdate=true;geometry.attributes.color.needsUpdate=true;},dispose(){if(disposed)return;disposed=true;material.dispose();texture.dispose();}};
}
