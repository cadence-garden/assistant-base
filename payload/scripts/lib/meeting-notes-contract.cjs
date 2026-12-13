'use strict';
// Pure record decisions used by the notes workflow. No provider or model calls.
const crypto = require('node:crypto');
const {branches,validateSource,validateResult,selectResearch}=require('./meeting-research-contract.cjs');
const success = new Set(['found', 'no_match']);
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
function admitInput(input) {
  if (!input || !nonempty(input.text) || !nonempty(input.reference)) return {state:'blocked', reason:'missing-readable-transcript'};
  if (input.kind !== 'transcript') return {state:'clarification', reason:'confirm-record-of-actual-conversation'};
  return {state:'ready'};
}
function interval({current, previous, firstMeeting = false, cadenceDays, override}) {
  const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  if (override) {
    if (!date(override.from) || !date(override.to) || override.from > override.to) throw new Error('Invalid explicit interval');
    return {...override};
  }
  if (!date(current)) return null;
  if (previous) { if (!date(previous) || previous > current) throw new Error('Invalid previous meeting'); return {from:previous,to:current}; }
  if (!firstMeeting || !Number.isInteger(cadenceDays) || cadenceDays <= 0) return null;
  return {from:new Date(Date.parse(current)-cadenceDays*86400000).toISOString().slice(0,10),to:current};
}
function accountResearch(results = {}, topic) {
  const coverage = branches.map(branch => {
    const r = results[branch];
    if (!r) return {branch,topic,state:'missing_response',complete:false,reason:'No researcher receipt'};
    if (!validateResult(r) || r.topic !== topic) return {branch,topic,state:'invalid_response',complete:false,reason:'Malformed or wrong-topic receipt'};
    if (branch === 'communications') {
      const channels = ['chat','email'].map(source => {
        const part = r.channels?.[source];
        return {source,state:!part?'missing_response':validateResult(part)&&part.topic===topic?part.state:'invalid_response',
          complete:validateResult(part)&&part.topic===topic&&success.has(part.state)&&part.gaps.every(g=>g.resolvedBy)};
      });
      return {branch,topic,state:r.state,checkedAt:r.checkedAt,channels,complete:success.has(r.state)&&r.gaps.every(g=>g.resolvedBy)&&channels.every(c=>c.complete)};
    }
    return {branch,topic,state:r.state,checkedAt:r.checkedAt,complete:success.has(r.state)&&r.gaps.every(g=>g.resolvedBy)};
  });
  return {coverage,complete:coverage.every(c=>c.complete)};
}
function orderTopics(topics) {
  if (new Set(topics.map(t=>t.id)).size !== topics.length) throw new Error('Consolidate topic mentions before ordering');
  const reliable = topics.every(t => Number.isFinite(t.priority?.rank) && nonempty(t.priority?.source)
    && t.priority?.verified === true && nonempty(t.priority?.scale))
    && new Set(topics.map(t=>t.priority.scale)).size <= 1;
  return {basis:reliable?'backlog-priority':'first-mention',topics:[...topics].sort((a,b)=>
    (reliable ? a.priority.rank-b.priority.rank : 0) || a.firstMention-b.firstMention)};
}
function carryActions(actions) {
  const seen = new Map();
  for (const a of actions) {
    if (!nonempty(a.id) || !nonempty(a.origin)) throw new Error('Action requires stable origin identity');
    if (seen.has(a.id) && JSON.stringify(seen.get(a.id)) !== JSON.stringify(a)) throw new Error('Conflicting action copies require reconciliation');
    seen.set(a.id,a);
  }
  const unresolved=[],resolved=[];
  for (const a of seen.values()) {
    const completed = nonempty(a.scopeFingerprint) && a.completion?.verified === true && a.completion?.scopeFingerprint === a.scopeFingerprint && nonempty(a.completion?.reference);
    const dismissed = a.dismissal?.human === true && a.dismissal?.explicit === true && nonempty(a.dismissal?.reference);
    (completed || dismissed ? resolved : unresolved).push(structuredClone(a));
  }
  return {unresolved,resolved,total:unresolved.length};
}
function actionHandoff(actions) {
  return actions.map(a => ({...structuredClone(a),executeInNotes:false,
    eligibleForSeparateExecutor: Boolean(a.assignee?.kind === 'agent' && !a.held
      && nonempty(a.scopeFingerprint) && a.approval?.scopeFingerprint === a.scopeFingerprint
      && nonempty(a.approval?.reference) && a.approval?.authorized === true
      && a.reconciled === true && !a.completion && !a.dismissal)}));
}
function appendTopicUpdate({document, expectedHash, topicHeading, runId, contributionId, delta, changed}) {
  if (hash(document) !== expectedHash) throw new Error('Concurrent edit: reread and reconcile');
  if (!changed) return {document,changed:false};
  if (![runId,contributionId].every(x=>typeof x==='string' && /^[a-zA-Z0-9_-]+$/.test(x))) throw new Error('Invalid update identity');
  const marker=`<!-- cadence-update:${runId}:${contributionId} -->`;
  if (document.includes(marker)) return {document,changed:false};
  if (!nonempty(delta) || !/^### [^\n]+$/.test(topicHeading)) throw new Error('Invalid topic update');
  const lines=document.split('\n');
  const matches=lines.flatMap((l,i)=>l===topicHeading?[i]:[]);
  if (matches.length!==1) throw new Error('Topic identity needs reconciliation');
  const start=matches[0];
  let end=lines.findIndex((l,i)=>i>start && /^#{1,3} /.test(l));
  if(end<0) end=lines.length;
  lines.splice(end,0,`#### Run #${runId}`, '', delta, '', marker, '');
  return {document:lines.join('\n'),changed:true};
}
module.exports={branches,hash,admitInput,interval,validateSource,validateResult,accountResearch,selectResearch,orderTopics,carryActions,actionHandoff,appendTopicUpdate};
