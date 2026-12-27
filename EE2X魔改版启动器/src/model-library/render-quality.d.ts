export type RenderQuality='balanced'|'high'|'ultra';
export function normalizeRenderQuality(value:unknown):RenderQuality;
export function loadRenderQuality():RenderQuality;
export function saveRenderQuality(value:unknown):void;
export function renderPixelRatio(quality?:RenderQuality,deviceDpr?:number,maxDpr?:number):number;
