'use strict';
// Deterministic checks/assembly for PO-accepted sourced records. No NLP, provider
// selection, agent dispatch, approval, machine-policy edits or backlog mutations.
const {fingerprint}=require('./project-adapter-contract.cjs');
const {admitInput}=require('./meeting-notes-contract.cjs');
const text=x=>typeof x==='string'&&x.trim().length>0;
const kinds=['purpose','user','outcome','scope','exclusion','functional','quality','constraint','decision','alternative','conflict','assumption','question','vision','goal','complexity','working-agreement'];
const sections=[['Purpose, users and outcomes',['purpose','user','outcome']],['Product Vision and Goal',['vision','goal']],['Scope and exclusions',['scope','exclusion']],['Functional requirements',['functional']],['Quality profile and verification',['quality']],['Constraints, assumptions and complexity',['constraint','assumption','complexity']],['Decisions, rationale, alternatives and conflicts',['decision','alternative','conflict']],['Open questions and owners',['question']],['Working agreements and downstream references',['working-agreement']]];
function assert(ok,message){if(!ok)throw Error(message);}
function validateQuality(q){
 assert(q&&typeof q==='object','Quality record required');
 assert(q.importance===null||q.importance===undefined||(Number.isInteger(q.importance)&&q.importance>=0&&q.importance<=10),'Quality importance is optional ordinal 0–10, not a target');
 assert(['<=','>=','==','in','obligation'].includes(q.comparator),'Supported quality comparison required');
 assert(text(q.scope)&&text(q.owner),'Quality scope and owner required');
 assert(['proposed','unknown'].includes(q.targetStatus),'Notes quality target remains proposed or unknown');
 if(q.target===null){assert(q.targetStatus==='unknown','Unknown quality target must remain unknown');return;}
 assert(q.targetStatus==='proposed','An available target remains proposed until separately approved');
 assert(text(q.unit)&&text(q.conditions)&&text(q.verification),'Target units, conditions and verification required');
 assert(q.comparator==='in'||q.comparator==='obligation'?Array.isArray(q.target)&&q.target.length>0&&q.target.every(text):typeof q.target==='number'&&Number.isFinite(q.target),'Measured target must be explicit, not an importance score');
}
function validateRecords(input,records){
 assert(admitInput(input).state==='ready','Actual transcript source required');
 assert(Array.isArray(records),'Structured PO records required');const ids=new Set();
 for(const r of records){
  assert(text(r.id)&&/^[A-Za-z0-9_-]+$/.test(r.id)&&!ids.has(r.id),'Unique stable requirement IDs required');ids.add(r.id);
  assert(kinds.includes(r.kind)&&text(r.text)&&['statement','interpretation','gap'].includes(r.basis),'Record kind, text and explicit evidence basis required');
  assert(Array.isArray(r.sources)&&r.sources.length>0&&r.sources.every(s=>s.reference===input.reference&&text(s.quote)&&input.text.includes(s.quote)),'Record source must identify an actual selected transcript passage');
  if(['question','conflict'].includes(r.kind))assert(text(r.owner),'Open question/conflict needs a recommended owner');
  if(r.kind==='quality')validateQuality(r.quality);
  if(r.links!==undefined)assert(Array.isArray(r.links)&&r.links.every(text),'Related references must be nonempty strings');
  assert(r.approved!==true,'Extraction does not approve a requirement or vision');
 }
 return structuredClone(records);
}
const escape=x=>String(x??'unknown').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\|/g,'\\|');
function render(records,{version,reference,meetingId,approvedProfile}){
 const out=[`## Proposed version ${version}`,'',`Meeting: ${escape(meetingId)} · Source: ${escape(reference)}`,'','Status: **Proposed**. Initial creation and source statements are not policy/vision approval.'];
 if(approvedProfile)out.push('',`Previously approved profile retained: ${escape(approvedProfile.reference)} · version ${escape(approvedProfile.version)}. This proposal does not replace it.`);
 out.push('','### Document index','',...sections.map(([heading])=>'- '+heading),'');
 for(const [heading,allowed] of sections){
  out.push('### '+heading,'');const items=records.filter(r=>allowed.includes(r.kind));
  if(!items.length)out.push('Unknown or not established in this source. Retain as a documentation gap; do not infer agreement.','');
  for(const r of items){
   out.push(`- **${r.id}** [${r.basis}] ${escape(r.text)}`);
   if(r.owner)out.push(`  Recommended owner: ${escape(r.owner)} (not a new assignment).`);
   if(r.quality){const q=r.quality;out.push(`  Importance: ${escape(q.importance)} / 10 (preference only). Target: ${q.target===null?'unknown':escape(q.comparator)+' '+escape(JSON.stringify(q.target))+' '+escape(q.unit)} (${q.targetStatus}).`,`  Scope: ${escape(q.scope)}. Conditions: ${escape(q.conditions)}. Verification: ${escape(q.verification)}. Owner: ${escape(q.owner)}.`);}
   if(r.links)out.push('  Related specification/backlog references: '+r.links.map(escape).join(', '));
   for(const source of r.sources)out.push(`  Source: ${escape(source.reference)} — “${escape(source.quote)}”`);
   out.push('');
  }
 }
 out.push('### Downstream use and approval','', 'Resolve the approved document/profile reference and version before refinement, architecture or testing. Missing approval, conflicting targets and proposed interpretations remain explicit gaps. Technical ADRs stay with their technical owner. Spike/Epic/Story promotion is a separate flow.','');
 return out.join('\n');
}
function markers(content){
 const values=[];for(const match of content.matchAll(/<!-- cadence-product-doc:([A-Za-z0-9+/=]+) -->/g)){
  let value;try{value=JSON.parse(Buffer.from(match[1],'base64').toString('utf8'));}catch{throw Error('Invalid documentation provenance marker');}
  assert(value.schemaVersion===1&&text(value.identity)&&text(value.projectKey)&&Number.isInteger(value.version)&&value.version>0&&/^[a-f0-9]{64}$/.test(value.inputHash),'Invalid documentation provenance marker');values.push(value);
 }
 return values;
}
function planDocumentation({input,records,binding,existing=null,approvedProfile=null}){
 if(admitInput(input).state!=='ready')return{state:'blocked',reason:'actual-transcript-required'};
 if(input.customerSync!==true||input.completed!==true)return{state:'not-triggered',reason:'completed-customer-sync-required'};
 assert(text(input.meetingId),'Stable meeting identity required');records=validateRecords(input,records);
 if(approvedProfile)assert(approvedProfile.approved===true&&text(approvedProfile.reference)&&Number.isInteger(approvedProfile.version)&&approvedProfile.version>0,'Previously approved profile needs actual reference/version');
 if(!binding)return{state:'draft',reason:'missing-documentation-binding',approval:'proposed',content:render(records,{version:1,reference:input.reference,meetingId:input.meetingId,approvedProfile})};
 assert(['projectKey','identity','destination','provider','account'].every(k=>text(binding[k])),'Explicit project documentation binding required');
 let previous=[];
 if(existing){
  assert(existing.identity===binding.identity&&existing.destination===binding.destination,'Existing documentation identity/destination mismatch');
  assert(typeof existing.content==='string'&&text(existing.revision)&&text(existing.reference),'Existing document must be readable with revision/reference');
  previous=markers(existing.content);assert(previous.length,'Existing document needs explicit ownership/adoption reconciliation');
  assert(previous.every((x,i)=>x.projectKey===binding.projectKey&&x.identity===binding.identity&&x.version===i+1),'Existing documentation provenance/versions conflict');
 }
 const inputHash=fingerprint({meetingId:input.meetingId,sourceReference:input.reference,transcript:input.text,records,approvedProfile});
 const known=previous.find(x=>x.inputHash===inputHash);
 const version=known?.version??previous.length+1;
 const base={apiVersion:1,identity:binding.identity,destination:binding.destination,provider:binding.provider,account:binding.account,expectedRevision:existing?.revision??null,inputHash,version,approval:'proposed'};
 if(known)return{...base,state:'ready',changed:false,content:existing.content};
 const marker=Buffer.from(JSON.stringify({schemaVersion:1,identity:binding.identity,projectKey:binding.projectKey,version,inputHash})).toString('base64');
 const block=render(records,{version,reference:input.reference,meetingId:input.meetingId,approvedProfile});
 const content=(existing?existing.content+'\n\n':'# Project product documentation\n\n')+block+`\n<!-- cadence-product-doc:${marker} -->\n`;
 return{...base,state:'ready',changed:true,content};
}
function publicationAssignment(plan,{runId,policyRef,leaseId}){
 assert(plan?.state==='ready','Documentation plan is not ready for persistence');
 assert([runId,policyRef,leaseId].every(text),'Publication run, policy and live lease references required');
 return{apiVersion:1,kind:'document-persistence',site:'notes.project-documentation',caller:{role:'po-assistant',runId},target:{identity:plan.identity,destination:plan.destination,provider:plan.provider,account:plan.account},expectedRevision:plan.expectedRevision,content:plan.content,policyRef,leaseId};
}
function compareQuality(base,proposal){
 if(base.target===null||proposal.target===null||base.target===undefined||proposal.target===undefined)return'unknown';
 if(base.unit!==proposal.unit||base.comparator!==proposal.comparator||base.scope!==proposal.scope||base.conditions!==proposal.conditions)return'conflict';
 if(fingerprint(base.target)===fingerprint(proposal.target))return'equal';
 if(base.comparator==='in'||base.comparator==='obligation'){
  if(!Array.isArray(base.target)||!Array.isArray(proposal.target))return'conflict';
  // Set-valued targets ignore order and duplicate entries; multiplicity is not a quality obligation.
  const subset=(a,b)=>a.every(x=>b.includes(x)),narrow=base.comparator==='in';
  if(subset(proposal.target,base.target)&&subset(base.target,proposal.target))return'equal';
  if(subset(proposal.target,base.target))return narrow?'stricter':'relaxation';
  if(subset(base.target,proposal.target))return narrow?'relaxation':'stricter';
  return'conflict';
 }
 if(typeof base.target!=='number'||typeof proposal.target!=='number'||!Number.isFinite(base.target)||!Number.isFinite(proposal.target))return'conflict';
 if(base.comparator==='<=')return proposal.target<base.target?'stricter':'relaxation';
 if(base.comparator==='>=')return proposal.target>base.target?'stricter':'relaxation';
 return'conflict';
}
function resolveProfile(baseline,pin,proposals=[]){
 assert(baseline?.approved===true&&text(baseline.reference)&&Number.isInteger(baseline.version)&&baseline.version>0,'Actual approved profile required');
 assert(pin?.reference===baseline.reference&&pin.version===baseline.version,'Approved profile reference/version conflict');
 assert(Array.isArray(baseline.metrics)&&Array.isArray(proposals),'Profile metric records required');
 for(const records of [baseline.metrics,proposals]){const ids=new Set();for(const metric of records){assert(text(metric.id)&&!ids.has(metric.id),'Profile requires unique stable metric IDs');ids.add(metric.id);}}
 const changes=proposals.map(proposal=>{const prior=baseline.metrics.find(m=>m.id===proposal.id);return{id:proposal.id,relationship:prior?compareQuality(prior,proposal):'added-obligation',proposal:structuredClone(proposal)};});
 return{state:changes.length?'review-required':'ready',reference:baseline.reference,version:baseline.version,metrics:structuredClone(baseline.metrics),proposals:changes};
}
module.exports={validateRecords,planDocumentation,publicationAssignment,compareQuality,resolveProfile};
