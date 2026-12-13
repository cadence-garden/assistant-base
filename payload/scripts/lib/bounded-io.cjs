'use strict';
// Limits waiting, not external side effects. An aborted provider call may have
// committed; callers must reconcile uncertain writes before any retry.
function createCallBudget(timeoutMs=30000){
 if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>300000)throw Error('Finite I/O timeout required');
 const deadline=Date.now()+timeoutMs,controller=new AbortController();
 return async function call(fn,request){
  const remaining=deadline-Date.now();if(remaining<=0)throw Error('I/O deadline exhausted');let timer;
  try{return await Promise.race([
   Promise.resolve().then(()=>fn(request,{signal:controller.signal})),
   new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('I/O deadline exhausted'));},remaining);})
  ]);}finally{clearTimeout(timer);}
 };
}
module.exports={createCallBudget};
