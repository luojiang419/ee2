import * as THREE from 'three';
import {skyRadiance} from './scene-atmosphere.js';
import {MAX_FLEET_SHIPS} from './carrier-fleet-layout.js';

/** 海上航行布景：多尺度波面、碎浪、舰艏浪与随航向展开的尾流。 */
export function createOpenOcean(skyUniforms){
  const uniforms={...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),...skyUniforms,time:{value:0},ships:{value:Array.from({length:MAX_FLEET_SHIPS},()=>new THREE.Vector4(0,0,0,0))}};
  const material=new THREE.ShaderMaterial({lights:true,uniforms,vertexShader:`
    #include <common>
    #include <shadowmap_pars_vertex>
    uniform float time;varying vec3 world;
    void main(){vec3 p=position;vec2 q=vec2(p.x,-p.y);
      p.z+=.034*sin(dot(q,vec2(.72,.43))+time*.8)+.021*sin(dot(q,vec2(-1.3,.65))-time*1.1)+.009*sin(dot(q,vec2(2.5,1.9))+time*1.4);
      vec4 worldPosition=modelMatrix*vec4(p,1.);
      vec3 transformedNormal=normalize(normalMatrix*normal);
      #include <shadowmap_vertex>
      world=worldPosition.xyz;gl_Position=projectionMatrix*viewMatrix*worldPosition;
    }`,fragmentShader:`
    #include <common>
    ${skyRadiance}
    #include <packing>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    uniform float time;uniform vec4 ships[${MAX_FLEET_SHIPS}];varying vec3 world;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    float resolved(float phase){return 1.-smoothstep(.9,2.6,fwidth(phase));}
    float filteredNoise(vec2 p){float footprint=max(length(dFdx(p)),length(dFdy(p)));return mix(.5,noise(p),1.-smoothstep(.55,1.5,footprint));}
    void main(){
      vec2 p=world.xz;
      // 浪脊直接参与漫反射与颜色：俯视时也可读，不只依赖掠射高光。
      // 高频按实际像素足迹衰减，拉远时保留中尺度浪线，避免闪烁和摩尔纹。
      float swell=dot(p,vec2(2.7,1.2))-time*1.25+.75*sin(p.y*.75+time*.1);
      vec2 wind=vec2(dot(p,vec2(.88,.47)),dot(p,vec2(-.47,.88))),drift=vec2(time*.04,-time*.35);
      vec2 warp=vec2(noise(wind*.7+drift*.05),noise(wind*.8+11.-drift*.05))-.5;
      float primary=filteredNoise((wind+warp*.4)*vec2(1.4,5.2)+drift);
      float secondary=filteredNoise((wind+warp*.65)*vec2(4.1,9.2)-drift*.7);
      float fine=filteredNoise(wind*vec2(10.,18.)+drift*2.);
      float seaField=primary*.68+secondary*.24+fine*.08;
      float ripple=dot(p,vec2(16.,8.5))-time*2.8+.32*sin(swell);
      float rippleResolved=resolved(ripple);
      // 不规则风浪的屏幕导数法线，避免交叉正弦生成整齐的条纹/圆点阵列。
      float baseHeight=.034*sin(dot(p,vec2(.72,.43))+time*.8)+.021*sin(dot(p,vec2(-1.3,.65))-time*1.1)+.009*sin(dot(p,vec2(2.5,1.9))+time*1.4);
      // 法线从连续浪高计算，避免把远处稀疏网格的三角面照成亮斑。
      vec3 surface=vec3(p.x,baseHeight+(seaField-.5)*.032+.0015*sin(ripple)*rippleResolved,p.y);
      vec3 n=normalize(cross(dFdx(surface),dFdy(surface)));if(n.y<0.)n=-n;
      vec3 eye=normalize(cameraPosition-world),light=normalize(vec3(-.45,.85,.32));
      vec3 sunTint=vec3(1.);
      #if NUM_DIR_LIGHTS > 0
        light=inverseTransformDirection(directionalLights[0].direction,viewMatrix);
        sunTint=directionalLights[0].color;
      #endif
      float fresnel=pow(1.-max(0.,dot(n,eye)),3.5),small=filteredNoise(p*9.+vec2(time*.12,-time*.55));
      // 低频水色只作轻微变化，防止高空视角变成模糊的云团色斑。
      vec3 color=mix(vec3(.012,.061,.086),vec3(.026,.117,.141),.48+(noise(p*.12+time*.02)-.5)*.12);
      float bands=.02*sin(swell)+.3*(seaField-.5)+.018*sin(ripple)*rippleResolved;
      color*=.86+max(0.,dot(n,light))*.17+bands;
      float crest=smoothstep(.58,.78,seaField);
      float broken=filteredNoise(p*2.3+vec2(time*.06,-time*.22));
      color+=vec3(.012,.022,.027)*crest*smoothstep(.3,.72,broken)*.8;
      vec3 reflected=reflect(-eye,n);
      reflected.y=max(.012,reflected.y);
      vec3 reflection=skyRadiance(normalize(reflected));
      vec3 horizon=skyRadiance(normalize(vec3(-eye.x,.004,-eye.z)));
      // 波面反射同一片天空；保留深水吸收色，掠射角更多反映天光。
      color*=mix(.14,1.,day)*(1.-.55*cover)*(1.-.6*dusk);
      color=mix(color,reflection*(.44+.20*fresnel),.24+.53*fresnel);
      color+=sunTint*pow(max(0.,dot(n,normalize(eye+light))),72.)*.32*small;
      float foam=crest*smoothstep(.7,.9,broken)*.045,edge=max(length(dFdx(p)),length(dFdy(p)))*.65;
      for(int i=0;i<${MAX_FLEET_SHIPS};i++){
        vec4 ship=ships[i];vec2 q=p-ship.xy;float width=ship.z,halfLength=ship.w;
        if(width<=0.)continue;
        float aft=-q.y-halfLength,fade=(1.-smoothstep(2.,26.,aft))*smoothstep(-.2,.8,aft);
        float fork=abs(abs(q.x)-(width+max(0.,aft)*.18));
        float wake=1.-smoothstep(.02,.34+max(0.,aft)*.018+edge,fork);
        float trail=1.-smoothstep(width*.4,width*1.6+max(0.,aft)*.07,abs(q.x));
        float churn=filteredNoise(vec2(q.x*9.,aft*5.-time*2.8))*.55+filteredNoise(vec2(q.x*2.1,aft*1.6-time*.7))*.45;
        foam+=fade*(wake*.22+trail*.16)*smoothstep(.27,.75,churn);
        float bow=length(vec2(q.x/max(.2,width), (q.y-halfLength+.25)/.65));
        foam+=(1.-smoothstep(.8,1.25,bow))*.26*small;
      }
      foam+=smoothstep(.87,.99,small)*.017;
      color=mix(color,mix(horizon,reflection,.4)*.82,clamp(foam,0.,.5));
      // 水面保留环境散射，阳光与浪尖的高光随真实船体和机翼遮挡一起减弱。
      color*=mix(vec3(.28,.36,.46),vec3(1.),getShadowMask());
      float haze=(1.-exp(-length(cameraPosition.xz-world.xz)*.0018))*pow(1.-abs(eye.y),1.8);color=mix(color,horizon,haze);
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const geometry=new THREE.PlaneGeometry(1600,1600,256,256),positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++)for(const axis of ['X','Y']){const value=positions[`get${axis}`](i);positions[`set${axis}`](i,Math.sign(value)*800*(Math.abs(value)/800)**2);}
  const mesh=new THREE.Mesh(geometry,material);mesh.rotation.x=-Math.PI/2;mesh.position.y=.08;mesh.name='carrier-open-ocean';mesh.receiveShadow=true;mesh.frustumCulled=false;
  return {mesh,setShips(values){if(values.length>MAX_FLEET_SHIPS)throw new RangeError('海面舰船数超过尾流容量');uniforms.ships.value.forEach((target,i)=>target.set(...(values[i]??[0,0,0,0])));},setTime(seconds){uniforms.time.value=seconds;},update(dt){uniforms.time.value+=dt;},dispose(){geometry.dispose();material.dispose();}};
}
