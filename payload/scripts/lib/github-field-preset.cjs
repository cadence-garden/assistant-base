'use strict';
const {fingerprint}=require('./project-adapter-contract.cjs');
const copy=structuredClone,text=x=>typeof x==='string'&&x.trim().length>0,equal=(a,b)=>fingerprint(a)===fingerprint(b);
function createFieldPreset({sourceRef, specifications, classificationMapping=null}) {
 if(!text(sourceRef)||!Array.isArray(specifications)||!specifications.length)throw Error('Declared field specifications and source required');
 specifications=copy(specifications);classificationMapping=copy(classificationMapping);
 const names=new Set(),aliasesByField=new Map();for(const spec of specifications){
  if(!text(spec.name)||names.has(spec.name.toLowerCase())||!['SINGLE_SELECT','NUMBER'].includes(spec.dataType))throw Error('Invalid/duplicate declared field');
  names.add(spec.name.toLowerCase());
  if(spec.dataType==='SINGLE_SELECT'&&(!Array.isArray(spec.options)||!spec.options.length||spec.options.some(x=>!text(x.name)||!text(x.color))||new Set(spec.options.map(x=>x.name)).size!==spec.options.length))throw Error('Invalid declared field options');
  if(spec.dataType==='SINGLE_SELECT'){for(const option of spec.options){if(option.description!=null&&typeof option.description!=='string')throw Error('Invalid declared option description');option.description??='';}}
  const aliases=spec.optionAliases??{};
  if(!aliases||Array.isArray(aliases)||typeof aliases!=='object'||(Object.keys(aliases).length&&spec.dataType!=='SINGLE_SELECT'))throw Error('Invalid declared option aliases');
  for(const [oldName,newName] of Object.entries(aliases)){if(!text(oldName)||!text(newName)||!spec.options.some(x=>x.name===newName)||spec.options.some(x=>x.name===oldName&&x.name!==newName))throw Error('Invalid declared option alias target');}
  aliasesByField.set(spec.name,copy(aliases));

 }
 if(classificationMapping!==null&&(!text(classificationMapping.fieldName)||!Array.isArray(classificationMapping.aliases)||!classificationMapping.aliases.every(text)))throw Error('Invalid classification mapping');
 function specification(name){const spec=specifications.find(x=>x.name===name);if(!spec)throw Error('Unsupported declared field');const {optionAliases,aliasEvidence,...definition}=spec;return copy(definition);}
 const canonicalOptionName=(name,fieldName)=>{const aliases=aliasesByField.get(fieldName);return aliases&&Object.hasOwn(aliases,name)?aliases[name]:name;};
function validateFieldInventory(inventory,scope){
 if(inventory?.apiVersion!==1||inventory.complete!==true||!text(inventory.evidenceRef)||!equal(inventory.scope,scope)
  ||!['project','provider','account','board'].every(k=>text(scope?.[k]))||!Array.isArray(inventory.fields))throw Error('Incomplete field inventory or scope');
 const ids=new Set();for(const f of inventory.fields){if(!text(f.id)||!text(f.name)||!text(f.dataType)||ids.has(f.id))throw Error('Invalid/duplicate field');ids.add(f.id);}
 return inventory;
}
const inventoryFingerprint=i=>fingerprint({scope:i.scope,fields:copy(i.fields).sort((a,b)=>a.id.localeCompare(b.id))});
const normalized=f=>({name:f.name,dataType:f.dataType,...(f.dataType==='SINGLE_SELECT'?{options:f.options?.map(({name,color,description})=>({name,color,description:description??''}))}:{})});
function verifyGitHubField({field,name}){
 const spec=specification(name),unresolved=[];
 if(!field||!equal(normalized(field),spec))unresolved.push('canonical-field-definition-mismatch');
 if(spec.options&&(!Array.isArray(field?.options)||!field.options.every(x=>text(x.id))||new Set(field.options.map(x=>x.id)).size!==field.options.length))unresolved.push('field-option-identities-unverified');
 return {verified:!unresolved.length,unresolved};
}
function planGitHubField({scope,inventory,decisionRef,name,fieldId}){
 validateFieldInventory(inventory,scope);if(!text(decisionRef))throw Error('Field setup decision required');
 const spec=specification(name),named=inventory.fields.filter(x=>x.name.toLowerCase()===name.toLowerCase()),unresolved=[];
 let field=fieldId?inventory.fields.find(x=>x.id===fieldId):named.length===1?named[0]:null;
 if(fieldId&&!field)unresolved.push('mapped-field-missing');
 if(!fieldId&&named.length>1)unresolved.push('ambiguous-field-name');
 if(!field&&name===classificationMapping?.fieldName&&inventory.fields.some(x=>classificationMapping.aliases.map(a=>a.toLowerCase()).includes(x.name.toLowerCase())))unresolved.push('existing-classification-needs-mapping');
 let desired=copy(spec),action=field?'reuse':'create';
 if(field&&field.dataType!==spec.dataType)unresolved.push('existing-field-type-conflict');
 if(field&&spec.options){
  const options=field.options;
  if(!Array.isArray(options)||!options.every(x=>text(x.id)&&text(x.name))||new Set(options.map(x=>x.id)).size!==options.length||new Set(options.map(x=>x.name)).size!==options.length)unresolved.push('existing-option-identities-unverified');
  else if(options.some(x=>!spec.options.some(y=>y.name===canonicalOptionName(x.name,name)))||new Set(options.map(x=>canonicalOptionName(x.name,name))).size!==options.length)unresolved.push('existing-classification-options-conflict');
  else desired.options=spec.options.map(x=>{const old=options.find(y=>canonicalOptionName(y.name,name)===x.name);return {...x,...(old?{id:old.id}:{})};});
 }
 if(field&&!verifyGitHubField({field,name}).verified)action='update';
 const body={apiVersion:1,scope:copy(scope),sourceRef,decisionRef,name,fieldId:field?.id??null,action,desired,
  inventoryFingerprint:inventoryFingerprint(inventory),unresolved};return {...body,fingerprint:fingerprint(body)};
}
async function applyGitHubFieldPlan({plan,adapter,resolveFieldPreset,authorize,saveReceipt}){
 plan=copy(plan);const receipts=[];let fieldId=plan?.fieldId??null;
 const result=(state,reason)=>({state,reason,verified:state==='verified',fieldId,receipts:copy(receipts)});
 if(plan?.apiVersion!==1||!Array.isArray(plan.unresolved)||plan.unresolved.length)return result('blocked','unresolved-field-plan');
 const {fingerprint:claimed,...body}=plan;if(fingerprint(body)!==claimed)return result('blocked','changed-field-plan');
 if(plan.sourceRef!==sourceRef||typeof resolveFieldPreset!=='function')return result('blocked','missing-field-source');
 if(adapter?.apiVersion!==1||typeof adapter.inventory!=='function')return result('blocked','missing-field-adapter');
 const read=async()=>validateFieldInventory(copy(await adapter.inventory(copy(plan.scope))),plan.scope);
 let contract,current;
 try{contract=copy(await resolveFieldPreset(sourceRef,copy(plan.scope)));current=await read();}catch{return result('blocked','field-source-or-inventory-unavailable');}
 if(contract?.sourceRef!==sourceRef||!equal(contract.scope,plan.scope)||contract.decisionRef!==plan.decisionRef
  ||contract.name!==plan.name||!equal(contract.specification,specification(plan.name)))return result('blocked','field-source-mismatch');
 if(inventoryFingerprint(current)!==plan.inventoryFingerprint)return result('blocked','field-inventory-drift');
 if(!equal(planGitHubField({scope:plan.scope,inventory:current,decisionRef:contract.decisionRef,name:contract.name,fieldId:contract.fieldId}),plan))return result('blocked','field-source-plan-mismatch');
 if(plan.action==='reuse')return result('verified',null);
 const method=plan.action==='create'?'createField':'updateField';
 if(typeof adapter[method]!=='function'||typeof authorize!=='function'||typeof saveReceipt!=='function')return result('blocked','missing-field-write-capability');
 const request={scope:plan.scope,sourceRef,decisionRef:plan.decisionRef,fieldId,definition:plan.desired,expectedInventoryFingerprint:plan.inventoryFingerprint};
 const receipt={apiVersion:1,scope:plan.scope,sourceRef,decisionRef:plan.decisionRef,name:plan.name,requestId:fingerprint(request)};
 const record=async x=>{receipts.push(copy(x));if(await saveReceipt(copy(x))!==true)throw Error('receipt-unconfirmed');};let attempted=false;
 try{
  if(!equal(await resolveFieldPreset(sourceRef,copy(plan.scope)),contract))return result('blocked','field-source-drift');
  if(await authorize(copy({...request,operation:method}))!==true)return result('blocked','not-authorized');
  if(inventoryFingerprint(await read())!==plan.inventoryFingerprint)return result('blocked','field-inventory-drift');
  await record({...receipt,fieldId,state:'write-intent'});attempted=true;const response=await adapter[method](copy(request));
  if(plan.action==='create'){if(!text(response?.id)||current.fields.some(x=>x.id===response.id))return result('uncertain','invalid-field-id');fieldId=response.id;}
  await record({...receipt,fieldId,state:'applied'});
  const after=await read(),field=after.fields.find(x=>x.id===fieldId);
  if(!verifyGitHubField({field,name:plan.name}).verified)return result('uncertain','field-readback-mismatch');
  if(plan.action==='update'&&current.fields.find(x=>x.id===fieldId)?.options?.some(old=>!field.options.some(x=>x.id===old.id&&x.name===canonicalOptionName(old.name,plan.name))))return result('uncertain','existing-option-identity-changed');
  const expected=copy(current);if(plan.action==='create')expected.fields.push(field);else expected.fields=expected.fields.map(x=>x.id===fieldId?field:x);
  if(inventoryFingerprint(after)!==inventoryFingerprint(expected))return result('uncertain','field-readback-drift');
  await record({...receipt,fieldId,state:'verified'});return result('verified',null);
 }catch{return result(attempted?'uncertain':'blocked','field-write-or-receipt-uncertain');}
}
return {sourceRef,specification,validateFieldInventory,verifyGitHubField,planGitHubField,applyGitHubFieldPlan};
}
module.exports={createFieldPreset};
