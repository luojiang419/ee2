import * as THREE from 'three';
import {Pass,FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

export function backgroundBlurRadius(depth,far,start,range,maximum){
  const t=THREE.MathUtils.clamp((depth-far-start)/range,0,1);return t*t*(3-2*t)*maximum;
}

/** 长机原像素直通，只对更远的背景柔焦。遮挡过滤避免亮机翼向天空串色。 */
export class SubjectDofPass extends Pass{
  constructor(scene,camera){
    super();this.scene=scene;this.camera=camera;this.subjects=[];this.layer=30;this.maximum=3.8;
    this.depthTarget=new THREE.WebGLRenderTarget(1,1,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
    this.maskTarget=new THREE.WebGLRenderTarget(1,1,{samples:4});
    this.depthMaterial=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking,blending:THREE.NoBlending});
    this.maskMaterial=new THREE.MeshBasicMaterial({color:0xffffff,side:THREE.DoubleSide,blending:THREE.NoBlending,fog:false,toneMapped:false});
    this.uniforms={tColor:{value:null},tDepth:{value:this.depthTarget.texture},tSubject:{value:this.maskTarget.texture},resolution:{value:new THREE.Vector2(1,1)},nearClip:{value:camera.near},farClip:{value:camera.far},focus:{value:20},focusFar:{value:24},blurStart:{value:1},blurRange:{value:8},maxRadius:{value:3.8}};
    this.material=new THREE.ShaderMaterial({uniforms:this.uniforms,depthTest:false,depthWrite:false,toneMapped:false,
      vertexShader:`varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`
        #include <packing>
        varying vec2 vUv;uniform sampler2D tColor,tDepth,tSubject;uniform vec2 resolution;uniform float nearClip,farClip,focusFar,blurStart,blurRange,maxRadius;
        float viewDepth(vec2 uv){float d=unpackRGBAToDepth(texture2D(tDepth,uv));return -perspectiveDepthToViewZ(d,nearClip,farClip);}
        void main(){
          vec4 original=texture2D(tColor,vUv);vec2 texel=1./resolution;
          float mask=texture2D(tSubject,vUv).r;
          mask=max(mask,texture2D(tSubject,vUv+vec2(texel.x,0.)).r);mask=max(mask,texture2D(tSubject,vUv-vec2(texel.x,0.)).r);
          mask=max(mask,texture2D(tSubject,vUv+vec2(0.,texel.y)).r);mask=max(mask,texture2D(tSubject,vUv-vec2(0.,texel.y)).r);
          float depth=viewDepth(vUv),radius=smoothstep(focusFar+blurStart,focusFar+blurStart+blurRange,depth)*maxRadius;
          if(mask>.02||radius<.25){gl_FragColor=original;return;}
          vec3 sum=original.rgb;float weights=1.;
          for(int i=0;i<24;i++){
            float f=float(i)+.5,r=sqrt(f/24.),angle=f*2.39996323;vec2 uv=clamp(vUv+vec2(cos(angle),sin(angle))*r*radius*texel,texel*.5,1.-texel*.5);
            if(texture2D(tSubject,uv).r>.02)continue;
            float other=viewDepth(uv);if(other<depth-max(.6,depth*.012))continue;
            float weight=exp(-2.*r*r);sum+=texture2D(tColor,uv).rgb*weight;weights+=weight;
          }
          gl_FragColor=vec4(sum/weights,original.a);
        }`});
    this.quad=new FullScreenQuad(this.material);this.oldClear=new THREE.Color();
  }
  setSubject(root){
    this.subjects.forEach(([o,mask])=>o.layers.mask=mask);this.subjects=[];
    root?.traverse(o=>{if(o.isMesh){this.subjects.push([o,o.layers.mask]);o.layers.enable(this.layer);}});
  }
  setFocusRange(near,far,focus){
    this.uniforms.focus.value=focus;this.uniforms.focusFar.value=far;
    this.uniforms.blurStart.value=Math.max(.7,(far-near)*.12);this.uniforms.blurRange.value=Math.max(4,(far-near)*1.3);
  }
  setSize(width,height){this.depthTarget.setSize(width,height);this.maskTarget.setSize(width,height);this.uniforms.resolution.value.set(width,height);}
  render(renderer,writeBuffer,readBuffer){
    const background=this.scene.background,override=this.scene.overrideMaterial,layers=this.camera.layers.mask,autoClear=renderer.autoClear,alpha=renderer.getClearAlpha(),oldTarget=renderer.getRenderTarget(),particles=[];
    renderer.getClearColor(this.oldClear);this.scene.traverse(o=>{if((o.isPoints||o.userData.cgTransparent)&&o.visible){particles.push(o);o.visible=false;}});
    try{
      this.scene.background=null;renderer.autoClear=false;
      this.scene.overrideMaterial=this.depthMaterial;renderer.setClearColor(0xffffff,1);renderer.setRenderTarget(this.depthTarget);renderer.clear();renderer.render(this.scene,this.camera);
      this.scene.overrideMaterial=this.maskMaterial;this.camera.layers.set(this.layer);renderer.setClearColor(0x000000,1);renderer.setRenderTarget(this.maskTarget);renderer.clear();renderer.render(this.scene,this.camera);
    }finally{
      this.scene.background=background;this.scene.overrideMaterial=override;this.camera.layers.mask=layers;renderer.setClearColor(this.oldClear,alpha);renderer.autoClear=autoClear;renderer.setRenderTarget(oldTarget);particles.forEach(o=>o.visible=true);
    }
    this.uniforms.tColor.value=readBuffer.texture;this.uniforms.nearClip.value=this.camera.near;this.uniforms.farClip.value=this.camera.far;this.uniforms.maxRadius.value=this.maximum*renderer.getPixelRatio();
    renderer.setRenderTarget(this.renderToScreen?null:writeBuffer);this.quad.render(renderer);
  }
  dispose(){this.setSubject(null);this.depthTarget.dispose();this.maskTarget.dispose();this.depthMaterial.dispose();this.maskMaterial.dispose();this.material.dispose();this.quad.dispose();}
}
