import * as THREE from 'three';

// 船桨、舵和螺旋桨会低于船底；按主体水平覆盖面积选船壳，而非把所有附件的最低点当船底。
export function measureHull(root){
  root.updateWorldMatrix(true,true);
  const inverse=root.matrixWorld.clone().invert(),matrix=new THREE.Matrix4(),candidate=new THREE.Box3();
  let hull=null,best=0,hullMesh=null,hullMatrix=null;
  root.traverseVisible(mesh=>{
    if(!mesh.isMesh||/sail|mast|radar|flag|oar|paddle|propell|wake|effect/i.test(mesh.name))return;
    const materials=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if(materials.every(m=>m.opacity<.1))return;
    mesh.geometry.computeBoundingBox();matrix.multiplyMatrices(inverse,mesh.matrixWorld);
    candidate.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
    const size=candidate.getSize(new THREE.Vector3()),score=size.x*size.z;
    if(score>best){best=score;hull=candidate.clone();hullMesh=mesh;hullMatrix=matrix.clone();}
  });
  if(hullMesh){
    const size=hull.getSize(new THREE.Vector3()),limit=hull.min.y+Math.min(size.y*.35,Math.max(size.x,size.z)*.13),footprint=new THREE.Box3(),point=new THREE.Vector3();
    const positions=hullMesh.geometry.attributes.position,levels=[];
    for(let i=0;i<positions.count;i++){point.fromBufferAttribute(positions,i).applyMatrix4(hullMatrix);if(point.y<=limit){footprint.expandByPoint(point);levels.push(point.y);}}
    if(levels.length>=12&&!footprint.isEmpty()){hull.min.x=footprint.min.x;hull.max.x=footprint.max.x;hull.min.z=footprint.min.z;hull.max.z=footprint.max.z;levels.sort((a,b)=>a-b);hull.draftHint=levels[Math.floor((levels.length-1)*.2)]-hull.min.y;}
  }
  return hull;
}

export function hullDraft(bounds,model=''){
  const size=bounds.getSize(new THREE.Vector3());
  // 这两套原模型把船底作为零点；按桅杆总高估算会把低矮甲板一起淹没。
  if(model==='ticonderoga')return .58/11.3*Math.max(size.x,size.z);
  if(model==='type055')return .36/11.3*Math.max(size.x,size.z);
  if(/shandong/i.test(model))return .44/11.3*Math.max(size.x,size.z);
  if(/fujian|ChinaType003|a7d28f1c2aa9a717e28a/i.test(model))return .46/11.5*Math.max(size.x,size.z);
  if(/submarine|潜艇/i.test(model))return size.y*.64;
  const length=Math.max(size.x,size.z),baseline=Math.min(size.y*.32,length*.055);
  return Math.max(baseline,Math.min(bounds.draftHint??0,size.y*.45,length*.09));
}
