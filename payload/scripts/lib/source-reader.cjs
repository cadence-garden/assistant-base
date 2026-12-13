'use strict';
// Deterministic acquisition guard, not a native agent launcher or tool sandbox.
const {fingerprint}=require('./project-adapter-contract.cjs');
const {validateDispatchPolicy}=require('./dispatch-policy.cjs');
const text=v=>typeof v==='string'&&v.trim().length>0;
const keys=(value,allowed)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k))&&allowed.every(k=>Object.hasOwn(value,k));
async function readSource({assignment,expectedDigest,dispatchPolicy,adapter,authorize,signal}){
 const blocked=reason=>({state:'blocked',verified:false,reason,execution:'deterministic-adapter'});
 try{assignment=structuredClone(assignment);}catch{return blocked('invalid-assignment');}
 const policy=validateDispatchPolicy(dispatchPolicy,assignment);
 if(!policy)return blocked('missing-or-inapplicable-dispatch-policy');
 if(!keys(assignment,['apiVersion','kind','site','caller','adapterId','scope','limits'])||assignment.apiVersion!==1||assignment.kind!=='source-acquisition'
  ||!text(assignment.site)||!keys(assignment.caller,['role','runId'])||!text(assignment.caller.role)||!text(assignment.caller.runId)
  ||!keys(assignment.scope,['project','provider','account','location','selector'])||!Object.values(assignment.scope).every(text)||!text(assignment.adapterId)
  ||!keys(assignment.limits,['timeoutMs','maxRecords','maxBytes'])||!Object.values(assignment.limits).every(v=>Number.isSafeInteger(v)&&v>0)
  ||assignment.limits.timeoutMs>300000)return blocked('invalid-assignment');
 if(!/^[a-f0-9]{64}$/.test(expectedDigest||'')||fingerprint(assignment)!==expectedDigest)return blocked('changed-assignment');
 if(adapter?.apiVersion!==1||adapter.id!==assignment.adapterId||typeof adapter.read!=='function')return blocked('source-driver-unavailable');
 if(signal?.aborted)return blocked('cancelled');
 const request={...assignment,assignmentDigest:expectedDigest,dispatchPolicyDigest:policy.digest,operation:'read-source'};
 try{if(typeof authorize!=='function'||await authorize(structuredClone(request))!==true)return blocked('not-authorized');}
 catch{return blocked('authority-unavailable');}
 if(signal?.aborted)return blocked('cancelled');
 let timer,input,abort;const controller=new AbortController();
 try{
  input=structuredClone(await Promise.race([
   Promise.resolve().then(()=>adapter.read({...structuredClone(request),signal:controller.signal})),
   new Promise((_,reject)=>{abort=()=>{controller.abort();reject(Error('cancelled'));};signal?.addEventListener('abort',abort,{once:true});
    timer=setTimeout(()=>{controller.abort();reject(Error('timeout'));},assignment.limits.timeoutMs);})
  ]));
 }catch{return blocked(signal?.aborted?'cancelled':'source-read-unavailable');}finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
 if(signal?.aborted)return blocked('cancelled');
 if(input?.complete!==true||!keys(input.scope,['project','provider','account','location','selector'])||!Object.values(input.scope).every(text)||fingerprint(input.scope)!==fingerprint(assignment.scope)||!text(input.evidenceRef)||!Array.isArray(input.records)
  ||!['found','no_match','waiting'].includes(input.state))return blocked('incomplete-or-mismatched-source');
 const ids=new Set();let bytes=0;
 for(const record of input.records){
  if(!keys(record,['identity','reference','revision','content'])||![record.identity,record.reference,record.revision].every(text)||typeof record.content!=='string'||ids.has(record.identity))return blocked('invalid-source-record');
  ids.add(record.identity);bytes+=Buffer.byteLength(record.content,'utf8');
 }
 if(input.records.length>assignment.limits.maxRecords||bytes>assignment.limits.maxBytes)return blocked('source-limit-exceeded');
 if((input.state==='found')!==(input.records.length>0))return blocked('contradictory-source-result');
 return {state:input.state,verified:true,assignmentDigest:expectedDigest,scope:assignment.scope,evidenceRef:input.evidenceRef,records:input.records,
  contentHashes:input.records.map(r=>({identity:r.identity,sha256:require('node:crypto').createHash('sha256').update(r.content,'utf8').digest('hex')})),execution:'deterministic-adapter'};
}
module.exports={readSource};
