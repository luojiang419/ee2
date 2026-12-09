import * as THREE from './vendor/three.module.js';

// 只提取真实夜光影像中的亮区；冷色地表不参与暖色光晕。
export function nightMaterial(texture, opacity = 0, inset = [0,0,1,1]) {
  return new THREE.ShaderMaterial({
    uniforms: {
      nightMap:{value:texture}, nightOpacity:{value:opacity},
      texel:{value:new THREE.Vector2(1/texture.image.width,1/texture.image.height)},
      uvInset:{value:new THREE.Vector4(...inset)},
      detailBounds:{value:Array.from({length:6},() => new THREE.Vector4())}, detailCount:{value:0},
    },
    vertexShader:`varying vec2 nightUv;
      void main(){nightUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`
      uniform sampler2D nightMap;
      uniform float nightOpacity;
      uniform vec2 texel;
      uniform vec4 uvInset;
      uniform vec4 detailBounds[6];
      uniform int detailCount;
      varying vec2 nightUv;
      vec3 encoded(vec2 p){return pow(max(texture2D(nightMap,p).rgb,vec3(0.0)),vec3(1.0/2.2));}
      float lightAt(vec3 c){
        float warm=smoothstep(-0.015,0.09,c.r-c.b);
        return smoothstep(0.10,0.82,max(c.r,c.g))*warm;
      }
      void main(){
        // 底图跳过已被高清块覆盖的区域，晨昏不会重复叠加两次夜景。
        for(int i=0;i<6;i++){
          if(i>=detailCount) break;
          vec4 b=detailBounds[i];
          if(nightUv.x>=b.x && nightUv.x<=b.z && nightUv.y>=b.y && nightUv.y<=b.w) discard;
        }
        vec2 p=nightUv*uvInset.zw+uvInset.xy;
        vec3 raw=encoded(p);
        float core=lightAt(raw);
        float halo=0.0;
        // 两圈采样：保留清楚灯芯，再添加受控的暖色辉光。
        halo+=lightAt(encoded(p+vec2(texel.x,0.0)));
        halo+=lightAt(encoded(p-vec2(texel.x,0.0)));
        halo+=lightAt(encoded(p+vec2(0.0,texel.y)));
        halo+=lightAt(encoded(p-vec2(0.0,texel.y)));
        halo*=0.125;
        halo+=lightAt(encoded(p+texel*vec2(2.0,2.0)))*0.125;
        halo+=lightAt(encoded(p+texel*vec2(-2.0,2.0)))*0.125;
        halo+=lightAt(encoded(p+texel*vec2(2.0,-2.0)))*0.125;
        halo+=lightAt(encoded(p-texel*2.0))*0.125;
        float terrain=smoothstep(0.025,0.24,max(raw.b,raw.g));
        vec3 ground=mix(vec3(0.016,0.035,0.07),vec3(0.055,0.105,0.16),terrain);
        ground+=raw*vec3(0.05,0.10,0.13);
        vec3 lamps=mix(vec3(1.0,0.53,0.18),vec3(1.0,0.91,0.68),smoothstep(0.25,0.88,core));
        vec3 light=lamps*pow(core,0.65)*1.15+vec3(1.0,0.53,0.18)*halo*0.52;
        vec3 color=ground+light*0.585;
        // 柔和高光肩部，灯芯可亮而不整片过曝。
        color=color/(vec3(1.0)+color*0.32);
        gl_FragColor=vec4(pow(color,vec3(2.2)),nightOpacity);
        #include <colorspace_fragment>
      }`,
    transparent:true, depthWrite:false, toneMapped:false,
  });
}
