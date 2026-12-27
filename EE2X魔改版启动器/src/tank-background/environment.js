import * as THREE from 'three';
import { box, cylinder, batch } from './tank.js';
import { seededRandom } from './materials.js';
import {createServiceEnvironment} from '../model-library/service-environment.js';

function ring(scene,mat,radius,width,y){const m=new THREE.Mesh(new THREE.RingGeometry(radius-width/2,radius+width/2,192),mat);m.rotation.x=-Math.PI/2;m.position.y=y;m.receiveShadow=true;m.userData.industrialLabel=true;scene.add(m);return m;}
function label(scene,text,size,pos,rot,opacity=.6){const c=document.createElement('canvas');c.width=1024;c.height=256;const ctx=c.getContext('2d'),t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;const m=new THREE.Mesh(new THREE.PlaneGeometry(size,size/4),new THREE.MeshStandardMaterial({map:t,transparent:true,depthWrite:false,roughness:.9,metalness:.2}));m.position.set(...pos);m.rotation.set(...rot);m.userData.setText=value=>{ctx.clearRect(0,0,1024,256);ctx.fillStyle=`rgba(151,184,196,${opacity})`;ctx.textAlign='center';let font=108;ctx.font=`500 ${font}px "Microsoft YaHei","Segoe UI",sans-serif`;while(ctx.measureText(value).width>960&&font>23){font-=2;ctx.font=`500 ${font}px "Microsoft YaHei","Segoe UI",sans-serif`;}ctx.fillText(value,512,161);t.needsUpdate=true;};m.userData.setText(text);m.userData.industrialLabel=true;scene.add(m);return m;}

