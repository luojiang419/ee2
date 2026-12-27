import * as THREE from 'three';

// 同一片天空随观察方向取样，海平线、空中镜头和手动旋转共用云层。
export const skyRadiance=`uniform vec3 sun;uniform float day,dusk,cover,skyTime;
      float skyHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float skyNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
        return mix(mix(skyHash(i),skyHash(i+vec2(1,0)),f.x),mix(skyHash(i+vec2(0,1)),skyHash(i+1.),f.x),f.y);}
      vec3 skyRadiance(vec3 ray){float h=max(ray.y,0.);
        vec3 horizon=mix(vec3(.035,.055,.11),vec3(.34,.57,.78),day);
        horizon=mix(horizon,vec3(.99,.43,.19),dusk*.83);
        vec3 zenith=mix(vec3(.004,.011,.035),vec3(.075,.33,.65),day);
        horizon=mix(horizon,mix(vec3(.035,.043,.064),vec3(.32,.35,.39),day),cover*.8);
        vec3 color=mix(horizon,zenith,smoothstep(0.,.46,h));
        vec2 p=ray.xz/(h+.085)*1.45+skyTime*.004;
        float field=skyNoise(p)*.55+skyNoise(p*2.1)*.28+skyNoise(p*4.2)*.13+skyNoise(p*8.4)*.04;
        float cloud=smoothstep(.39-cover*.21,.67-cover*.12,field)*smoothstep(-.025,.09,ray.y);
        color=mix(color,mix(vec3(.065,.075,.13),mix(mix(vec3(.98,.94,.85),vec3(.96,.58,.37),dusk),vec3(.39,.46,.54),cover),day),cloud);
        color+=vec3(1.,.78,.48)*pow(max(dot(sun,ray),0.),380.)*(1.-cover)*day*(1.-cloud);
        return color;
      }`;

export function createAtmosphere(scene){
  const uniforms={sun:{value:new THREE.Vector3()},day:{value:1},dusk:{value:0},cover:{value:0},skyTime:{value:0}};
  scene.userData.skyUniforms=uniforms;
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms,
    vertexShader:`varying vec3 dir;
      void main(){dir=position;vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);gl_Position=clip.xyww;}`,
    fragmentShader:`varying vec3 dir;${skyRadiance}
      void main(){vec3 color=skyRadiance(normalize(dir));
        gl_FragColor=vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;sky.renderOrder=-1000;scene.add(sky);
  const sun=new THREE.DirectionalLight(0xffffff,1);sun.name='scene-climate-sun';scene.add(sun);
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.normalBias=.014;
  sun.shadow.bias=-.00012;
  let weather='clear',exposure=1;
  const forward=new THREE.Vector3();
  const count=1200,seeds=new Float32Array(count*3);
  for(let i=0;i<seeds.length;i++)seeds[i]=Math.random()*48-24;
  const particles=new THREE.Group();scene.add(particles);
  const rain=new THREE.LineSegments(new THREE.BufferGeometry(),new THREE.LineBasicMaterial({color:0xaecee0,transparent:true,opacity:.47,depthWrite:false}));
  const snow=new THREE.Points(new THREE.BufferGeometry(),new THREE.PointsMaterial({color:0xf5faff,size:.085,transparent:true,opacity:.86,depthWrite:false}));
  for(const [object,vertices] of [[rain,count*2],[snow,count]]){
    object.geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(vertices*3),3).setUsage(THREE.DynamicDrawUsage));
    object.frustumCulled=false;particles.add(object);
  }
  function set({hour,weather:next},service,scale){
    weather=next;sky.visible=service!=='ground';
    const angle=(hour-6)*Math.PI/12,alt=Math.sin(angle);
    const daylight=THREE.MathUtils.smoothstep(alt,-.19,.48);
    const twilight=Math.exp(-Math.pow(alt/.46,2));
    uniforms.day.value=daylight;uniforms.dusk.value=twilight;
    uniforms.cover.value=weather==='clear'?0:weather==='snow'?.7:.95;
    uniforms.sun.value.set(Math.cos(angle),alt,.32).normalize();
    const span=38*scale;
    sun.position.copy(uniforms.sun.value);
    sun.position.y=Math.max(.085,sun.position.y);
    sun.position.normalize().multiplyScalar(span*2.5);
    sun.castShadow=service==='naval';
    sun.shadow.intensity=THREE.MathUtils.smoothstep(alt,-.05,.14)*(1-.9*uniforms.cover.value);
    Object.assign(sun.shadow.camera,{left:-span,right:span,top:span,bottom:-span,near:.1,far:span*5});
    sun.shadow.camera.updateProjectionMatrix();
    sun.color.set(0xffffff).lerp(new THREE.Color(0xffab65),twilight);
    sun.intensity=(.12+daylight*1.35)*(1-uniforms.cover.value*.70);
    exposure=(.27+.73*daylight)*(1-uniforms.cover.value*.22);
    rain.visible=weather==='rain';snow.visible=weather==='snow';particles.visible=rain.visible||snow.visible;
  }
  return {set,setShadowSize(size){
    if(sun.shadow.mapSize.x===size)return;
    sun.shadow.mapSize.set(size,size);
    sun.shadow.map?.dispose();sun.shadow.map=null;
  },get exposure(){return exposure;},update(dt,camera){
    uniforms.skyTime.value+=dt;
    if(!particles.visible)return;
    const raining=rain.visible, object=raining?rain:snow, pos=object.geometry.attributes.position,time=uniforms.skyTime.value;
    particles.position.copy(camera.position).addScaledVector(camera.getWorldDirection(forward),13);
    for(let i=0;i<count;i++){
      const x=seeds[i*3]+(raining?0:Math.sin(time*.7+i)*.65);
      const y=THREE.MathUtils.euclideanModulo(seeds[i*3+1]-time*(raining?14:1.35),48)-24;
      const z=seeds[i*3+2],index=raining?i*2:i;
      pos.setXYZ(index,x,y,z);if(raining)pos.setXYZ(index+1,x+.045,y-.46,z);
    }
    pos.needsUpdate=true;
  },dispose(){
    scene.remove(sky,sun,particles);sun.dispose();
    for(const obj of [sky,rain,snow]){obj.geometry.dispose();obj.material.dispose();}
  }};
}
