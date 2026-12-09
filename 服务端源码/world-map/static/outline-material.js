import * as THREE from './vendor/three.module.js';

// 经纬网格和静态细扫描纹直接绘制，不下载任何栅格地图或夜光影像。
export function outlineMaterial(flat) {
  return new THREE.ShaderMaterial({
    uniforms: {
      flatView:{value:Number(flat)},nightMix:{value:0},
      surfaceColor:{value:new THREE.Color(0x111414)},
      gridColor:{value:new THREE.Color(0xb6aa8c)},
    },
    vertexShader:`
      varying vec2 mapUv;
      varying vec3 viewNormal;
      varying vec3 viewDirection;
      void main(){
        mapUv=uv;
        vec4 p=modelViewMatrix*vec4(position,1.0);
        viewNormal=normalize(normalMatrix*normal);
        viewDirection=normalize(-p.xyz);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform float flatView;
      uniform float nightMix;
      uniform vec3 surfaceColor;
      uniform vec3 gridColor;
      varying vec2 mapUv;
      varying vec3 viewNormal;
      varying vec3 viewDirection;
      void main(){
        vec2 grid=mapUv*vec2(24.0,12.0);
        vec2 distanceToLine=abs(fract(grid-0.5)-0.5)/max(fwidth(grid),vec2(0.0001));
        float lines=1.0-min(min(distanceToLine.x,distanceToLine.y),1.0);
        float latitudeGlow=sin(mapUv.y*3.14159265);
        float facing=max(dot(normalize(viewNormal),normalize(viewDirection)),0.0);
        float horizon=mix(pow(facing,0.35),1.0,flatView);
        float scanDensity=mapUv.y*720.0;
        float scan=(0.5+0.5*cos(scanDensity*6.2831853))*(1.0-smoothstep(0.4,1.0,fwidth(scanDensity)));
        vec3 color=surfaceColor*(0.65+latitudeGlow*0.6)*(1.0-nightMix*0.12);
        color+=gridColor*(lines*0.037+scan*0.0025)*horizon;
        color+=gridColor*pow(1.0-facing,3.0)*0.012*(1.0-flatView);
        gl_FragColor=vec4(color,1.0);
        #include <colorspace_fragment>
      }`,
  });
}
