'use strict';
// Neutral, additive iteration-field setup. No issue assignments or calendar updates.
const {fingerprint}=require('./project-adapter-contract.cjs');
const {validateInventory,inventoryFingerprint}=require('./project-view-contract.cjs');
const copy=structuredClone,text=x=>typeof x==='string'&&x.trim().length>0;
const equal=(a,b)=>fingerprint(a)===fingerprint(b);
function assert(ok,message){if(!ok)throw Error(message);}
function day(value){assert(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value),'Explicit ISO calendar date required');const d=new Date(value+'T00:00:00Z');assert(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value,'Invalid calendar date');return d.getTime()/86400000;}
function calendar(iterations){
 assert(Array.isArray(iterations)&&iterations.length>0,'Explicit iterations required');
 const sorted=copy(iterations).sort((a,b)=>day(a.startDate)-day(b.startDate));
 for(let n=0;n<sorted.length;n++){const i=sorted[n];assert(Number.isInteger(i.duration)&&i.duration>0,'Positive iteration duration required');day(i.startDate);if(n)assert(day(sorted[n-1].startDate)+sorted[n-1].duration<=day(i.startDate),'Overlapping iterations');}
 return sorted;
}
function resolveIterations(iterations,date){const now=day(date),sorted=calendar(iterations);return{current:sorted.find(i=>day(i.startDate)<=now&&now<day(i.startDate)+i.duration)||null,previous:sorted.filter(i=>day(i.startDate)+i.duration<=now).at(-1)||null};}
function normalizeDefinition(value){
 const d=copy(value);assert(d&&Object.keys(d).every(k=>['key','name','decisionRef','fieldId','duration','iterations'].includes(k)),'Unsupported iteration definition');
 assert(text(d.key)&&text(d.name)&&text(d.decisionRef),'Explicit iteration identity and decision required');assert(d.duration!==undefined,'Explicit process iteration duration required');
 assert(Number.isInteger(d.duration)&&d.duration>0,'Positive default duration required');
 d.iterations=calendar(d.iterations.map(i=>({...i,duration:i.duration??d.duration})));
 for(const i of d.iterations)assert(text(i.title)&&Object.keys(i).every(k=>['title','startDate','duration'].includes(k)),'Explicit iteration title and supported properties required');
 assert(new Set(d.iterations.map(i=>i.title)).size===d.iterations.length,'Duplicate iteration title');
 return d;
}
function iterationInventory(inventory,scope){
 validateInventory(inventory,scope);
 assert(inventory.fields.every(f=>text(f.name)&&text(f.dataType)),'Complete field names and types required for iteration provisioning');
 return inventory;
}
function matches(field,definition){
 if(field?.dataType!=='ITERATION'||field.name!==definition.name||field.configuration?.duration!==definition.duration)return false;
 const actual=field.configuration.iterations;
 if(!Array.isArray(actual)||actual.some(i=>!text(i.id))||new Set(actual.map(i=>i.id)).size!==actual.length)return false;
 return equal(actual.map(({title,startDate,duration})=>({title,startDate,duration})).sort((a,b)=>a.startDate.localeCompare(b.startDate)),definition.iterations);
}
function planIterationField({scope,inventory,definition,receipts=[]}){
 scope=copy(scope);inventory=copy(inventory);definition=normalizeDefinition(definition);receipts=copy(receipts);iterationInventory(inventory,scope);
 const relevant=receipts.filter(r=>equal(r.scope,scope)&&r.key===definition.key),ids=[...new Set(relevant.map(r=>r.fieldId).filter(text))];
 const unresolved=[],gap=reason=>unresolved.push({key:definition.key,reason});let fieldId=definition.fieldId??ids[0]??null;
 if(ids.length>1||(definition.fieldId&&ids.length&&definition.fieldId!==ids[0]))gap('conflicting-field-binding');
 if(!fieldId&&relevant.some(r=>r.state==='create-intent'))gap('uncertain-create-reconcile');
 if(fieldId){if(!matches(inventory.fields.find(f=>f.id===fieldId),definition))gap('mapped-calendar-differs');}
 else if(inventory.fields.some(f=>f.name===definition.name))gap('existing-name-needs-mapping');
 const body={apiVersion:1,scope,definition,fieldId,action:fieldId?'reuse':'create',inventoryFingerprint:inventoryFingerprint(inventory),unresolved};
 return{...body,fingerprint:fingerprint(body)};
}
async function applyIterationFieldPlan({plan,adapter,authorize,saveReceipt}){
 plan=copy(plan);const receipts=[];let fieldId=plan?.fieldId??null,attempted=false;
 const result=(state,reason)=>({state,reason,verified:state==='verified',fieldId,receipts:copy(receipts)});
 if(plan?.apiVersion!==1||!Array.isArray(plan.unresolved)||plan.unresolved.length)return result('blocked','unresolved-plan');
 const {fingerprint:claimed,...body}=plan;if(fingerprint(body)!==claimed)return result('blocked','changed-plan');
 if(adapter?.apiVersion!==1||typeof adapter.inventory!=='function')return result('blocked','missing-adapter');
 const read=async()=>iterationInventory(copy(await adapter.inventory(copy(plan.scope))),plan.scope);
 let before;try{before=await read();}catch{return result('blocked','inventory-unavailable');}
 if(inventoryFingerprint(before)!==plan.inventoryFingerprint)return result('blocked','inventory-drift-replan');
 if(plan.action==='reuse')return matches(before.fields.find(f=>f.id===fieldId),plan.definition)?result('verified',null):result('blocked','mapped-calendar-differs');
 if(typeof adapter.createIterationField!=='function'||typeof authorize!=='function'||typeof saveReceipt!=='function')return result('blocked','missing-authority-or-capability');
 const receipt={apiVersion:1,scope:plan.scope,key:plan.definition.key,requestId:fingerprint([plan.scope,plan.definition])};
 const record=async value=>{receipts.push(copy(value));if(await saveReceipt(copy(value))!==true)throw Error('receipt-unconfirmed');};
 const request={scope:plan.scope,definition:plan.definition,requestId:receipt.requestId,expectedInventoryFingerprint:plan.inventoryFingerprint};
 try{
  if(await authorize(copy({...request,operation:'create-iteration-field'}))!==true)return result('blocked','not-authorized');
  if(inventoryFingerprint(await read())!==plan.inventoryFingerprint)return result('blocked','inventory-drift-replan');
  await record({...receipt,state:'create-intent'});attempted=true;
  const created=await adapter.createIterationField(copy(request));
  if(!text(created?.id)||before.fields.some(f=>f.id===created.id))return result('uncertain','invalid-created-id');
  fieldId=created.id;await record({...receipt,fieldId,state:'created'});
  const after=await read(),field=after.fields.find(f=>f.id===fieldId),expected=copy(before);
  if(!matches(field,plan.definition))return result('uncertain','calendar-readback-differs');
  expected.fields.push(field);
  if(inventoryFingerprint(after)!==inventoryFingerprint(expected))return result('uncertain','create-readback-drift');
  await record({...receipt,fieldId,state:'verified'});return result('verified',null);
 }catch{return result(attempted?'uncertain':'blocked','write-or-receipt-uncertain');}
}
module.exports={apiVersion:1,normalizeDefinition,resolveIterations,planIterationField,applyIterationFieldPlan};
