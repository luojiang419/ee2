import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {createServiceEnvironment} from './service-environment.js';

export function createArmoryEnvironment(renderer){
  const scene=new THREE.Scene();
  scene.background=null;
  scene.add(new THREE.HemisphereLight(0xdce9ed,0x1b2730,.72));
  const key=new THREE.DirectionalLight(0xe7f0f0,1.75);key.position.set(4,8,7);scene.add(key);
  const rim=new THREE.DirectionalLight(0x8ab4c8,.95);rim.position.set(-5,5,-5);scene.add(rim);
  const top=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.85,metalness:.12});
  const side=new THREE.MeshStandardMaterial({color:0xffffff,roughness:.78,metalness:.25});
  const bottom=new THREE.MeshStandardMaterial({color:0x19212a,roughness:.85});
  const geometry=new THREE.CylinderGeometry(6.38,6.5,.65,100);
  const floor=new THREE.Mesh(geometry,[side,top,bottom]);
  const turntable=new THREE.Group();scene.add(turntable);
  floor.position.y=-.005;floor.rotation.y=Math.PI;floor.receiveShadow=true;turntable.add(floor);
  const serviceEnvironment=createServiceEnvironment(scene);
  const pmrem=new THREE.PMREMGenerator(renderer),room=new RoomEnvironment(),target=pmrem.fromScene(room,.04);
  scene.environment=target.texture;scene.environmentIntensity=.6;room.dispose();pmrem.dispose();
  const loader=new THREE.TextureLoader(),cache=new Map(),loaded=new Set();
  let disposed=false,themeToken=0;
  function setService(service,epoch=14){
    floor.visible=service==='ground';serviceEnvironment.setService(service,epoch);
    if(service==='ground'){scene.background=null;scene.backgroundIntensity=1;scene.fog=null;}
  }
  function texture(url){
    if(!cache.has(url))cache.set(url,loader.loadAsync(url).then(t=>{
      if(disposed){t.dispose();throw new DOMException('展台已关闭','AbortError');}
      t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
      loaded.add(t);return t;
    }).catch(error=>{cache.delete(url);throw error;}));
    return cache.get(url);
  }
  async function setTheme(theme){
    if(disposed||!theme)return false;
    const token=++themeToken;
    const [topMap,sideMap]=await Promise.all([texture(theme.topTexture),texture(theme.sideTexture)]);
    if(disposed||token!==themeToken)return false;
    top.map=topMap;side.map=sideMap;
    top.roughness=theme.roughness;side.roughness=Math.max(.38,theme.roughness-.08);
    top.metalness=theme.metalness;side.metalness=Math.min(.65,theme.metalness+.12);
    top.needsUpdate=true;side.needsUpdate=true;
    return true;
  }
  function dispose(){
    if(disposed)return;disposed=true;themeToken++;
    serviceEnvironment.dispose();
    geometry.dispose();top.dispose();side.dispose();bottom.dispose();
    loaded.forEach(t=>t.dispose());loaded.clear();cache.clear();target.dispose();
  }
  return {scene,turntable,setTheme,setService,setHull:serviceEnvironment.setHull,setAngle:serviceEnvironment.setAngle,update:serviceEnvironment.update,dispose};
}

