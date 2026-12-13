'use strict';
// Typed document case of the existing Publisher; legacy publication packages
// continue through their existing validator. This helper never dispatches agents.
const {fingerprint}=require('./project-adapter-contract.cjs');
const {persistNotes}=require('./meeting-research-runner.cjs');
const {validateDispatchPolicy}=require('./dispatch-policy.cjs');
const text=v=>typeof v==='string'&&v.trim().length>0;
const keys=(value,allowed)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>allowed.includes(k))&&allowed.every(k=>Object.hasOwn(value,k));
async function persistDocument({assignment,expectedDigest,dispatchPolicy,adapter,authorize,saveReceipt}){
 const blocked=reason=>({state:'blocked',verified:false,reason,execution:'deterministic-adapter'});
 try{assignment=structuredClone(assignment);}catch{return blocked('invalid-assignment');}
 const policy=validateDispatchPolicy(dispatchPolicy,assignment);
 if(!policy)return blocked('missing-or-inapplicable-dispatch-policy');
 if(!keys(assignment,['apiVersion','kind','site','caller','target','expectedRevision','content','policyRef','leaseId'])||assignment.apiVersion!==1||assignment.kind!=='document-persistence'
  ||!text(assignment.site)||!keys(assignment.caller,['role','runId'])||!text(assignment.caller.role)||!text(assignment.caller.runId)
  ||!keys(assignment.target,['identity','destination','provider','account'])||!Object.values(assignment.target).every(text)
  ||!(assignment.expectedRevision===null||text(assignment.expectedRevision))||typeof assignment.content!=='string'||!text(assignment.policyRef)||!text(assignment.leaseId))return blocked('invalid-assignment');
 if(!/^[a-f0-9]{64}$/.test(expectedDigest||'')||fingerprint(assignment)!==expectedDigest)return blocked('changed-assignment');
 if(typeof authorize!=='function'||typeof saveReceipt!=='function'||typeof adapter?.read!=='function'||typeof adapter?.compareAndSave!=='function')return blocked('missing-document-capability');
 const {identity,destination}=assignment.target;
 const permit=async operation=>{if(await authorize({...structuredClone(assignment),operation,assignmentDigest:expectedDigest,dispatchPolicyDigest:policy.digest})!==true)throw Error('not-authorized');};
 const record=async receipt=>{if(await saveReceipt(structuredClone({assignmentDigest:expectedDigest,site:assignment.site,target:assignment.target,...receipt}))!==true)throw Error('receipt-not-persisted');};
 let attempted=false;
 const guarded={
  read:async(dest,id)=>{
   if(dest!==destination||id!==identity)throw Error('document-scope-mismatch');
   await permit('read-document');const current=structuredClone(await adapter.read(dest,id));
   if(current!==null&&(!current||current.identity!==identity||current.destination!==destination||!text(current.reference)||!text(current.revision)||typeof current.content!=='string'))throw Error('invalid-document-readback');
   return current;
  },
  compareAndSave:async request=>{
   if(request.identity!==identity||request.destination!==destination||request.content!==assignment.content||request.expectedRevision!==assignment.expectedRevision)throw Error('changed-document-operation');
   await permit('save-document');
   await record({state:'write-intent',expectedRevision:assignment.expectedRevision});
   attempted=true;return adapter.compareAndSave(structuredClone(request));
  }
 };
 const result=await persistNotes({identity,destination,draft:assignment.content,expectedRevision:assignment.expectedRevision,adapter:guarded});
 const receipt={...result,assignmentDigest:expectedDigest,execution:'deterministic-adapter'};
 try{await record({state:result.state,verified:result.verified,reference:result.reference??null,revision:result.revision??null});}
 catch{return {...receipt,state:attempted||result.verified?'uncertain':'blocked',verified:false,reason:'receipt-not-persisted'};}
 return receipt;
}
module.exports={persistDocument};
