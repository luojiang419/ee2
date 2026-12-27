/** Three r170 的 compileAsync 轮询不能取消；场景释放后会访问已删除的着色器。
 * 由本模块管理可取消的就绪轮询，休眠时同时停止轮询及释放上下文。
 */
export async function compileScene(renderer,scene,camera,{signal,timeoutMs=5000,onFallback=()=>{}}={}){
  const abortError=()=>new DOMException('模型已休眠','AbortError');
  if(signal?.aborted)throw abortError();
  const materials=renderer.compile(scene,camera);
  await new Promise((resolve,reject)=>{
    let poll,timer,finished=false;
    const events=typeof window==='undefined'?null:window;
    const finish=error=>{
      if(finished)return;finished=true;clearTimeout(poll);clearTimeout(timer);
      signal?.removeEventListener('abort',abort);
      events?.removeEventListener('model-resources-suspended',abort);
      if(error)reject(error);else resolve();
    };
    const abort=()=>finish(abortError());
    const check=()=>{
      try{
        if(signal?.aborted||renderer.getContext().isContextLost())return abort();
        const ready=[...materials].every(material=>renderer.properties.get(material).currentProgram?.isReady());
        if(ready)finish();else poll=setTimeout(check,10);
      }catch(error){finish(error);}
    };
    signal?.addEventListener('abort',abort,{once:true});
    events?.addEventListener('model-resources-suspended',abort,{once:true});
    timer=setTimeout(()=>{
      try{
        if(signal?.aborted||renderer.getContext().isContextLost())return abort();
        onFallback();renderer.compile(scene,camera);finish();
      }catch(error){finish(error);}
    },timeoutMs);
    check();
  });
  if(signal?.aborted)throw abortError();
}
