import * as THREE from 'three';

/** 按实际索引计算范围，避免未使用的共享顶点影响部件枢轴。 */
export function indexedBounds(geometry){
  const bounds=new THREE.Box3(),point=new THREE.Vector3(),position=geometry.attributes.position,index=geometry.index;
  if(index){const used=new Set(index.array);for(const i of used)bounds.expandByPoint(point.fromBufferAttribute(position,i));}
  else for(let i=0;i<position.count;i++)bounds.expandByPoint(point.fromBufferAttribute(position,i));
  return bounds;
}

/** 原模型将左右轮/履带合在同一网格；按原三角面分组，既不切面也不改顶点。 */
export function splitTankRunningGear(mesh,force=false){
  if((!force&&!/track|wheel/i.test(mesh.name))||!mesh.geometry.index)return [mesh];
  const index=mesh.geometry.index.array,position=mesh.geometry.attributes.position,left=[],right=[];
  for(let i=0;i<index.length;i+=3){const a=index[i],b=index[i+1],c=index[i+2];((position.getX(a)+position.getX(b)+position.getX(c))<0?left:right).push(a,b,c);}
  if(!left.length||!right.length)return [mesh];
  const result=[left,right].map((indices,i)=>{const part=mesh.clone();part.name=`${mesh.name} / ${i?'right':'left'}`;part.geometry=mesh.geometry.clone();part.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices),1));return part;});
  mesh.geometry.dispose();return result;
}

/** 单网格地面模型按原三角面四向分组，不切割面、不改动原UV。 */
export function splitGroundSurfaces(mesh,modelBounds){
  const geometry=mesh.geometry,position=geometry.attributes.position,index=geometry.index?.array,
    center=modelBounds.getCenter(new THREE.Vector3()),size=modelBounds.getSize(new THREE.Vector3()),groups=new Map();
  for(let i=0;i<(index?.length??position.count);i+=3){
    const ids=index?[index[i],index[i+1],index[i+2]]:[i,i+1,i+2];
    const x=(ids.reduce((sum,j)=>sum+position.getX(j),0)/3-center.x)/Math.max(size.x,.001),
      z=(ids.reduce((sum,j)=>sum+position.getZ(j),0)/3-center.z)/Math.max(size.z,.001);
    const direction=Math.abs(x)>Math.abs(z)?(x<0?'left':'right'):(z<0?'rear':'front');
    if(!groups.has(direction))groups.set(direction,[]);groups.get(direction).push(...ids);
  }
  const result=[];
  for(const [direction,indices] of groups){const part=mesh.clone();part.name=`${mesh.name} / assembly-${direction}`;part.geometry=geometry.clone();part.geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(indices),1));result.push(part);}
  geometry.dispose();return result;
}

/** 与99A保持相同的低位水平汇聚、弧线和落位节奏，避免通用模型从上方掉落。 */
export function groundAssemblyPlan(name,bounds,modelBounds,index){
  const at=bounds.getCenter(new THREE.Vector3()),center=modelBounds.getCenter(new THREE.Vector3()),size=modelBounds.getSize(new THREE.Vector3()),partSize=bounds.getSize(new THREE.Vector3()),
    splitDirection=name.match(/\/ assembly-(left|right|front|rear)$/)?.[1],
    gun=!splitDirection&&(/paoguan|barrel|muzzle|gun/i.test(name)||partSize.x<size.x*.45&&partSize.z>size.z*.3&&at.z>center.z+size.z*.08),turret=!splitDirection&&!gun&&/paota|turret/i.test(name),
    direction=splitDirection??(turret?'left':gun?'front':Math.abs(at.x-center.x)>size.x*.17?(at.x<center.x?'left':'right'):at.z>center.z+size.z*.1?'front':'rear'),
    plans={left:{offset:[-3.25,.05,-.7],start:.14,end:.65,yaw:-.07},right:{offset:[3.25,.05,.7],start:.19,end:.7,yaw:.07},rear:{offset:[.7,.18,-3.25],start:.015,end:.44,yaw:.07},front:{offset:[1.2,.22,3.4],start:.48,end:.96,yaw:.065}},
    plan=turret?{offset:[-2.5,1.25,-2.35],start:.48,end:.87,yaw:-.14}:plans[direction],offset=new THREE.Vector3(...plan.offset),stagger=(index%3)*.012;
  return {at,offset,start:plan.start+stagger,end:plan.end+stagger,role:direction,bend:new THREE.Vector3(-offset.z,0,offset.x).normalize().multiplyScalar(.23),rotation:new THREE.Quaternion().setFromEuler(new THREE.Euler(0,plan.yaw,0))};
}

export function tankAssemblyPlan(name,bounds){
  const center=bounds.getCenter(new THREE.Vector3()),side=center.x<0?-1:1,row=THREE.MathUtils.clamp((center.z+4.1)/6.2,0,1);
  let role,offset,start,end,rotation;
  if(/track/i.test(name)){
    role='track';offset=new THREE.Vector3(side*3.25,.025,side*.7);start=side<0?.38:.42;end=side<0?.74:.78;rotation=new THREE.Euler(0,side*.045,0);
  }else if(/wheel/i.test(name)){
    role='wheel';offset=new THREE.Vector3(side*(2.6+(1-row)*.5),.05,(row-.5)*2.7+side*.35);start=.12+(1-row)*.15+(side>0?.025:0);end=start+.32;rotation=new THREE.Euler(side*.28,0,0);
  }else if(/paota|turret/i.test(name)){
    role='turret';offset=new THREE.Vector3(-2.5,1.25,-2.35);start=.48;end=.87;rotation=new THREE.Euler(0,-.14,.025);
  }else if(/paoguan|barrel|gun/i.test(name)){
    role='gun';offset=new THREE.Vector3(1.2,.22,3.4);start=.66;end=.98;rotation=new THREE.Euler(.04,.065,0);
  }else{
    role='hull';offset=new THREE.Vector3(.7,.18,-3.25);start=.015;end=.4;rotation=new THREE.Euler(0,.07,0);
  }
  const bend=new THREE.Vector3(-offset.z,0,offset.x).normalize().multiplyScalar(role==='wheel'?.12:.23);
  return {at:center,offset,start,end,role,bend,rotation:new THREE.Quaternion().setFromEuler(rotation)};
}

const identity=new THREE.Quaternion();
export function poseTankPart(part,progress){
  const t=THREE.MathUtils.clamp((progress-part.start)/(part.end-part.start),0,1),smooth=x=>x*x*x*(x*(x*6-15)+10);
  const e=t<.8?smooth(t/.8)*.92:.92+smooth((t-.8)/.2)*.08;
  part.g.position.copy(part.at).addScaledVector(part.offset,1-e).addScaledVector(part.bend,Math.sin(Math.PI*t)*(1-e));
  part.g.quaternion.copy(part.rotation).slerp(identity,e);
}
