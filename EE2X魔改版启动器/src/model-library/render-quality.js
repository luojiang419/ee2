const KEY='ee2x.model-render-quality.v1';
export function normalizeRenderQuality(value){return ['balanced','high','ultra'].includes(value)?value:'high';}
export function loadRenderQuality(){try{return normalizeRenderQuality(localStorage.getItem(KEY));}catch{return 'high';}}
export function saveRenderQuality(value){try{localStorage.setItem(KEY,normalizeRenderQuality(value));}catch{/* 存储不可用时仍保留当前场景的画质。 */}}
export function renderPixelRatio(quality='high',deviceDpr=globalThis.devicePixelRatio??1,maxDpr=2){
  const cap=quality==='ultra'?2:quality==='balanced'?1:1.5;
  return Math.min(Math.max(1,deviceDpr),cap,maxDpr);
}
