import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as THREE from 'three';
import {createEquipmentCinema,sampleMissile} from '../src/model-library/equipment-cinema.js';
import {tankAssemblyPlan,indexedBounds,poseTankPart,splitTankRunningGear} from '../src/model-library/tank-assembly.js';
import {createAircraftFormation} from '../src/model-library/aircraft-formation.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),workspace=path.resolve(root,'../../..'),evidence=process.env.EE2X_CINEMA_REPORT_DIR??path.join(workspace,'临时验收/20261025-背景战斗CG');
const ids=process.env.EE2X_CINEMA_IDS?.split(',')??['ticonderoga','type055','tu160','leopard2a6','f22','j20','f35','su57','x47'],report={models:[],cameraSamples:0,trajectorySamples:0,passed:false};
const finite=v=>assert.ok(v.toArray().every(Number.isFinite));
for(const id of ids){
  const bytes=await fs.readFile(path.join(process.env.EE2X_CINEMA_ASSET_DIR??path.join(evidence,'model-cache/public/game-assets'),id+'.glb')),jsonLength=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+jsonLength)),binary=bytes.subarray(28+jsonLength);
  const source=await fs.readFile(path.join(process.env.EE2X_CINEMA_GAME_DIR??path.join(workspace,'Empire Earth II'),doc.extras.sourceFile));assert.equal(createHash('sha256').update(source).digest('hex'),doc.extras.sourceSha256);assert.ok(doc.images.length>0);
  function accessor(index){const a=doc.accessors[index],v=doc.bufferViews[a.bufferView],Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType],size={SCALAR:1,VEC3:3}[a.type],start=(v.byteOffset??0)+(a.byteOffset??0);return new Type(binary.buffer.slice(binary.byteOffset+start,binary.byteOffset+start+a.count*size*Type.BYTES_PER_ELEMENT));}
  const scene=new THREE.Scene(),asset={root:new THREE.Group(),rig:new THREE.Group(),parts:[],baseDisplayY:.35},bounds=new THREE.Box3();let triangles=0,disposals=0;
  asset.root.add(asset.rig);asset.root.position.y=.35;scene.add(asset.root);
  for(const mesh of doc.meshes)for(const primitive of mesh.primitives){const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(accessor(primitive.attributes.POSITION),3));geometry.setIndex(new THREE.BufferAttribute(accessor(primitive.indices),1));geometry.computeBoundingBox();bounds.union(geometry.boundingBox);triangles+=geometry.index.count/3;const part=new THREE.Group(),material=new THREE.MeshStandardMaterial(),node=new THREE.Mesh(geometry,material);node.name=mesh.name;part.add(node);asset.rig.add(part);asset.parts.push({g:part});geometry.addEventListener('dispose',()=>disposals++);material.addEventListener('dispose',()=>disposals++);}
  asset.displayBounds=bounds;asset.kind=['ticonderoga','type055'].includes(id)?'naval':id==='leopard2a6'?'armor':'aircraft';
  const meta={id,category:asset.kind==='aircraft'?'航空':asset.kind==='naval'?'海军':'陆地',kind:asset.kind,name:id},cinema=createEquipmentCinema(scene,asset,meta),camera=new THREE.PerspectiveCamera(35,16/9,.15,1800);
  assert.ok(cinema);const launches=[];
  for(const scale of [.7,2])for(const [w,h] of [[1920,1080],[1280,720],[960,540],[480,640]]){
    asset.root.scale.setScalar(scale);asset.root.position.set(0,.35,0);asset.root.quaternion.identity();
    for(let t=0;t<cinema.duration;t+=.2){const state=cinema.sampleAt(t,{solo:asset.kind==='aircraft'}),frame=cinema.cameraFrame({width:w,height:h,aspect:w/h,fullView:true});finite(frame.position);finite(frame.target);assert.ok(frame.distance>0);assert.ok(frame.position.distanceTo(frame.target)>.1);camera.position.copy(frame.position);camera.lookAt(frame.target);camera.updateMatrixWorld(true);cinema.orientToCamera(camera);report.cameraSamples++;for(const launch of cinema.launches)if(launch.active){finite(launch.world);finite(launch.tangent);report.trajectorySamples++;}assert.ok(Number.isInteger(state.missiles));}
  }
  cinema.sampleAt(23.1,{solo:asset.kind==='aircraft'});const position=cinema.launches.map(l=>l.world.clone());cinema.sampleAt(5);cinema.sampleAt(23.1,{solo:asset.kind==='aircraft'});cinema.launches.forEach((l,i)=>{if(l.active)assert.ok(l.world.distanceTo(position[i])<1e-7);});
  const paused=cinema.time;cinema.update(2,{animated:false,solo:asset.kind==='aircraft'});assert.equal(cinema.time,paused);
  assert.equal(cinema.sampleAt(23,{reduced:true}).missiles,0);assert.ok(cinema.launches.every(l=>!l.group.visible&&!l.smoke.visible));
  cinema.seek(.5);assert.equal(cinema.time,cinema.duration*.5);cinema.replay();assert.equal(cinema.time,0);
  for(const shot of cinema.shots){cinema.setShot(shot.id);assert.equal(cinema.cameraFrame({aspect:16/9}).shot,shot.id);}cinema.setShot('invalid');assert.equal(cinema.shot,'auto');
  if(asset.kind==='naval'){
    assert.equal(cinema.launches.length,0);
    assert.equal(cinema.escorts.length,2);
    assert.ok(cinema.escorts[0].position.x<0 && cinema.escorts[1].position.x>0);
    for(const escort of cinema.escorts){
      assert.equal(escort.children.length,asset.rig.children.length);
      assert.equal(escort.children[0].children[0].geometry,asset.rig.children[0].children[0].geometry);
    }
  }
  if(asset.kind==='aircraft'){
    const drop=sampleMissile('air',.3,new THREE.Vector3(),10);assert.ok(drop.position.y<0&&!drop.ignited);assert.ok(sampleMissile('air',.6,new THREE.Vector3(),10).ignited);
    const formation=createAircraftFormation(scene,asset);let frame=formation.update(0,{complete:true,camera,cinematicTime:23,scale:2,baseY:.35});assert.equal(frame.count,5);assert.equal(frame.time,23);frame=formation.update(1,{complete:true,camera,cinematicTime:23,animated:false});assert.equal(frame.time,23);formation.dispose();assert.equal(disposals,0);
  }
  if(id==='leopard2a6'){
    const roles=new Set();let outTriangles=0,finalError=0;
    for(const part of asset.parts){const original=part.g.children[0],name=original.name;original.name=/^main:[12]$/.test(name)?'track / '+name:/^canopy/.test(name)?'turret / '+name:/^psp_1/.test(name)?'gun / '+name:name;for(const mesh of splitTankRunningGear(Object.assign(original.clone(),{geometry:original.geometry.clone()}))){const plan=tankAssemblyPlan(mesh.name,indexedBounds(mesh.geometry));roles.add(plan.role);const group=new THREE.Group();mesh.position.copy(plan.at).negate();group.add(mesh);for(let i=0;i<=40;i++){poseTankPart({g:group,...plan},i/40);finite(group.position);finite(group.quaternion);}group.updateMatrixWorld(true);const a=new THREE.Vector3(),b=new THREE.Vector3();for(const i of new Set(mesh.geometry.index.array)){a.fromBufferAttribute(mesh.geometry.attributes.position,i);b.copy(a).applyMatrix4(mesh.matrixWorld);finalError=Math.max(finalError,a.distanceTo(b));}outTriangles+=mesh.geometry.index.count/3;}}
    assert.equal(outTriangles,triangles);assert.ok(finalError<1e-6);for(const role of ['hull','track','wheel','turret','gun'])assert.ok(roles.has(role));report.tankAssembly={roles:[...roles],triangles,outTriangles,finalError};
  }
  cinema.dispose();cinema.dispose();assert.equal(disposals,0);assert.equal(scene.children.length,1);report.models.push({id,triangles,textures:doc.images.length,sourceHashUnchanged:true,launches,ownedResourcesReleased:true,sharedResourcesPreserved:true});
  asset.root.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
}
report.passed=true;await fs.writeFile(path.join(evidence,'cinema-verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,models:report.models.length,cameraSamples:report.cameraSamples,trajectorySamples:report.trajectorySamples,tankAssembly:report.tankAssembly}));
