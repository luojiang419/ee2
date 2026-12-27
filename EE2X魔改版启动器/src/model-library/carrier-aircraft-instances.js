import * as THREE from 'three';

/** 多机共享原游戏几何/材质，按原网格实例化，避免16架飞机产生数百个额外绘制调用。 */
export function createCarrierAirWing(parent,asset,count=16){
  asset.root.updateWorldMatrix(true,true);const inverse=asset.rig.matrixWorld.clone().invert(),bodies=[];
  asset.rig.traverseVisible(mesh=>{if(!mesh.isMesh)return;const batch=new THREE.InstancedMesh(mesh.geometry,mesh.material,count);batch.name=`J15-instanced-${mesh.name}`;batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);batch.castShadow=!mesh.material.transparent;batch.receiveShadow=true;batch.frustumCulled=false;parent.add(batch);bodies.push({batch,local:new THREE.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)});});
  const strutGeo=new THREE.CylinderGeometry(.003,.003,.085,6),wheelGeo=new THREE.CylinderGeometry(.012,.012,.009,12),strutMat=new THREE.MeshStandardMaterial({color:0x999da0,metalness:.65,roughness:.4}),rubberMat=new THREE.MeshStandardMaterial({color:0x181b1b,roughness:.9});
  const legs=new THREE.InstancedMesh(strutGeo,strutMat,count*3),wheels=new THREE.InstancedMesh(wheelGeo,rubberMat,count*3),gearParts=[];
  for(const [x,z] of [[-.07,-.08],[.07,-.08],[0,.22]])gearParts.push({leg:new THREE.Matrix4().makeTranslation(x,.013,z),wheel:new THREE.Matrix4().compose(new THREE.Vector3(x,-.028,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),Math.PI/2),new THREE.Vector3(1,1,1))});
  for(const batch of [legs,wheels]){batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);batch.castShadow=true;batch.receiveShadow=true;batch.frustumCulled=false;parent.add(batch);}
  const poseMatrix=new THREE.Matrix4(),work=new THREE.Matrix4(),gearMatrix=new THREE.Matrix4(),unit=new THREE.Vector3(1,1,1);let disposed=false;
  return {batches:bodies.map(b=>b.batch),count,drawBatches:bodies.length+2,update(poses){
    if(disposed)return;
    poses.forEach((pose,i)=>{poseMatrix.compose(pose.position,pose.quaternion,pose.scale??unit);for(const {batch,local} of bodies)batch.setMatrixAt(i,work.multiplyMatrices(poseMatrix,local));const amount=pose.gear??0;gearMatrix.makeScale(amount>.001?1:0,amount,amount>.001?1:0);gearMatrix.premultiply(poseMatrix);for(let j=0;j<3;j++){legs.setMatrixAt(i*3+j,work.multiplyMatrices(gearMatrix,gearParts[j].leg));wheels.setMatrixAt(i*3+j,work.multiplyMatrices(gearMatrix,gearParts[j].wheel));}});
    for(const {batch} of bodies)batch.instanceMatrix.needsUpdate=true;legs.instanceMatrix.needsUpdate=wheels.instanceMatrix.needsUpdate=true;
  },dispose(){if(disposed)return;disposed=true;for(const batch of [...bodies.map(b=>b.batch),legs,wheels]){parent.remove(batch);batch.dispose();}strutGeo.dispose();wheelGeo.dispose();strutMat.dispose();rubberMat.dispose();}};
}
