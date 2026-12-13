'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const {validateDispatchPolicy}=require('./dispatch-policy.cjs');
const {writeDocumentBatches}=require('./document-write-batches.cjs');
const {createCallBudget}=require('./bounded-io.cjs');
const text=v=>typeof v==='string'&&v.trim().length>0;
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
// The existing dispatched Publisher receives a frozen caller-accepted payload.
// This helper provides no dispatch and cannot establish native execution itself.
async function persistDocumentBatches({assignment,expectedDigest,dispatchPolicy,adapter,authorize,saveReceipt,translate,maxBatches,timeoutMs=30000}){
 const blocked=reason=>({state:'blocked',reason,execution:'deterministic-adapter',receipts:[]});let call,policy;
 try{
  assignment=structuredClone(assignment);call=createCallBudget(timeoutMs);policy=validateDispatchPolicy(dispatchPolicy,assignment);
  if(!exact(assignment,['apiVersion','kind','site','caller','target','expectedRevision','policyRef','leaseId','batches'])||assignment.apiVersion!==1||assignment.kind!=='document-batch-persistence'||!text(assignment.site)||!text(assignment.policyRef)||!text(assignment.leaseId)||!text(assignment.expectedRevision)
   ||!exact(assignment.caller,['role','runId'])||!Object.values(assignment.caller).every(text)||!exact(assignment.target,['identity','destination','provider','account'])||!Object.values(assignment.target).every(text)
   ||!Array.isArray(assignment.batches)||!assignment.batches.length||assignment.batches.some(b=>!exact(b,['id','beforeDigest','expectedDocument'])||!text(b.id)||!/^[a-f0-9]{64}$/.test(b.beforeDigest))||new Set(assignment.batches.map(b=>b.id)).size!==assignment.batches.length)return blocked('invalid-batch-assignment');
  if(!policy)return blocked('missing-or-inapplicable-dispatch-policy');
  if(fingerprint(assignment)!==expectedDigest)return blocked('changed-assignment');
 }catch{return blocked('invalid-batch-assignment-or-budget');}
 if(![authorize,saveReceipt,translate].every(f=>typeof f==='function')||!adapter||!['read','compareAndApply'].every(k=>typeof adapter[k]==='function'))return blocked('missing-publisher-batch-capability');
 const invoke=(fn,request)=>call(fn,structuredClone(request));
 const permit=async(operation,details={})=>{if(await invoke(authorize,{operation,assignment,assignmentDigest:expectedDigest,dispatchPolicyDigest:policy.digest,...details})!==true)throw Error('publisher-dispatch-authority-or-lease-unverified');};
 const record=async receipt=>{if(await invoke(saveReceipt,{assignmentDigest:expectedDigest,site:assignment.site,target:assignment.target,...receipt})!==true)throw Error('publisher-receipt-not-persisted');};
 try{await permit('verify-actual-publisher-dispatch');}catch(error){return blocked(error.message);}
 const guarded={capabilities:adapter.capabilities,
  read:async target=>{await permit('read-document');return invoke(adapter.read.bind(adapter),target);},
  compareAndApply:async request=>{
   await record({state:'write-intent',requestId:request.requestId,expectedRevision:request.expectedRevision});
   await permit('save-exact-document-batch',{request});
   return invoke(adapter.compareAndApply.bind(adapter),request);
  }};
 const result=await writeDocumentBatches({target:assignment.target,batches:assignment.batches,adapter:guarded,maxBatches,timeoutMs,
  authorize:async q=>{await permit('authorize-exact-document-batch',{batch:q.batch,current:q.current,plan:q.plan});return true;},
  planBatch:async(current,batch)=>{
   const accepted=assignment.batches.find(b=>b.id===batch.id),baseDigest=fingerprint(current.document);
   if(baseDigest===fingerprint(accepted.expectedDocument))return {baseDigest,requests:[],expectedDocument:structuredClone(accepted.expectedDocument)};
   if(baseDigest!==accepted.beforeDigest||batch.id===assignment.batches[0].id&&current.revision!==assignment.expectedRevision)throw Error('accepted-document-preimage-drift');
   const requests=await invoke(translate,{current,expectedDocument:accepted.expectedDocument,batchId:batch.id});
   return {baseDigest,requests,expectedDocument:structuredClone(accepted.expectedDocument)};
  }});
 try{await record({state:result.state,receipts:result.receipts});}catch(error){return {...result,state:result.receipts.some(r=>r.state==='verified'||r.state==='uncertain')?'uncertain':'blocked',reason:error.message,execution:'deterministic-adapter'};}
 return {...result,assignmentDigest:expectedDigest,execution:'deterministic-adapter'};
}
module.exports={persistDocumentBatches};
