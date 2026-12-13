'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const {createCallBudget}=require('./bounded-io.cjs');
const text=v=>typeof v==='string'&&v.trim().length>0;
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
// Planning is caller-owned: it is invoked anew against the complete fresh
// document for every batch. Numeric positions never survive between reads.
async function writeDocumentBatches({target,batches,adapter,authorize,planBatch,maxBatches,timeoutMs=30000}){
 const receipts=[];let call;
 try{target=structuredClone(target);batches=structuredClone(batches);call=createCallBudget(timeoutMs);}catch{return {state:'blocked',reason:'invalid-input-or-budget',receipts};}
 if(!text(target?.identity)||!text(target?.destination)||!Array.isArray(batches)||!Number.isSafeInteger(maxBatches)||maxBatches<1||maxBatches>100)return {state:'blocked',reason:'finite-bound-target-and-batches-required',receipts};
 if(!adapter?.capabilities?.includes('complete-document-read')||!adapter.capabilities.includes('atomic-revision-write')||typeof adapter.read!=='function'||typeof adapter.compareAndApply!=='function'||typeof authorize!=='function'||typeof planBatch!=='function')return {state:'blocked',reason:'missing-document-capability',receipts};
 const read=async()=>{
  const current=structuredClone(await call(adapter.read.bind(adapter),structuredClone(target)));
  if(!current||!equal(current.target,target)||current.complete!==true||!text(current.revision)||!text(current.reference)||!Object.hasOwn(current,'document'))throw Error('incomplete-document-read');
  return current;
 };
 for(const batch of batches.slice(0,maxBatches)){
  let planned,attempted=false;
  try{
   const current=await read();
   planned=structuredClone(await call(req=>planBatch(req.current,req.batch),structuredClone({current,batch})));
   if(!planned||!Array.isArray(planned.requests)||!Object.hasOwn(planned,'expectedDocument')||planned.baseDigest!==fingerprint(current.document))throw Error('plan-not-built-from-current-document');
   if(await call(authorize,structuredClone({operation:'write-exact-document-batch',target,batch,current,plan:planned}))!==true)throw Error('batch-not-authorized');
   if(equal(current.document,planned.expectedDocument)){receipts.push({id:batch.id,state:'verified',reused:true,reference:current.reference,revision:current.revision});continue;}
   if(!planned.requests.length)throw Error('missing-write-requests');
   attempted=true;
   // Keep the approved snapshot private. Drivers may mutate request objects, but
   // must never gain a reference to the readback/recovery oracle or bound target.
   await call(adapter.compareAndApply.bind(adapter),structuredClone({target,requests:planned.requests,expectedRevision:current.revision,expectedDocument:planned.expectedDocument,requestId:fingerprint([target,batch,current.revision,planned])}));
   const actual=await read();if(!equal(actual.document,planned.expectedDocument))throw Error('complete-document-readback-mismatch');
   receipts.push({id:batch.id,state:'verified',reference:actual.reference,revision:actual.revision});
  }catch(error){
   if(attempted&&planned){
    try{const actual=await read();if(equal(actual.document,planned.expectedDocument)){receipts.push({id:batch.id,state:'verified',recovered:true,reference:actual.reference,revision:actual.revision});continue;}}catch{/* No unsafe retry. */}
   }
   receipts.push({id:batch.id,state:attempted?'uncertain':'blocked',reason:error.message});
   return {state:attempted?'uncertain':'blocked',receipts};
  }
  // Next iteration must independently read the full document and rebuild indices.
 }
 return {state:batches.length>maxBatches?'partial':'verified',receipts,pending:batches.slice(maxBatches).map(b=>b.id)};
}
function planRollover({document,limit,continuation}){
 if(!document||!text(document.identity)||!text(document.reference)||!text(document.revision)||!Number.isFinite(document.size)||document.size<0||!text(document.unit))throw Error('Measured document identity and size required');
 if(!limit||limit.confirmed!==true||!Number.isFinite(limit.value)||limit.value<=0||limit.unit!==document.unit||!text(limit.source))return {state:'unavailable',reason:'confirmed-provider-size-limit-required'};
 if(document.size<limit.value)return {state:'not-needed'};
 if(!continuation||!text(continuation.identity)||continuation.identity===document.identity||!text(continuation.destination))return {state:'proposal',reason:'select-continuation',preserve:document.reference,effects:[]};
 return {state:'proposal',source:structuredClone(document),continuation:structuredClone(continuation),effects:['create-or-bind-approved-continuation','verify-bidirectional-history-links'],forbiddenImplicitEffects:['archive','delete','rename'],digest:fingerprint([document,limit,continuation])};
}
function verifyContinuation(proposal,result){
 return proposal?.state==='proposal'&&result?.verified===true&&result.proposalDigest===proposal.digest&&result.sourceIdentity===proposal.source?.identity&&result.continuationIdentity===proposal.continuation?.identity&&text(result.sourceReference)&&result.sourceReference===proposal.source.reference&&text(result.continuationReference)&&result.links?.oldToNew===result.continuationReference&&result.links?.newToOld===result.sourceReference;
}
module.exports={writeDocumentBatches,planRollover,verifyContinuation};
