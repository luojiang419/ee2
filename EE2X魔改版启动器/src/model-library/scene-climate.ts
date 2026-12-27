export type Weather='clear'|'overcast'|'rain'|'snow';
export interface Climate {hour:number; weather:Weather}
export const midday:Climate={hour:12,weather:'clear'};
export function readClimate(id:string):Climate {
  const saved=localStorage.getItem('model-climate:'+id);
  if(!saved)return midday;
  try{return {...midday,...JSON.parse(saved)};}catch{return midday;}
}
export function saveClimate(id:string,value:Climate){
  localStorage.setItem('model-climate:'+id,JSON.stringify(value));
  window.dispatchEvent(new CustomEvent('model-climate-changed',{detail:{id,value}}));
}
