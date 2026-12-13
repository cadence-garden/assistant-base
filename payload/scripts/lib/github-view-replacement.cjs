'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const {validateInventory,inventoryFingerprint,planViews}=require('./project-view-contract.cjs');
const copy=structuredClone,text=x=>typeof x==='string'&&x.trim().length>0,equal=(a,b)=>a===undefined||b===undefined?a===b:fingerprint(a)===fingerprint(b);
const sameSet=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&equal([...a].sort(),[...b].sort());
function createViewReplacement({verifyCompiled}) {
 if(typeof verifyCompiled!=='function')throw Error('Declared compiled verification required');
function presentationResult(compiled,inventory,exceptionRef){
 const gaps=[];
 if(!Array.isArray(compiled.presentation)||!Array.isArray(compiled.viewOrder)||!Array.isArray(compiled.definitions))return {accepted:false,gaps};
 if(!equal(inventory.views.map(x=>x.name),compiled.viewOrder))return {accepted:false,gaps};
 for(const d of compiled.definitions){
  const v=inventory.views.find(x=>x.name===d.name),p=compiled.presentation.find(x=>x.name===d.name);
  if(!v||!p||v.layout!==d.layout||v.filter!==d.filter||!sameSet(v.visibleFieldIds,d.visibleFieldIds))return {accepted:false,gaps};
  if(!equal(v.visibleFieldIds,d.visibleFieldIds))gaps.push({key:d.key,property:'visibleFieldOrder',expected:d.visibleFieldIds,actual:v.visibleFieldIds});
  if(!sameSet(v.fieldOrder,p.fieldOrder))return {accepted:false,gaps};
  if(!equal(v.fieldOrder,p.fieldOrder))gaps.push({key:d.key,property:'exposedFieldOrder',expected:p.fieldOrder,actual:v.fieldOrder});
  if(['groupByFieldIds','verticalGroupByFieldIds','sortByFields'].some(k=>v[k]===undefined||!equal(v[k],p[k])))return {accepted:false,gaps};
 }
 return {accepted:!gaps.length||text(exceptionRef),gaps};
}
function declaredPolicyResult(compiled,inventory,exceptionRef){
 const presentation=presentationResult(compiled,inventory,exceptionRef);
 if(!presentation.accepted)return {accepted:false,reason:'presentation-readback-mismatch',gaps:presentation.gaps,unresolved:[]};
 // An independently resolved exception permits only observed same-set ordering
 // permutations. Never project absent/extra fields or unknown process properties.
 const projected=copy(inventory);
 if(text(exceptionRef))for(const gap of presentation.gaps){
  const property=gap.property==='visibleFieldOrder'?'visibleFieldIds':gap.property==='exposedFieldOrder'?'fieldOrder':null;
  const definition=compiled.definitions.find(x=>x.key===gap.key),view=projected.views.find(x=>x.name===definition?.name);
  if(!property||!view||!sameSet(gap.actual,gap.expected))return {accepted:false,reason:'invalid-presentation-exception',gaps:presentation.gaps,unresolved:[]};
  view[property]=copy(gap.expected);
 }
 let policy;
 try{policy=verifyCompiled({compiled:copy(compiled),inventory:projected});}catch{return {accepted:false,reason:'declared-policy-unavailable',gaps:presentation.gaps,unresolved:[]};}
 if(typeof policy?.verified!=='boolean'||!Array.isArray(policy?.unresolved)||!policy.unresolved.every(text))return {accepted:false,reason:'invalid-declared-policy-result',gaps:presentation.gaps,unresolved:[]};
 if(!policy.verified||policy.unresolved.length)return {accepted:false,reason:'declared-policy-unverified',gaps:presentation.gaps,unresolved:copy(policy.unresolved)};
 return {accepted:true,gaps:presentation.gaps,unresolved:[]};
}

function planGitHubViewReplacement({scope,inventory,compiled,replacementDecisionRef,receipts=[],stagedBindings={},replacedViewIds,presentationOrderExceptionRef}){
 validateInventory(inventory,scope);
 if(!text(replacementDecisionRef)||compiled.unresolved.length||!equal(compiled.scope,scope)||inventory.viewsOrderComplete!==true)throw Error('Explicit source-resolved replacement with ordered inventory required');
 const admission=planViews({scope,inventory:{...inventory,views:[]},definitions:compiled.definitions.map(({viewId,...x})=>x),sourceRef:compiled.sourceRef});
 if(admission.unresolved.length)throw Error('Invalid replacement definitions');
 const stageIds=Object.values(stagedBindings),unresolved=[];
 if(!stageIds.every(text)||new Set(stageIds).size!==stageIds.length)throw Error('Invalid reconciled staging bindings');
 for(const [key,id] of Object.entries(stagedBindings)){
  const definition=compiled.definitions.find(x=>x.key===key),view=inventory.views.find(x=>x.id===id);
  if(!definition||!view||!['name','layout'].every(k=>equal(view[k],definition[k]))||!sameSet(view.visibleFieldIds,definition.visibleFieldIds)
   ||(!equal(view.visibleFieldIds,definition.visibleFieldIds)&&!text(presentationOrderExceptionRef))||![definition.filter,''].includes(view.filter))throw Error('Staged identity/readback does not match source');
 }
 if(receipts.length&&!receipts.some(x=>['replacement-verified','replacement-configured-with-gaps'].includes(x.state))){
  const created=receipts.filter(x=>x.state==='created').map(x=>x.viewId);
  if(!created.length||created.some(id=>!stageIds.includes(id))||receipts.filter(x=>x.state==='create-intent').length!==created.length)unresolved.push('prior-replacement-requires-reconciliation');
 }
 const replaced=replacedViewIds??inventory.views.filter(x=>!stageIds.includes(x.id)).map(x=>x.id);
 if(replaced.some(id=>stageIds.includes(id))||!equal(new Set([...replaced,...stageIds]).size,inventory.views.length)
  ||inventory.views.some(x=>![...replaced,...stageIds].includes(x.id)))throw Error('Replacement set or staging inventory changed');
 const body={apiVersion:1,scope:copy(scope),compiled:copy(compiled),replacementDecisionRef,replacedViewIds:copy(replaced),stagedBindings:copy(stagedBindings),presentationOrderExceptionRef:presentationOrderExceptionRef??null,
  inventoryFingerprint:inventoryFingerprint(inventory),unresolved};return {...body,fingerprint:fingerprint(body)};
}
async function applyGitHubViewReplacement({plan,adapter,resolveViewContract,authorize,saveReceipt}){
 plan=copy(plan);const receipts=[],createdViewIds=[];let attempted=false;
 const result=(state,reason)=>({state,reason,verified:state==='verified',receipts:copy(receipts),createdViewIds:copy(createdViewIds)});
 if(plan?.apiVersion!==1||plan.unresolved?.length||!Array.isArray(plan.replacedViewIds))return result('blocked','unresolved-replacement-plan');
 const {fingerprint:claimed,...body}=plan;if(fingerprint(body)!==claimed)return result('blocked','changed-replacement-plan');
 if(adapter?.apiVersion!==1||typeof adapter.inventory!=='function'||typeof resolveViewContract!=='function')return result('blocked','missing-replacement-source-or-adapter');
 const read=async()=>validateInventory(copy(await adapter.inventory(copy(plan.scope))),plan.scope);
 let current,contract;
 try{current=await read();contract=copy(await resolveViewContract(plan.compiled.sourceRef,copy(plan.scope)));}catch{return result('blocked','replacement-source-or-inventory-unavailable');}
 if(!contract||!equal(contract.compiled,plan.compiled)||!equal(contract.scope,plan.scope)||contract.replacementDecisionRef!==plan.replacementDecisionRef
  ||(contract.presentationOrderExceptionRef??null)!==plan.presentationOrderExceptionRef)return result('blocked','replacement-source-mismatch');
 if(!equal(planGitHubViewReplacement({scope:plan.scope,inventory:current,compiled:contract.compiled,replacementDecisionRef:contract.replacementDecisionRef,receipts:contract.receipts??[],stagedBindings:contract.stagedBindings??{},replacedViewIds:contract.replacedViewIds,presentationOrderExceptionRef:contract.presentationOrderExceptionRef}),plan))return result('blocked','replacement-source-plan-mismatch');
 const existingPolicy=declaredPolicyResult(plan.compiled,current,plan.presentationOrderExceptionRef);
 if(existingPolicy.accepted){
  const gaps=existingPolicy.gaps;
  return {...result(gaps.length?'configured-with-gaps':'verified',gaps.length?'manual-presentation-required':null),coreVerified:true,gaps};
 }
 if(!plan.replacedViewIds.length&&existingPolicy.reason!=='presentation-readback-mismatch')return {...result('blocked',existingPolicy.reason),unresolved:existingPolicy.unresolved};
 if(!['create','update','delete'].every(k=>typeof adapter[k]==='function')||typeof authorize!=='function'||typeof saveReceipt!=='function')return result('blocked','missing-replacement-write-capability');
 const record=async x=>{receipts.push(copy(x));if(await saveReceipt(copy(x))!==true)throw Error('receipt-unconfirmed');};
 const write=async(action,viewId,definition)=>{
  const latest=await resolveViewContract(plan.compiled.sourceRef,copy(plan.scope));
  if(!latest||!equal(latest.compiled,contract.compiled)||latest.replacementDecisionRef!==contract.replacementDecisionRef||!equal(latest.scope,plan.scope)
   ||(latest.presentationOrderExceptionRef??null)!==plan.presentationOrderExceptionRef)throw Error('source-drift');
  const request={scope:plan.scope,sourceRef:plan.compiled.sourceRef,replacementDecisionRef:plan.replacementDecisionRef,viewId,definition,
   expectedInventoryFingerprint:inventoryFingerprint(current)};
  if(await authorize(copy({...request,operation:action}))!==true)throw Error('not-authorized');
  const fresh=await read();
  if(inventoryFingerprint(fresh)!==inventoryFingerprint(current))throw Error('inventory-drift');
  if(action==='delete'){
   const freshStaged={...fresh,views:fresh.views.filter(x=>createdViewIds.includes(x.id))};
   const policy=declaredPolicyResult(plan.compiled,freshStaged,plan.presentationOrderExceptionRef);
   if(!policy.accepted)throw Error('pre-delete-'+policy.reason);
  }
  await record({...request,requestId:fingerprint(request),state:action+'-intent'});attempted=true;
  return adapter[action](copy(request));
 };
 try{
  // Stage all source-defined views before removing the explicitly replaced set.
  // Duplicate names during staging are not verified configuration; there is no atomic provider operation.
  for(const definition of plan.compiled.definitions){
   let viewId=plan.stagedBindings[definition.key],after,expected;
   if(!viewId){
    const created=await write('create',null,{...definition,filter:''});
    if(!text(created?.id)||current.views.some(x=>x.id===created.id))throw Error('invalid-created-id');
    viewId=created.id;await record({scope:plan.scope,replacementDecisionRef:plan.replacementDecisionRef,key:definition.key,viewId,state:'created'});
    after=await read();expected=copy(current);expected.views.push({id:viewId,name:definition.name,layout:definition.layout,filter:'',visibleFieldIds:definition.visibleFieldIds});
    const actual=after.views.find(x=>x.id===viewId);
    if(text(plan.presentationOrderExceptionRef)&&sameSet(actual?.visibleFieldIds,definition.visibleFieldIds))expected.views.at(-1).visibleFieldIds=actual.visibleFieldIds;
    if(inventoryFingerprint(after)!==inventoryFingerprint(expected))throw Error('create-readback-drift');current=after;
   }
   createdViewIds.push(viewId);
   await write('update',viewId,definition);after=await read();expected=copy(current);
   expected.views=expected.views.map(x=>x.id===viewId?{...x,name:definition.name,layout:definition.layout,filter:definition.filter,visibleFieldIds:definition.visibleFieldIds}:x);
   const actual=after.views.find(x=>x.id===viewId);
   if(text(plan.presentationOrderExceptionRef)&&sameSet(actual?.visibleFieldIds,definition.visibleFieldIds))expected.views.find(x=>x.id===viewId).visibleFieldIds=actual.visibleFieldIds;
   if(inventoryFingerprint(after)!==inventoryFingerprint(expected))throw Error('update-readback-drift');current=after;
  }
  const stagedInventory={...current,views:current.views.filter(x=>createdViewIds.includes(x.id))};
  const stagedPolicy=declaredPolicyResult(plan.compiled,stagedInventory,plan.presentationOrderExceptionRef);
  if(!stagedPolicy.accepted){
   await record({scope:plan.scope,replacementDecisionRef:plan.replacementDecisionRef,createdViewIds,state:'staged-policy-blocked',reason:stagedPolicy.reason,unresolved:stagedPolicy.unresolved});
   return {...result(attempted?'uncertain':'blocked','staged-'+stagedPolicy.reason),unresolved:stagedPolicy.unresolved};
  }
  for(const id of plan.replacedViewIds){
   await write('delete',id,null);const after=await read(),expected=copy(current);expected.views=expected.views.filter(x=>x.id!==id);
   if(inventoryFingerprint(after)!==inventoryFingerprint(expected))throw Error('delete-readback-drift');current=after;
  }
  const presentation=declaredPolicyResult(plan.compiled,current,plan.presentationOrderExceptionRef);
  if(!presentation.accepted)return {...result('uncertain','replacement-'+presentation.reason),unresolved:presentation.unresolved};
  await record({scope:plan.scope,replacementDecisionRef:plan.replacementDecisionRef,createdViewIds,state:presentation.gaps.length?'replacement-configured-with-gaps':'replacement-verified',gaps:presentation.gaps});
  return {...result(presentation.gaps.length?'configured-with-gaps':'verified',presentation.gaps.length?'manual-presentation-required':null),coreVerified:true,gaps:presentation.gaps};
 }catch(error){return result(attempted?'uncertain':'blocked',error.message);}
}
return {planGitHubViewReplacement,applyGitHubViewReplacement};
}
module.exports={createViewReplacement};
