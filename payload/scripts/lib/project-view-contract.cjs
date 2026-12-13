'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const copy=value=>structuredClone(value);
const text=value=>typeof value==='string'&&value.trim().length>0;
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
const layouts=['table','board','roadmap'];
const properties=['name','layout','filter','visibleFieldIds'];
function assert(ok,message){if(!ok)throw Error(message);}
function normalized(view){return Object.fromEntries(properties.map(key=>[key,view[key]]));}
function validateInventory(inventory,scope){
 assert(inventory?.apiVersion===1&&equal(inventory.scope,scope),'Inventory scope/version mismatch');
 for(const key of ['project','provider','account','repository','board'])assert(text(scope?.[key]),`Missing scope ${key}`);
 assert(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(scope.repository),'Invalid single repository scope');
 assert(inventory.complete===true&&inventory.fieldsComplete===true&&text(inventory.evidenceRef),'Incomplete inventory');
 assert(Array.isArray(inventory.views)&&Array.isArray(inventory.fields),'Missing inventory collections');
 const ids=new Set();for(const field of inventory.fields){assert(text(field.id)&&!ids.has(field.id),'Invalid/duplicate field');ids.add(field.id);}
 ids.clear();for(const view of inventory.views){
  assert(text(view.id)&&!ids.has(view.id)&&text(view.name)&&layouts.includes(view.layout)&&typeof view.filter==='string'
   &&Array.isArray(view.visibleFieldIds)&&view.visibleFieldIds.every(text)&&new Set(view.visibleFieldIds).size===view.visibleFieldIds.length,'Invalid/duplicate view');ids.add(view.id);
 }
 return inventory;
}
function inventoryFingerprint(inventory){return fingerprint({scope:inventory.scope,
 fields:[...inventory.fields].sort((a,b)=>a.id.localeCompare(b.id)),
 views:inventory.views.map(view=>({id:view.id,...normalized(view)})).sort((a,b)=>a.id.localeCompare(b.id)),
 viewOrder:inventory.viewsOrderComplete===true?inventory.views.map(view=>view.id):null});}