export function createEnvironment(scene,M){
  scene.background=new THREE.Color(0x090f16);scene.fog=new THREE.FogExp2(0x090f16,.027);
  const stage=new THREE.Group();scene.add(stage);
  box(stage,M.floor,[65,.24,65],[0,-.44,0],[0,0,0],0);
  // 地面分缝、远端检修沟与墙面真实几何。
  for(let i=-6;i<=6;i++){
    box(stage,M.black,[.018,.01,55],[i*4,-.312,0],[0,0,0],0);
    box(stage,M.black,[55,.01,.018],[0,-.312,i*4],[0,0,0],0);
  }
  cylinder(stage,M.darkSteel,6.45,.32,[0,-.12,0],[0,0,0],160);
  cylinder(stage,M.deck,6.3,.31,[0,.17,0],[0,0,0],160);
  ring(stage,M.edges,6.28,.035,.331);
  ring(stage,M.black,6.04,.04,.333);
  ring(stage,M.darkSteel,5.65,.035,.334);
  ring(stage,M.black,4.7,.025,.335);
  const subtleLight=new THREE.MeshStandardMaterial({color:0x8cb8bf,emissive:0x478a99,emissiveIntensity:1.8,toneMapped:false});
  for(let i=0;i<96;i++){
    const a=i/96*Math.PI*2;
    box(stage,i%8===0?M.edges:M.darkSteel,[i%8===0?.024:.012,.008,i%8===0?.23:.1],[Math.sin(a)*5.88,.336,Math.cos(a)*5.88],[0,a,0],0);
  }
  for(let i=0;i<24;i++){
    const a=i/24*Math.PI*2,geom=new THREE.TorusGeometry(6.395,.018,6,12,Math.PI/24);
    const line=new THREE.Mesh(geom,i%3===0?subtleLight:M.darkSteel);line.rotation.set(Math.PI/2,0,a);line.position.y=-.015;stage.add(line);
    const x=Math.sin(a)*6.16,z=Math.cos(a)*6.16;
    cylinder(stage,M.edges,.036,.015,[x,.34,z],[0,0,0],6);
  }
  // 四块承重点、检修板与限位纹理。
  for(let s of [-1,1])for(let z of [-2.4,2.4]){
    box(stage,M.darkSteel,[.9,.03,1.2],[s*1.58,.343,z]);
    for(let k=0;k<5;k++)box(stage,M.edges,[.65,.01,.02],[s*1.58,.363,z-.42+k*.21],[0,0,0],0);
  }
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2;
    const plate=new THREE.Group();plate.position.set(Math.sin(a)*4.95,.346,Math.cos(a)*4.95);plate.rotation.y=a;
    box(plate,M.armorDark,[.82,.018,.32],[0,0,0]);
    for(let k=0;k<6;k++)box(plate,k%2?M.darkSteel:M.edges,[.075,.008,.24],[-.31+k*.125,.013,0],[0,-.3,0],0);
    batch(plate);stage.add(plate);
  }
  // 检视镜头可绕到车间外侧；背面剔除的布景墙避免将整台坦克挡黑。
  const rearWall=new THREE.Mesh(new THREE.PlaneGeometry(45,12),M.wall);rearWall.position.set(0,5.5,-12.7);rearWall.receiveShadow=true;stage.add(rearWall);
  const sideWall=new THREE.Mesh(new THREE.PlaneGeometry(38,12),M.wall);sideWall.position.set(-14.7,5.5,-1);sideWall.rotation.y=Math.PI/2;sideWall.receiveShadow=true;stage.add(sideWall);
  for(let i=-3;i<=3;i++){
    box(stage,M.black,[.05,9,.05],[i*4,4.5,-12.68],[0,0,0],0);
    box(stage,M.darkSteel,[.22,9,.25],[i*4,4.5,-12.55],[0,0,0],0);
    box(stage,M.darkSteel,[3.75,.1,.1],[i*4+2,2.1,-12.58],[0,0,0],0);
  }
  for(let x of [-11,-6,6,11]){
    box(stage,M.darkSteel,[.38,10,.5],[x,4.5,-9.2],[0,0,0],0);
    box(stage,M.black,[.7,.2,.9],[x,-.18,-9.2]);
    box(stage,subtleLight,[.035,3.8,.03],[x+.21,3.6,-8.93],[0,0,0],0);
  }
  for(let x of [-7,7]){
    box(stage,M.black,[.25,.3,19],[x,10.8,0]);
    box(stage,M.darkSteel,[.7,.18,6],[x*.58,10.4,-2],[0,0,0],0);
    box(stage,subtleLight,[.45,.025,5.7],[x*.58,10.28,-2],[0,0,0],0);
  }
  // 细长灯轨形成坦克装甲上的可读高光，不使用大面积高饱和霓虹。
  for(let x of [-9,9])box(stage,subtleLight,[.045,.015,20],[x,-.295,0],[0,0,0],0);
  batch(stage);
  const equipmentZh=label(scene,'99A 主战坦克',6.2,[-2.8,5.4,-12.37],[0,0,0],.53);
  const equipmentEn=label(scene,'TYPE 99A MAIN BATTLE TANK',6.8,[-2.8,4.55,-12.36],[0,0,0],.38);
  const equipmentCode=label(scene,'ZTZ-99A',2.6,[0,.344,4.6],[-Math.PI/2,0,Math.PI],.6);
  label(scene,'YH / EXHIBIT COLLECTION',2,[3.9,.344,0],[-Math.PI/2,0,-Math.PI/2],.38);
  scene.add(new THREE.HemisphereLight(0xbdcdd9,0x151e27,.55));
  const key=new THREE.SpotLight(0xe7efff,550,36,.64,.9,2);key.position.set(1.5,10,5);key.target.position.set(0,.7,0);key.castShadow=true;key.shadow.mapSize.set(2048,2048);key.shadow.bias=-.00015;key.shadow.normalBias=.025;key.shadow.camera.near=.5;key.shadow.camera.far=28;key.shadow.blurSamples=12;key.shadow.radius=4;scene.add(key,key.target);
  const rim=new THREE.SpotLight(0x82b9d0,700,35,.75,1,2);rim.position.set(-7,7,-5);rim.target.position.set(0,1,0);scene.add(rim,rim.target);
  const fill=new THREE.RectAreaLight(0xc8dfdd,3,7,3);fill.position.set(5,5,-1);fill.lookAt(0,1,0);scene.add(fill);
  const front=new THREE.RectAreaLight(0xd9dede,2,5,4);front.position.set(-3,5,8);front.lookAt(0,1,0);scene.add(front);
  const back=new THREE.PointLight(0x5c95b7,100,20,2);back.position.set(0,4,-10);scene.add(back);
  const assemblyFill=new THREE.RectAreaLight(0xc5d4df,3,7,4);assemblyFill.position.set(4,6.5,7);assemblyFill.lookAt(0,1.8,0);scene.add(assemblyFill);
  const rand=seededRandom(990),positions=[],speeds=[];
  for(let i=0;i<160;i++){positions.push((rand()-.5)*22,.8+rand()*7,(rand()-.5)*20);speeds.push(.02+rand()*.05);}
  const particlesGeo=new THREE.BufferGeometry();particlesGeo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  const particleMat=new THREE.PointsMaterial({color:0x9bc5d3,size:.017,transparent:true,opacity:.26,depthWrite:false,blending:THREE.AdditiveBlending});
  const particles=new THREE.Points(particlesGeo,particleMat);scene.add(particles);
  const serviceEnvironment=createServiceEnvironment(scene,{basin:14});
  const studioLights=scene.children.filter(o=>o.isLight&&o.name!='scene-climate-sun');
  const labels=scene.children.filter(o=>o.userData.industrialLabel);
  return {key,particles,dispose:serviceEnvironment.dispose,setHull:serviceEnvironment.setHull,setAngle:serviceEnvironment.setAngle,setOcean(value){serviceEnvironment.setOcean(value);studioLights.forEach(light=>light.visible=!value);},setService(value,epoch=14){stage.visible=value==='ground';labels.forEach(o=>o.visible=value==='ground');particles.visible=value==='ground';serviceEnvironment.setService(value,epoch);if(value==='ground'){scene.background=new THREE.Color(0x090f16);scene.backgroundIntensity=1;scene.fog=new THREE.FogExp2(0x090f16,.027);}},setEquipment(zh,en,code){equipmentZh.userData.setText(zh);equipmentEn.userData.setText(en);equipmentCode.userData.setText(code);},update(dt,progress=1){serviceEnvironment.update(dt);assemblyFill.intensity=3*(1-THREE.MathUtils.smoothstep(progress,.55,.96));if(!particles.visible)return;const p=particlesGeo.attributes.position;for(let i=0;i<p.count;i++){p.array[i*3+1]+=speeds[i]*dt;if(p.array[i*3+1]>8)p.array[i*3+1]=.8;}p.needsUpdate=true;}};
}







