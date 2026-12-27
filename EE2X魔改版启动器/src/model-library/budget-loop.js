import {getModelBudget} from '../lib/model-resource-budget';

// 普通失焦保留场景和最后一帧，不在后台持续排队RAF。
export function startBudgetLoop(draw,onResume=()=>{}){
  let raf=0,disposed=false;
  const paused=()=>document.hidden||getModelBudget().paused||getModelBudget().suspended;
  function frame(now){raf=0;if(disposed||paused())return;draw(now);if(!disposed&&!paused())raf=requestAnimationFrame(frame);}
  function refresh(){
    if(disposed)return;
    if(paused()){cancelAnimationFrame(raf);raf=0;}
    else if(!raf){onResume();raf=requestAnimationFrame(frame);}
  }
  window.addEventListener('model-budget-changed',refresh);
  document.addEventListener('visibilitychange',refresh);
  refresh();
  return {dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(raf);window.removeEventListener('model-budget-changed',refresh);document.removeEventListener('visibilitychange',refresh);}};
}
