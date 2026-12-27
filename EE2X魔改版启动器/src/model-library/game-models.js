import {assertModelBudget} from '../lib/model-resource-budget';
import {gameResourceUrl,gameFetch,cacheLocalModel,readCachedModel} from '../lib/game-resources';
import * as THREE from 'three';
import {measureHull} from './model-waterline.js';
import {indexedBounds,splitTankRunningGear,splitGroundSurfaces} from './tank-assembly.js';
import {arrangeWorkshop,poseWorkshopPart} from './display-assembly.js';
import {prepareAircraftExhaust,createNativeAircraftExhaust} from './native-aircraft-exhaust.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const ids=new Map(['f22','j20','f35','su57','hq9','shandong','game99a','x47'].map(id=>[id,{url:`/game-assets/${id}.glb`,kind:['f22','j20','f35','su57','x47'].includes(id)?'aircraft':id==='shandong'?'naval':'rigid',source:'game',requireMaps:true}]));
const templates=new Map(),pending=new Map(),templateBytes=new Map();let cacheEpoch=0;
const TEMPLATE_BYTES_LIMIT=128*1024*1024,TEMPLATE_COUNT_LIMIT=12;
function modelBytes(root){const geometries=new Set(),textures=new Set();let bytes=0;root.traverse(o=>{if(o.geometry&&!geometries.has(o.geometry)){geometries.add(o.geometry);for(const a of Object.values(o.geometry.attributes))bytes+=a.array?.byteLength??0;bytes+=o.geometry.index?.array.byteLength??0;}for(const m of (Array.isArray(o.material)?o.material:[o.material]))if(m)for(const v of Object.values(m))if(v?.isTexture&&!textures.has(v)){textures.add(v);const image=v.image;bytes+=(image?.width??0)*(image?.height??0)*4*4/3;}});return bytes;}
function trimTemplates(protectedId){for(const id of [...templates.keys()]){if(templates.size<=TEMPLATE_COUNT_LIMIT&&[...templateBytes.values()].reduce((a,b)=>a+b,0)<=TEMPLATE_BYTES_LIMIT)break;if(id!==protectedId)releaseModelTemplate(id);}}
export function clearModelTemplates(){cacheEpoch++;for(const id of [...templates.keys()])releaseModelTemplate(id);pending.clear();}
export function modelTemplateStats(){return {count:templates.size,bytes:[...templateBytes.values()].reduce((a,b)=>a+b,0),limit:TEMPLATE_BYTES_LIMIT,pending:pending.size};}
window.addEventListener('model-resources-suspended',clearModelTemplates);
for(const [id,kind] of [['ticonderoga','naval'],['tu160','aircraft'],['leopard2a6','armor'],['type055','naval']])ids.set(id,{url:`/game-assets/${id}.glb`,kind,source:'game',requireMaps:true});
const assemblyTank=id=>id==='game99a'||id==='leopard2a6';
const loader=new GLTFLoader();
export function hasGameModel(id){return ids.has(id);}
export function registerModelSource(id,options){const before=ids.get(id);if(before?.url!==options.url){templates.delete(id);pending.delete(id);}ids.set(id,options);}
function disposeTemplate(template){const mats=new Set(),textures=new Set();template.traverse(o=>{o.geometry?.dispose();for(const m of(Array.isArray(o.material)?o.material:[o.material]))if(m)mats.add(m);});mats.forEach(m=>{Object.values(m).forEach(v=>{if(v?.isTexture)textures.add(v);});m.dispose();});textures.forEach(t=>t.dispose());}
export function releaseModelTemplate(id){const template=templates.get(id);if(template){disposeTemplate(template);templates.delete(id);templateBytes.delete(id);}pending.delete(id);}
export async function prepareGameModel(id){
  assertModelBudget();const epoch=cacheEpoch;
  if(!ids.has(id))return;
  if(templates.has(id)){
    // 页面内命中只更新内存LRU，不为已显示的模型重新拉起服务或访问磁盘。
    const hit=templates.get(id);templates.delete(id);templates.set(id,hit);
    return;
  }
  const spec=ids.get(id);
  const resolvedUrl=async()=>{
    if(spec.source==='local'&&id.startsWith('local-')){
      const cached=await cacheLocalModel(id,async()=>{const response=await fetch(spec.url);if(!response.ok)throw new Error('本地模型原文件暂不可读');return response.blob();},'本地模型');
      if(cached)return gameResourceUrl(cached);
    }
    return gameResourceUrl(spec.url);
  };
  if(!pending.has(id))pending.set(id,(async()=>{
    // 原生缓存同样核对绑定修订，海军资源无需每次启动Python展示服务。
    const binding=new URL(spec.url,location.href).searchParams.get('binding')??undefined;
    let bytes=await readCachedModel(id,binding);
    if(!bytes){const response=await gameFetch(await resolvedUrl());if(!response.ok)throw new Error('模型副本尚未就绪');bytes=await response.arrayBuffer();}
    assertModelBudget();return loader.parseAsync(bytes,'');
  })().then(async gltf=>{
    if(epoch!==cacheEpoch){const materials=new Set(),textures=new Set();gltf.scene.traverse(o=>{o.geometry?.dispose();for(const m of(Array.isArray(o.material)?o.material:[o.material]))if(m)materials.add(m);});materials.forEach(m=>{for(const v of Object.values(m))if(v?.isTexture)textures.add(v);m.dispose();});textures.forEach(t=>t.dispose());throw new DOMException('模型准备已取消','AbortError');}
    const definitions=gltf.parser.json.materials??[];
    for(let i=0;i<definitions.length;i++)if(definitions[i].pbrMetallicRoughness?.baseColorTexture){const material=await gltf.parser.getDependency('material',i);if(!material.map)throw new Error(`模型贴图未成功载入：${id}`);}
    gltf.scene.updateMatrixWorld(true);const flat=new THREE.Group();
    gltf.scene.traverse(o=>{if(o.isSkinnedMesh)throw new Error('请先将蒙皮模型导出为静态GLB');if(o.isMesh){const mesh=o.clone();mesh.geometry=o.geometry.clone().applyMatrix4(o.matrixWorld);mesh.position.set(0,0,0);mesh.quaternion.identity();mesh.scale.setScalar(1);if(id==='leopard2a6'){if(/^main:[12]$/.test(mesh.name))mesh.name='track / '+mesh.name;else if(/^canopy/.test(mesh.name))mesh.name='turret / '+mesh.name;else if(/^psp_1/.test(mesh.name))mesh.name='gun / '+mesh.name;}flat.add(...(assemblyTank(id)?splitTankRunningGear(mesh):[mesh]));}});
    if(!flat.children.length)throw new Error('模型中没有可显示的网格');
    if(spec.normalize){const bounds=new THREE.Box3().setFromObject(flat),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3()),factor=9.6/Math.max(size.x,size.y,size.z,.001);for(const mesh of flat.children){mesh.geometry.translate(-center.x,-bounds.min.y,-center.z);mesh.geometry.scale(factor,factor,factor);}}
    if(!assemblyTank(id)&&spec.kind!=='aircraft'&&spec.kind!=='naval'){
      const bounds=new THREE.Box3().setFromObject(flat),size=bounds.getSize(new THREE.Vector3()),meshes=[...flat.children];flat.clear();
      for(const mesh of meshes){
        // 同一网格的左右轮轴只按左右分开，车体、炮塔等原机械网格保持完整。
        const partBounds=indexedBounds(mesh.geometry),partSize=partBounds.getSize(new THREE.Vector3()),at=partBounds.getCenter(new THREE.Vector3()),
          pairedWheels=at.y<bounds.min.y+size.y*.4&&partSize.x>size.x*.65&&partSize.z<size.z*.22&&partSize.y<size.y*.4;
        flat.add(...(meshes.length===1?splitGroundSurfaces(mesh,bounds):splitTankRunningGear(mesh,pairedWheels)));
      }
    }
    gltf.scene.traverse(o=>o.geometry?.dispose());
    if(epoch!==cacheEpoch){disposeTemplate(flat);throw new DOMException('模型准备已取消','AbortError');}
    assertModelBudget();const bytes=modelBytes(flat);if(bytes>TEMPLATE_BYTES_LIMIT){const materials=new Set(),textures=new Set();flat.traverse(o=>{o.geometry?.dispose();if(o.material)materials.add(o.material);});materials.forEach(m=>{for(const v of Object.values(m))if(v?.isTexture)textures.add(v);m.dispose();});textures.forEach(t=>t.dispose());throw new Error('模型超过128MiB内存预算，请选择较小模型');}
    templates.set(id,flat);templateBytes.set(id,bytes);trimTemplates(id);
  }).catch(error=>{if(epoch===cacheEpoch)pending.delete(id);throw error;}));
  const request=pending.get(id);try{await request;}finally{if(pending.get(id)===request)pending.delete(id);}
}

