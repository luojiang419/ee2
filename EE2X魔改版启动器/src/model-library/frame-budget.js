/** 保持目标帧的时间相位，避免刷新抖动累计成掉帧；卡顿后不补绘历史帧。 */
export function createFrameBudget(fps=60){
  let next=-Infinity,previousFps=0;
  return (now,limit=fps)=>{
    if(!Number.isFinite(limit)||limit<=0){next=-Infinity;previousFps=0;return false;}
    const interval=1000/limit;
    if(limit!==previousFps){next=now;previousFps=limit;}
    if(now<next-Math.min(1,interval*.06))return false;
    next=now-next>=interval?now+interval:next+interval;
    return true;
  };
}
