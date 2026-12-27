import {renderPixelRatio} from './render-quality.js';
import {getModelBudget} from '../lib/model-resource-budget';
import * as THREE from 'three';
import {createArmoryEnvironment} from './armory-environment.js';

const stages=new WeakMap();
let sequence=0;
export function acquireArmoryStage(canvas){
  let stage=stages.get(canvas);
  if(stage){stage.cleanup?.();stage.reuses++;canvas.dataset.stageReuses=String(stage.reuses);return stage;}
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'high-performance'});
  renderer.setPixelRatio(renderPixelRatio('high',devicePixelRatio,getModelBudget().maxDpr));renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  stage={renderer,environment:createArmoryEnvironment(renderer),cleanup:null,reuses:0};
  stage.suspend=()=>releaseArmoryStage(canvas);
  stages.set(canvas,stage);canvas.dataset.stageId=String(++sequence);canvas.dataset.stageReuses='0';
  window.addEventListener('model-resources-suspended',stage.suspend);
  return stage;
}
export function releaseArmoryStage(canvas){
  const stage=stages.get(canvas);if(!stage)return;
  stages.delete(canvas);window.removeEventListener('model-resources-suspended',stage.suspend);
  stage.cleanup?.();stage.cleanup=null;
  stage.environment.scene.traverse(o=>o.shadow?.map?.dispose());
  stage.environment.dispose();stage.renderer.dispose();stage.renderer.forceContextLoss();
  canvas.dataset.nativeReady='false';
}
