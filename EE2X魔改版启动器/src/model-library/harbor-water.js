import * as THREE from 'three';


/** 有几何波面、解析法线、散射和碎波的海水；不使用完整的镜面舰体倒影。 */
export function createHarborWater(basin,level){
  const uniforms={time:{value:0},basin:{value:basin},hullHalf:{value:new THREE.Vector2(0,0)},hullAngle:{value:0}};
  const material=new THREE.ShaderMaterial({uniforms,vertexShader:`
    uniform float time; varying vec3 world;
    void main(){vec3 p=position;vec2 q=vec2(p.x,-p.y);
      float h=.026*sin(dot(q,vec2(.85,.52))+time*.65)+.015*sin(dot(q,vec2(-1.45,.8))-time*.82)+.008*sin(dot(q,vec2(2.1,1.7))+time*.94);
      p.z+=h;world=(modelMatrix*vec4(p,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
    }`,fragmentShader:`
    uniform float time;uniform float basin;uniform vec2 hullHalf;uniform float hullAngle;varying vec3 world;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
    void main(){
      vec2 p=world.xz;float a=dot(p,vec2(.85,.52))+time*.65,b=dot(p,vec2(-1.45,.8))-time*.82,c=dot(p,vec2(2.1,1.7))+time*.94;
      vec2 slope=.026*cos(a)*vec2(.85,.52)+.015*cos(b)*vec2(-1.45,.8)+.008*cos(c)*vec2(2.1,1.7);
      float small=noise(p*5.+vec2(time*.17,-time*.12));
      slope+=vec2(noise(p*3.+time*.08)-.5,noise(p*3.-time*.09+9.)-.5)*.14;
      vec3 n=normalize(vec3(-slope.x,1.,-slope.y)),eye=normalize(cameraPosition-world),light=normalize(vec3(-.4,.8,.35));
      float fresnel=pow(1.-max(0.,dot(n,eye)),4.);float ripple=smoothstep(.48,.78,small);
      vec3 deep=vec3(.009,.039,.044),shallow=vec3(.023,.075,.077);float drift=noise(p*.22+time*.025);
      vec3 color=mix(deep,shallow,.25+drift*.5);color*=.76+max(0.,dot(n,light))*.28;
      color=mix(color,vec3(.083,.115,.126),fresnel*.32);
      color+=pow(max(0.,dot(n,normalize(eye+light))),42.)*.022*(.4+ripple*.6);
      color+=ripple*.004;
      float shore=(1.-smoothstep(.04,.45,abs(abs(p.x)-basin)))*smoothstep(.55,.82,noise(p*7.-time*.18));
      float contact=0.;if(hullHalf.x>.01){float cs=cos(hullAngle),sn=sin(hullAngle);vec2 q=mat2(cs,sn,-sn,cs)*p;float d=length(q/max(hullHalf,vec2(.1)));contact=(1.-smoothstep(.02,.12,abs(d-1.02)))*smoothstep(.66,.88,noise(p*8.+time*.12));color*=1.-.17*(1.-smoothstep(.85,1.5,d));}
      color=mix(color,vec3(.18,.24,.23),min(.4,shore*.3+contact*.06));
      gl_FragColor=vec4(color,1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`});
  const geometry=new THREE.PlaneGeometry(180,180,192,192),mesh=new THREE.Mesh(geometry,material);
  mesh.rotation.x=-Math.PI/2;mesh.position.y=level;mesh.name='rough-harbor-water';
  return {mesh,setHull(width,length,angle=0){uniforms.hullHalf.value.set(width*.5,length*.5);uniforms.hullAngle.value=angle;},setAngle(angle){uniforms.hullAngle.value=angle;},update(dt){uniforms.time.value+=dt;},dispose(){geometry.dispose();material.dispose();}};
}