function scopedFilter(filter,repository){
 // Deliberately bounded subset: one mandatory repository conjunction, no unions.
 const prefix=`repo:${repository}`;
 return typeof filter==='string'&&(filter===prefix||filter.startsWith(prefix+' '))
  &&!/[()\r\n]/.test(filter)&&!/(?:^|\s)OR(?:\s|$)/i.test(filter)
  &&!/(?:^|\s)-?repo:/i.test(filter.slice(prefix.length));
}
function approvedBoardFilter(definition){
 const a=definition.filterApproval;
 return a?.scope==='board'&&text(a.decisionRef)&&a.exactFilter===definition.filter
  &&text(definition.filter)&&!/[\r\n\0]/.test(definition.filter)
  &&Object.keys(a).every(k=>['scope','decisionRef','exactFilter'].includes(k));
}
function planViews({scope,inventory,definitions,receipts=[],sourceRef}){
 scope=copy(scope);inventory=copy(inventory);definitions=copy(definitions);receipts=copy(receipts);
 validateInventory(inventory,scope);assert(Array.isArray(definitions)&&definitions.length>0,'Explicit selected definitions required');
 const keys=new Set(),targets=new Set(),operations=[],unresolved=[],bindings={};
 for(const definition of definitions){
  assert(text(definition.key)&&!keys.has(definition.key),'Invalid/duplicate definition key');keys.add(definition.key);
  const gap=reason=>unresolved.push({key:definition.key,reason});
  if(Object.keys(definition).some(k=>!['key','viewId','decisionRef','filterApproval','requiredFieldIds',...properties].includes(k))){gap('unsupported-property');continue;}
  if(!text(definition.decisionRef)||!text(definition.name)||!layouts.includes(definition.layout)
   ||!Array.isArray(definition.visibleFieldIds)||!definition.visibleFieldIds.every(text)
   ||new Set(definition.visibleFieldIds).size!==definition.visibleFieldIds.length){gap('invalid-definition');continue;}
  if(!scopedFilter(definition.filter,scope.repository)&&!approvedBoardFilter(definition)){gap('repository-filter-required');continue;}
  if((definition.requiredFieldIds!==undefined&&(!Array.isArray(definition.requiredFieldIds)||!definition.requiredFieldIds.every(text)))||[...definition.visibleFieldIds,...(definition.requiredFieldIds||[])].some(id=>!inventory.fields.some(field=>field.id===id))){gap('required-field-missing');continue;}
  const relevant=receipts.filter(r=>equal(r.scope,scope)&&r.key===definition.key);
  const receiptIds=[...new Set(relevant.map(r=>r.viewId).filter(text))];
  if(receiptIds.length>1){gap('conflicting-receipts');continue;}
  const viewId=definition.viewId??receiptIds[0]??null;
  if(definition.viewId!=null&&(!text(definition.viewId)||(receiptIds.length&&receiptIds[0]!==definition.viewId))){gap('conflicting-view-binding');continue;}
  if(!viewId&&relevant.some(r=>r.state==='create-intent')){gap('uncertain-create-reconcile');continue;}
  const desired=normalized(definition);
  if(viewId){
   if(targets.has(viewId)){gap('duplicate-view-target');continue;}targets.add(viewId);
   const existing=inventory.views.find(v=>v.id===viewId);
   if(!existing){gap('mapped-view-missing');continue;}
   bindings[definition.key]=viewId;
   if(!equal(normalized(existing),desired))operations.push({key:definition.key,action:'update',viewId,desired,decisionRef:definition.decisionRef,...(definition.filterApproval?{filterApproval:copy(definition.filterApproval)}:{})});
  }else{
   if(inventory.views.some(v=>v.name===desired.name)||operations.some(op=>op.desired.name===desired.name)){gap('existing-name-needs-mapping');continue;}
   operations.push({key:definition.key,action:'create',viewId:null,desired,decisionRef:definition.decisionRef,...(definition.filterApproval?{filterApproval:copy(definition.filterApproval)}:{})});
  }
 }
 const body={apiVersion:1,scope,definitions,sourceRef:sourceRef??null,inventoryFingerprint:inventoryFingerprint(inventory),operations,bindings,unresolved};
 return {...body,fingerprint:fingerprint(body)};
}
async function applyViewPlan({plan,adapter,authorize,saveReceipt,resolveViewContract}){
 plan=copy(plan);const receipts=[];const bindings={...plan?.bindings};
 const result=(state,reason)=>({state,reason,verified:state==='verified',receipts:copy(receipts),bindings:copy(bindings)});
 if(plan?.apiVersion!==1||!Array.isArray(plan.operations)||!Array.isArray(plan.unresolved)||plan.unresolved.length)return result('blocked','unresolved-plan');
 const {fingerprint:claimed,...body}=plan;if(fingerprint(body)!==claimed)return result('blocked','changed-plan');
 if(!text(plan.sourceRef)||typeof resolveViewContract!=='function')return result('blocked','missing-source-contract');
 let contract;
 try{contract=copy(await resolveViewContract(plan.sourceRef,copy(plan.scope)));}catch{return result('blocked','source-contract-unavailable');}
 if(!Array.isArray(plan.definitions)||!contract||contract.sourceRef!==plan.sourceRef||!equal(contract.scope,plan.scope)
   ||!Array.isArray(contract.definitions)||!equal(contract.definitions,plan.definitions))return result('blocked','source-contract-mismatch');
 if(adapter?.apiVersion!==1||typeof adapter.inventory!=='function')return result('blocked','missing-adapter');
 const read=async()=>validateInventory(copy(await adapter.inventory(copy(plan.scope))),plan.scope);
 let current,attempted=false;try{current=await read();}catch{return result('blocked','inventory-unavailable');}
 if(inventoryFingerprint(current)!==plan.inventoryFingerprint)return result('blocked','inventory-drift-replan');
 // Rebuild from separately resolved authority, not from an agent's operation list.
 let admitted;
 try{admitted=planViews({scope:contract.scope,inventory:current,definitions:contract.definitions,
   receipts:contract.receipts??[],sourceRef:contract.sourceRef});}catch{return result('blocked','invalid-source-contract');}
 if(!equal(admitted,plan))return result('blocked','source-plan-mismatch');
 if(contract.viewOrderRequired!==undefined&&typeof contract.viewOrderRequired!=='boolean')return result('blocked','invalid-source-contract');
 if(contract.viewOrderRequired===true
   &&(!Array.isArray(contract.viewOrder)||!equal(contract.viewOrder,contract.definitions.map(x=>x.name))))return result('blocked','missing-preset-tab-order');
 if(contract.viewOrder!==undefined){
  if(current.viewsOrderComplete!==true)return result('blocked','tab-order-readback-unavailable');
  const projected=copy(current.views);
  for(const op of plan.operations){
   if(op.action==='create')projected.push({...op.desired});
   else {const target=projected.find(x=>x.id===op.viewId);if(target)Object.assign(target,op.desired);}
  }
  if(!equal(projected.map(x=>x.name),contract.viewOrder))return result('blocked','tab-set-or-order-reconciliation-required');
 }
 const record=async receipt=>{receipts.push(copy(receipt));if(await saveReceipt(copy(receipt))!==true)throw Error('Receipt persistence not confirmed');};
 for(const op of plan.operations){
  if(typeof authorize!=='function'||typeof saveReceipt!=='function')return result('blocked','missing-authority-or-receipt-store');
  if(typeof adapter.update!=='function'||(op.action==='create'&&typeof adapter.create!=='function'))return result('blocked','unsupported-operation');
  const requestId=fingerprint([plan.scope,op.key,op.desired]);
  const receipt={apiVersion:1,scope:plan.scope,key:op.key,requestId,viewId:op.viewId,sourceRef:plan.sourceRef};
  let viewId=op.viewId;
  const write=async(action,definition)=>{
   const latest=copy(await resolveViewContract(plan.sourceRef,copy(plan.scope)));
   if(!latest||latest.sourceRef!==plan.sourceRef||!equal(latest.scope,plan.scope)||!equal(latest.definitions,plan.definitions)
    ||!equal(latest.viewOrder??null,contract.viewOrder??null)||latest.viewOrderRequired!==contract.viewOrderRequired
    ||(latest.viewOrderRequired===true&&(!Array.isArray(latest.viewOrder)||!equal(latest.viewOrder,latest.definitions.map(x=>x.name)))))throw Error('source-contract-drift');
   const request={scope:plan.scope,key:op.key,viewId,definition,requestId,sourceRef:plan.sourceRef,decisionRef:op.decisionRef,...(op.filterApproval?{filterApproval:op.filterApproval}:{}),expectedInventoryFingerprint:inventoryFingerprint(current)};
   if(await authorize(copy({...request,operation:action}))!==true)throw Error('not-authorized');
   const fresh=await read();if(inventoryFingerprint(fresh)!==inventoryFingerprint(current))throw Error('inventory-drift-replan');
   await record({...receipt,viewId,state:action==='create'?'create-intent':'update-intent'});
   attempted=true;
   return adapter[action](copy(request));
  };
  try{
   if(op.action==='create'){
    // Persist uncertain intent before any provider write: no blind create retry.
    const created=await write('create',{...op.desired,filter:''});
    if(!text(created?.id)||current.views.some(v=>v.id===created.id))return result('uncertain','invalid-created-id');
    viewId=created.id;bindings[op.key]=viewId;
    await record({...receipt,viewId,state:'created'});
    const after=await read(),expected=copy(current);
    expected.views.push({id:viewId,...op.desired,filter:''});
    if(inventoryFingerprint(after)!==inventoryFingerprint(expected))return result('uncertain','create-readback-drift');
    current=after;
   }
   await write('update',op.desired);
   const after=await read(),expected=copy(current);
   expected.views=expected.views.map(v=>v.id===viewId?{id:viewId,...op.desired}:v);
   if(inventoryFingerprint(after)!==inventoryFingerprint(expected))return result('uncertain','update-readback-drift');
   current=after;
   await record({...receipt,viewId,state:'verified'});
  }catch(error){return result(attempted?'uncertain':'blocked',['not-authorized','inventory-drift-replan','source-contract-drift'].includes(error.message)?error.message:'write-or-receipt-uncertain');}
 }
 if(contract.viewOrder!==undefined&&(current.viewsOrderComplete!==true||!equal(current.views.map(x=>x.name),contract.viewOrder)))return result('uncertain','tab-set-or-order-readback-mismatch');
 return result('verified',null);
}
// Presentation is a separate checkpoint: providers may require a native UI route.
// A default is never authority to replace a confirmed custom grouping.
function planBacklogGrouping({view,fields,bindings={},choice,capabilities={},fieldTypes={}}){
 const desired=choice===undefined?{field:null}:copy(choice);
 const result={source:choice===undefined?'default':'project',desired,operations:[],unresolved:[]};
 const gap=reason=>({...result,state:'unresolved',unresolved:[reason]});
 if(!view?.id)return gap('backlog-view-binding-missing');
 if(!Array.isArray(view.groupByFieldIds))return gap('grouping-readback-unavailable');
 if(desired===null){result.desired={field:null};}
 else if(!desired||!Object.keys(desired).every(k=>['field','unassigned'].includes(k))
  ||(desired.field!==null&&!text(desired.field))||!['last',undefined].includes(desired.unassigned))return gap('invalid-grouping-choice');
 const logical=result.desired.field;
 const fieldId=logical===null?null:bindings[logical];
 if(logical!==null&&(!text(fieldId)||!fields?.some(f=>f.id===fieldId)))return gap('grouping-field-binding-missing');
 if(logical!==null&&fieldTypes[logical]&&fields.find(f=>f.id===fieldId)?.dataType!==fieldTypes[logical])return gap('grouping-field-type-mismatch');
 const ids=fieldId?[fieldId]:[];result.fieldIds=ids;
 if(choice===undefined&&view.groupByFieldIds.length&&!equal(view.groupByFieldIds,ids))return gap('existing-custom-grouping-needs-choice');
 if(!equal(view.groupByFieldIds,ids)){
  if(capabilities.write!==true)return gap('grouping-write-route-required');
  result.operations.push({action:'group',viewId:view.id,fieldIds:ids});
 }
 if(fieldId&&result.desired.unassigned==='last'&&view.unassignedPosition!=='last'){
  if(capabilities.unassignedLast!==true){result.unresolved.push('unassigned-position-unverified-or-unsupported');}
  else result.operations.push({action:'unassigned-last',viewId:view.id});
 }
 return {...result,groupingVerified:equal(view.groupByFieldIds,ids),orderingVerified:!fieldId||result.desired.unassigned!=='last'||view.unassignedPosition==='last',state:result.unresolved.length?'unresolved':result.operations.length?'proposed':'verified'};
}
module.exports={apiVersion:1,planBacklogGrouping,validateInventory,inventoryFingerprint,scopedFilter,planViews,applyViewPlan};
