'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const copy=structuredClone,text=x=>typeof x==='string'&&x.trim().length>0;
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
function createLabelPreset({sourceRef,preset}) {
 if(!text(sourceRef)||!Array.isArray(preset?.labels)||!Array.isArray(preset?.renames))throw Error('Declared labels and source required');
 preset=copy(preset);
 const names=new Set();for(const label of preset.labels){if(!text(label.name)||names.has(label.name.toLowerCase())||!/^([a-f0-9]{6})$/i.test(label.color)||!(label.description==null||typeof label.description==='string'))throw Error('Invalid/duplicate declared label');names.add(label.name.toLowerCase());}
 for(const rename of preset.renames){if(!text(rename.from)||!text(rename.to)||!names.has(rename.to.toLowerCase()))throw Error('Invalid declared label rename');}
const normalized=x=>({name:x.name,color:x.color.toLowerCase(),description:x.description??''});
function validateLabelInventory(inventory,scope){
 if(inventory?.apiVersion!==1||!equal(inventory.scope,scope)||inventory.complete!==true||!text(inventory.evidenceRef)
  ||!['project','provider','account','repository'].every(k=>text(scope?.[k]))
  ||!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(scope.repository)||!Array.isArray(inventory.labels))throw Error('Incomplete label inventory or scope');
 const ids=new Set(),names=new Set();
 for(const label of inventory.labels){
  if(!text(label.id)||ids.has(label.id)||!text(label.name)||names.has(label.name.toLowerCase())
   ||!Object.hasOwn(label,'description')||!/^([a-f0-9]{6})$/i.test(label.color)||!(label.description==null||typeof label.description==='string'))throw Error('Invalid or duplicate label');
  ids.add(label.id);names.add(label.name.toLowerCase());
 }
 return inventory;
}
function labelInventoryFingerprint(inventory){return fingerprint({scope:inventory.scope,
 labels:inventory.labels.map(x=>({id:x.id,...normalized(x)})).sort((a,b)=>a.id.localeCompare(b.id))});}
function verifyGitHubLabels({scope,inventory}){
 try{validateLabelInventory(inventory,scope);}catch{return {verified:false,unresolved:['label-inventory-unavailable-or-invalid'],extraLabelNames:[]};}
 const unresolved=[];
 for(const expected of preset.labels){
  const actual=inventory.labels.find(x=>x.name.toLowerCase()===expected.name.toLowerCase());
  if(!actual)unresolved.push(`required-label-missing:${expected.name}`);
  else if(!equal(normalized(actual),normalized(expected)))unresolved.push(`required-label-metadata-mismatch:${expected.name}`);
 }
 for(const alias of preset.renames??[])if(inventory.labels.some(x=>x.name===alias.from))unresolved.push(`retired-label-alias-present:${alias.from}`);
 return {verified:!unresolved.length,unresolved,extraLabelNames:inventory.labels.filter(x=>!preset.labels.some(p=>p.name===x.name)).map(x=>x.name)};
}
function planGitHubLabels({scope,inventory,decisionRef}){
 validateLabelInventory(inventory,scope);
 if(!text(decisionRef))throw Error('Label setup decision required');
 const operations=[],bindings={},unresolved=[];
 for(const label of preset.labels){
  const desired=normalized(label),named=inventory.labels.find(x=>x.name.toLowerCase()===label.name.toLowerCase());
  const aliases=inventory.labels.filter(x=>(preset.renames??[]).some(a=>a.to===label.name&&a.from===x.name));
  if((named&&aliases.length)||aliases.length>1){unresolved.push(`label-alias-collision:${label.name}`);continue;}
  const actual=named??aliases[0];
  if(actual){bindings[label.name]=actual.id;if(!equal(normalized(actual),desired))operations.push({action:'updateLabel',labelId:actual.id,previousName:actual.name,desired});}
  else operations.push({action:'createLabel',labelId:null,desired});
 }
 const body={apiVersion:1,scope:copy(scope),sourceRef,decisionRef,inventoryFingerprint:labelInventoryFingerprint(inventory),operations,bindings,unresolved};
 return {...body,fingerprint:fingerprint(body)};
}
async function applyGitHubLabelPlan({plan,adapter,resolveLabelPreset,authorize,saveReceipt}){
 plan=copy(plan);const receipts=[];
 const result=(state,reason,verification)=>({state,reason,verified:state==='verified',receipts:copy(receipts),...verification});
 if(!plan||plan.apiVersion!==1||!Array.isArray(plan.operations)||!Array.isArray(plan.unresolved)||plan.unresolved.length)return result('blocked','invalid-or-unresolved-label-plan');
 const {fingerprint:claimed,...body}=plan;if(fingerprint(body)!==claimed)return result('blocked','changed-label-plan');
 if(typeof resolveLabelPreset!=='function'||plan.sourceRef!==sourceRef)return result('blocked','missing-label-source-contract');
 if(adapter?.apiVersion!==1||typeof adapter.inventory!=='function')return result('blocked','missing-label-adapter');
 const read=async()=>validateLabelInventory(copy(await adapter.inventory(copy(plan.scope))),plan.scope);
 let contract,current;
 try{contract=copy(await resolveLabelPreset(sourceRef,copy(plan.scope)));current=await read();}catch{return result('blocked','label-source-or-inventory-unavailable');}
 if(contract?.sourceRef!==sourceRef||!equal(contract.scope,plan.scope)||contract.decisionRef!==plan.decisionRef
  ||!equal(contract.labels,preset.labels))return result('blocked','label-source-contract-mismatch');
 if(labelInventoryFingerprint(current)!==plan.inventoryFingerprint)return result('blocked','label-inventory-drift');
 if(!equal(planGitHubLabels({scope:plan.scope,inventory:current,decisionRef:contract.decisionRef}),plan))return result('blocked','label-source-plan-mismatch');
 let attempted=false;
 for(const op of plan.operations){
  if(typeof adapter[op.action]!=='function'||typeof authorize!=='function'||typeof saveReceipt!=='function')return result('blocked','missing-label-write-capability');
  const request={scope:plan.scope,sourceRef,decisionRef:plan.decisionRef,labelId:op.labelId,previousName:op.previousName,definition:op.desired,
   expectedInventoryFingerprint:labelInventoryFingerprint(current)};
  const receipt={apiVersion:1,scope:plan.scope,sourceRef,decisionRef:plan.decisionRef,name:op.desired.name,requestId:fingerprint(request)};
  const record=async x=>{receipts.push(copy(x));if(await saveReceipt(copy(x))!==true)throw Error('receipt-unconfirmed');};
  try{
   if(!equal(await resolveLabelPreset(sourceRef,copy(plan.scope)),contract))return result(attempted?'uncertain':'blocked','label-source-contract-drift');
   if(await authorize(copy({...request,operation:op.action}))!==true)return result(attempted?'uncertain':'blocked','not-authorized');
   if(labelInventoryFingerprint(await read())!==labelInventoryFingerprint(current))return result(attempted?'uncertain':'blocked','label-inventory-drift');
   await record({...receipt,labelId:op.labelId,state:'write-intent'});attempted=true;
   const response=await adapter[op.action](copy(request));
   const labelId=op.labelId??response?.id;
   if(!text(labelId)||(op.action==='createLabel'&&current.labels.some(x=>x.id===labelId)))return result('uncertain','invalid-label-id');
   const after=await read(),expected=copy(current),value={id:labelId,...op.desired};
   if(op.action==='createLabel')expected.labels.push(value);
   else expected.labels=expected.labels.map(x=>x.id===labelId?value:x);
   if(labelInventoryFingerprint(after)!==labelInventoryFingerprint(expected))return result('uncertain','label-readback-drift');
   current=after;await record({...receipt,labelId,state:'verified'});
  }catch{return result(attempted?'uncertain':'blocked','label-write-or-receipt-uncertain');}
 }
 const verification=verifyGitHubLabels({scope:plan.scope,inventory:current});
 return result(verification.verified?'verified':'uncertain',verification.verified?null:'label-preset-readback-mismatch',verification);
}
return {preset:copy(preset),sourceRef,validateLabelInventory,verifyGitHubLabels,planGitHubLabels,applyGitHubLabelPlan};
}
module.exports={createLabelPreset};
