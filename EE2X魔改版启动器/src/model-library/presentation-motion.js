const damp=(a,b,rate,dt)=>a+(b-a)*(1-Math.exp(-rate*dt));

/** 自动展示与指针/拖动分开计时，避免用户操作时被自动旋转抢走视角。 */
export function createPresentationMotion(){
  let idleYaw=0,followYaw=0,pitch=0,speed=0,resumeAt=0,lastPointer=-Infinity,x=0,y=0,completed=false;
  return {
    reset(){idleYaw=followYaw=pitch=speed=0;resumeAt=0;lastPointer=-Infinity;x=y=0;completed=false;},
    pointer(nx,ny,now){x=Math.max(-1,Math.min(1,nx));y=Math.max(-1,Math.min(1,ny));lastPointer=now;resumeAt=now+2800;speed=0;},
    leave(){lastPointer=-Infinity;x=y=0;},
    hold(now,delay=2800){resumeAt=now+delay;lastPointer=-Infinity;x=y=0;speed=0;},
    step(dt,now,{complete,autoRotate=true,follow=true,interacting=false}){
      if(!complete){completed=false;idleYaw=followYaw=pitch=speed=0;return {idleYaw,followYaw,pitch,mode:'assembling'};}
      if(!completed){completed=true;resumeAt=Math.max(resumeAt,now+1100);}
      const pointing=follow&&now-lastPointer<2400&&!interacting;
      if(!interacting){followYaw=damp(followYaw,pointing?x*.3:0,4,dt);pitch=damp(pitch,pointing?y*.065:0,4,dt);}
      const rotating=autoRotate&&!pointing&&!interacting&&now>=resumeAt;
      speed=rotating?damp(speed,.045,1.6,dt):0;
      idleYaw=(idleYaw+speed*dt)%(Math.PI*2);
      return {idleYaw,followYaw,pitch,mode:interacting?'dragging':pointing?'following':rotating?'rotating':'holding'};
    }
  };
}