export function createGameModel(id){
  const template=templates.get(id);
  if(!template)throw new Error(`原游戏模型尚未载入：${id}`);
  const root=new THREE.Group(),rig=new THREE.Group();root.add(rig);root.position.y=.35;
  const parts=[],materials=new Set(),textures=new Set(),kind=ids.get(id)?.kind??'rigid',modelBounds=new THREE.Box3().setFromObject(template);
  const assemble=kind!=='aircraft'&&kind!=='naval';
  const meshes=[];template.traverse(o=>{if(o.isMesh)meshes.push(o);});
  // 原网格、法线和UV保持；仅克隆实例资源，按原有网格分组入场。
  meshes.forEach((source,i)=>{
    const mesh=source.clone();mesh.geometry=source.geometry.clone();mesh.material=source.material.clone();
    for(const key of ['map','normalMap','roughnessMap','metalnessMap'])if(mesh.material[key]){
      const tex=mesh.material[key].clone();tex.anisotropy=8;mesh.material[key]=tex;textures.add(tex);
    }
    materials.add(mesh.material);mesh.castShadow=!mesh.material.transparent;mesh.receiveShadow=true;
    if(!mesh.geometry.attributes.normal)mesh.geometry.computeVertexNormals();
    const g=new THREE.Group();g.name=source.name;g.add(mesh);rig.add(g);
    if(!assemble){parts.push({g});return;}
    const bounds=indexedBounds(mesh.geometry),at=bounds.getCenter(new THREE.Vector3());
    g.position.copy(at);mesh.position.copy(at).negate();
    parts.push({g,at,bounds,offset:new THREE.Vector3()});
  });
  if(assemble)arrangeWorkshop(parts,modelBounds);
  const bounds=new THREE.Box3().setFromObject(rig),height=bounds.max.y;
  const camera=kind==='aircraft'?[11.5,7.6,13.8]:id==='shandong'?[12.5,8.2,14.8]:[11.4,7.3,13.8];
  function setProgress(p){if(assemble)for(const part of parts)poseWorkshopPart(part,p);}
  const hullBounds=measureHull(root);let disposed=false,exhaust=kind==='aircraft'?createNativeAircraftExhaust(id):null;if(exhaust)rig.add(exhaust.group);
  // 原生尾迹属于可选效果；先显示机体，资源完成后接入当前实例。
  if(kind==='aircraft'&&!exhaust)void prepareAircraftExhaust().then(()=>{if(disposed)return;exhaust=createNativeAircraftExhaust(id);if(exhaust)rig.add(exhaust.group);}).catch(()=>{});
  return {root,rig,parts,kind,camera,get exhaust(){return exhaust;},displayBounds:bounds.clone(),hullBounds,modelName:id,height:.35+height*.47,source:ids.get(id)?.source??'local',setProgress,setFinish(){},dispose(){disposed=true;exhaust?.dispose();const owned=new Set();root.traverse(o=>{if(o.geometry)owned.add(o.geometry);});owned.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());}};
}





window.addEventListener('game-resources-changed',()=>{for(const id of templates.keys())releaseModelTemplate(id);});
