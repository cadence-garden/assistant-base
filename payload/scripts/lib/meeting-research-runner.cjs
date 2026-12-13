'use strict';
// Portable orchestration over caller-resolved capabilities. No implicit tools,
// credentials, filesystem or model. Delegation is supplied, never simulated here.
const {selectResearch,validateResult,validateSource}=require('./meeting-research-contract.cjs');
const nonempty=value=>typeof value==='string'&&value.trim().length>0;
const date=value=>nonempty(value)&&!Number.isNaN(Date.parse(value));
const successful=result=>['found','no_match'].includes(result.state)&&result.gaps.every(g=>g.resolvedBy);
async function bounded(operation,{timeoutMs,signal,label}) {
  const controller=new AbortController();
  let timer,abort;
  try {
    if(signal?.aborted) throw new Error('cancelled');
    const interrupted=new Promise((_,reject)=>{
      abort=()=>{controller.abort();reject(new Error('cancelled'));};
      signal?.addEventListener('abort',abort,{once:true});
      timer=setTimeout(()=>{controller.abort();reject(new Error(label+'-timeout'));},timeoutMs);
    });
    return await Promise.race([Promise.resolve().then(()=>{if(controller.signal.aborted) throw new Error('cancelled');return operation(controller.signal);}),interrupted]);
  } finally {clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
function reconcileResult(assignment,choice,prior,incoming) {
  if(!validateResult(incoming)||incoming.topic!==assignment.topic||incoming.scopeFingerprint!==assignment.scopeFingerprint) throw new Error('invalid-receipt');
  if(assignment.branch!=='communications'||assignment.source) return incoming;
  const selected=choice.sources?.length?choice.sources:['chat','email'];
  if(selected.some(source=>!['chat','email'].includes(source))) throw new Error('invalid-selected-source');
  const channels={};
  for(const source of ['chat','email']) {
    const part=selected.includes(source)?incoming.channels?.[source]:prior?.channels?.[source];
    if(!validateResult(part)||part.topic!==assignment.topic||part.scopeFingerprint!==assignment.scopeFingerprint) throw new Error('invalid-channel-receipt');
    channels[source]=structuredClone(part);
  }
  // Only selected channels may change. The owner derives an honest envelope;
  // a generic successful envelope cannot hide a blocked or stale channel.
  const parts=Object.values(channels);
  const state=parts.some(p=>p.state==='blocked')?'blocked':parts.some(p=>p.state==='unavailable')?'unavailable':parts.some(p=>p.state==='found')?'found':'no_match';
  const merged={topic:assignment.topic,scopeFingerprint:assignment.scopeFingerprint,state,channels,
    searchedScope:Object.entries(channels).map(([source,p])=>source+': '+p.searchedScope).join('; '),
    checkedAt:parts.reduce((latest,p)=>Date.parse(p.checkedAt)>Date.parse(latest)?p.checkedAt:latest,parts[0].checkedAt)};
  for(const field of ['sources','findings','priorityEvidence','gaps','consumedContributionIds']) merged[field]=parts.flatMap(p=>structuredClone(p[field]));
  merged.consumedContributionIds=[...new Set(merged.consumedContributionIds)];
  if(!validateResult(merged)) throw new Error('invalid-channel-envelope');
  return merged;
}
function fulfilled(outcome,request,result) {
  const evidence=request.source?result.channels?.[request.source]||result:result;
  return outcome?.fingerprint===request.fingerprint&&outcome.resolved===true&&date(outcome.checkedAt)
    && validateResult(evidence)&&successful(evidence)&&outcome.checkedAt===evidence.checkedAt
    && ((nonempty(outcome.reference)&&evidence.sources.some(s=>s.reference===outcome.reference))
      || (nonempty(outcome.searchedScope)&&outcome.searchedScope===evidence.searchedScope));
}
async function runResearch({assignments,records={},contributions=[],requests=[],handledRequests=[],limits,dispatch,checkpoint,signal,validateReceipt}) {
  for(const k of ['maxAttempts','timeoutMs','concurrency']) if(!Number.isInteger(limits?.[k])||limits[k]<=0) throw new Error('Positive finite '+k+' required');
  const state={records:structuredClone(records),contributions:structuredClone(contributions),attempts:{},events:[],unfinished:[]};
  const keys=assignments.map(a=>`${a.branch}:${a.topic}${a.source?':'+a.source:''}`);
  if(new Set(keys).size!==keys.length) throw new Error('Duplicate assignment');
  if(validateReceipt!==undefined&&typeof validateReceipt!=='function') throw new Error('Selected receipt validator must be a function');
  const accepts=(result,assignment)=>{
    if(!validateReceipt) return true; // Existing Notes contract/behavior remains the default.
    try {return validateReceipt(structuredClone(result),structuredClone(assignment))===true;}
    catch {return false;}
  };
  const selectCurrent=()=>{
    const selectable={...state.records};
    for(let i=0;i<assignments.length;i++) if(!accepts(selectable[keys[i]],assignments[i])) delete selectable[keys[i]];
    // Invalid recovered evidence remains in state.records for diagnosis/recovery;
    // it is never admitted as reusable or completed under the selected contract.
    return selectResearch({assignments,records:selectable,contributions:state.contributions,requests,handledRequests:[...handled]});
  };
  const handled=new Set(handledRequests);
  const selectedRequests=choice=>{
    const assignment=assignments[keys.indexOf(choice.key)];
    return requests.filter(q=>choice.requests.includes(q.fingerprint)&&q.origin==='reviewer'&&q.inScope===true
      &&q.branch===assignment.branch&&q.topic===assignment.topic
      &&(!q.source||q.source===assignment.source||choice.sources?.includes(q.source)));
  };
  let persistenceFailed=false;
  async function persist() {
    if(!checkpoint) {state.checkpoint={state:'unbound'};return;}
    try {
      await bounded(checkpointSignal=>checkpoint(structuredClone({...state,handledRequests:[...handled]}),{signal:checkpointSignal}),{timeoutMs:limits.timeoutMs,signal,label:'checkpoint'});
      state.checkpoint={state:'saved'};
    } catch(error) {
      // A rejected or interrupted write may still have persisted. Retain the
      // complete recoverable state and require reconciliation before resuming.
      state.checkpoint={state:'uncertain',reason:error.message};
      state.events.push({outcome:'checkpoint-uncertain',reason:error.message});
      persistenceFailed=true;
    }
  }
  while(!signal?.aborted&&!persistenceFailed) {
    const selected=selectCurrent();
    const pending=selected.filter(s=>s.action==='research'&&(state.attempts[s.key]||0)<limits.maxAttempts);
    if(!pending.length) break;
    const wave=pending.slice(0,limits.concurrency);
    const returns=await Promise.all(wave.map(async choice=>{
      const assignment=assignments[keys.indexOf(choice.key)];
      state.attempts[choice.key]=(state.attempts[choice.key]||0)+1;
      try {
        if(typeof dispatch!=='function') return {choice,error:'dispatch-unavailable'};
        const receipt=await bounded(dispatchSignal=>dispatch({assignment:structuredClone(assignment),prior:structuredClone(state.records[choice.key]),
          shared:structuredClone(state.contributions.filter(c=>c.topic===assignment.topic)),
          requests:structuredClone(selectedRequests(choice)),selectedSources:structuredClone(choice.sources||[]),
          attempt:state.attempts[choice.key],signal:dispatchSignal}),{timeoutMs:limits.timeoutMs,signal,label:'dispatch'});
        const result=reconcileResult(assignment,choice,state.records[choice.key],receipt?.result);
        if(!accepts(result,assignment)) return {choice,error:'invalid-selected-receipt',rejectedReceipt:structuredClone(result)};
        const adds=receipt.contributions||[];
        if(!Array.isArray(adds)||adds.some(c=>!c||!nonempty(c.id)||c.topic!==assignment.topic||c.originBranch!==assignment.branch||!validateSource(c.source)||!nonempty(c.observation)||!date(c.checkedAt)||!['backlog','documentation','history','communications'].includes(c.targetBranch))) return {choice,error:'invalid-contribution'};
        if(receipt.requestOutcomes!==undefined&&!Array.isArray(receipt.requestOutcomes)) return {choice,error:'invalid-request-outcomes'};
        return {choice,receipt:{...receipt,result}};
      } catch(e) {return {choice,error:e.message};}
    }));
    // Owner is the only shared-record writer. Results are reconciled after the wave.
    for(const {choice,receipt,error,rejectedReceipt} of returns) {
      if(error) {state.events.push({key:choice.key,outcome:error,attempt:state.attempts[choice.key]});if(rejectedReceipt) (state.rejectedReceipts||=[]).push({key:choice.key,attempt:state.attempts[choice.key],result:rejectedReceipt});continue;}
      const observed=new Map(state.contributions.map(c=>[c.id,JSON.stringify(c)]));
      const collisions=(receipt.contributions||[]).some(c=>{
        const encoded=JSON.stringify(c);
        if(observed.has(c.id)&&observed.get(c.id)!==encoded) return true;
        observed.set(c.id,encoded);return false;
      });
      if(collisions) {state.events.push({key:choice.key,outcome:'contribution-conflict'});continue;}
      state.records[choice.key]=structuredClone(receipt.result);
      for(const c of receipt.contributions||[]) if(!state.contributions.some(old=>old.id===c.id)) state.contributions.push(structuredClone(c));
      for(const request of selectedRequests(choice)) {
        if((receipt.requestOutcomes||[]).some(outcome=>fulfilled(outcome,request,receipt.result))) handled.add(request.fingerprint);
      }
      state.events.push({key:choice.key,outcome:receipt.result.state,attempt:state.attempts[choice.key]});
    }
    await persist();
  }
  state.unfinished=selectCurrent()
    .filter(s=>s.action==='research').map(s=>({...s,reason:persistenceFailed?'checkpoint-uncertain':signal?.aborted?'cancelled':'attempt-limit-or-unavailable'}));
  state.handledRequests=[...handled];
  if(!persistenceFailed) await persist();
  if(persistenceFailed) state.unfinished=state.unfinished.map(choice=>({...choice,reason:'checkpoint-uncertain'}));
  return state;
}
async function persistNotes({identity,destination,draft,expectedRevision,adapter}) {
  const pending={identity,destination,draft,state:'blocked',verified:false};
  if(!destination||!identity||typeof draft!=='string') return {...pending,reason:'missing-notes-binding'};
  if(!adapter||typeof adapter.read!=='function'||typeof adapter.compareAndSave!=='function') return {...pending,reason:'missing-storage-capability'};
  const validRevision=value=>typeof value==='string'&&value.trim().length>0;
  let current;
  try{current=await adapter.read(destination,identity);}catch(e){return {...pending,reason:'read-unavailable',detail:e.message};}
  if(current && (current.identity!==identity || !current.reference || !validRevision(current.revision) || typeof current.content!=='string')) return {...pending,reason:'invalid-current-record'};
  // Recover a save whose response was lost, without another write.
  if(current?.content===draft) return {...pending,state:'verified',verified:true,reference:current.reference,revision:current.revision,recovered:true};
  if((current?.revision??null)!==(expectedRevision??null)) return {...pending,reason:'revision-conflict'};
  try{
    await adapter.compareAndSave({identity,destination,content:draft,expectedRevision:expectedRevision??null});
    const saved=await adapter.read(destination,identity);
    if(saved?.identity!==identity||saved?.content!==draft||!saved?.reference||!validRevision(saved?.revision)) return {...pending,state:'uncertain',reason:'readback-mismatch'};
    return {...pending,state:'verified',verified:true,reference:saved.reference,revision:saved.revision};
  }catch(e){return {...pending,state:'uncertain',reason:'save-or-readback-failed',detail:e.message};}
}
module.exports={runResearch,persistNotes};
