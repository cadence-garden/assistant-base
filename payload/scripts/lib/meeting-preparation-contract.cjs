'use strict';
// Pure decisions for Prepare: backlog + previous notes only. No retrieval,
// dispatch, semantic extraction, storage or model calls. Adapters/agents supply
// normalized, source-checked records; validation does not establish source truth.
// SourceRecord is the shared validateSource contract.
//
// selectAttentionWindow({orderedIssues:[{id,scopeId,labels:[string],...}],
//   authorizedScope:string, orderingEvidence:{scopeId,direction:'highest-first',
//   complete:true,orderedIssueIds:[id],source:SourceRecord}})
// Ordering evidence covers all supplied in-scope candidates, before label/limit
// filtering. IDs are stable global issue identities, not positions or titles.
//
// planHistoryRead({meetingContext,previousNotes?,currentNotes?,visitedIds:[],
//   relevantEarlierLinks:[],firstMeetingConfirmation?})
// Notes/links: {id,meetingContext,occurredAt:ISO,state,source:SourceRecord}.
// Links additionally have relevant:true, authorized:true. Initial previousNotes
// is the resolved same-context binding. currentNotes is the note just read.
// First-meeting confirmation: {confirmed:true,meetingContext,source:SourceRecord}.
// Access failures never produce expected absence. Returned read requests are
// planning records, not proof that the note has been read.
//
// collectOpenQuestions({selectedIssues,issueReads:[],noteRecords:[],
//   normalizedQuestions:[],answerEvidence:[],meetingContext})
// Issue read: {id,state,bodyComplete:true,commentsComplete:true,source}.
// Note record adds questionsComplete:true,answersComplete:true to the note shape.
// Question: {id,originId,text,ownerKind:'issue'|'notes',ownerId,source,recordedAt,
//   continuation?:{proven:true,source},recommendedRole?}.
// Only a proven continuation shares another origin's identity; wording never
// establishes lineage. Unproven lineage is retained separately with a gap.
// Answer evidence: {id,originId,state:'answered'|'open'|'conflict',supported:true,
//   ownerKind,ownerId,source,recordedAt,supersedes?:[answerId]}.
// 'supported' records the agent's sourced semantic judgment, not a keyword match.
// Conflicting/open evidence stays active until a later cited resolution explicitly
// supersedes it. Sources may be issue bodies, comments or refinement replies.
//
// Preparation receipts add {branch:'backlog'|'history',meetingContext} to the
// shared validateResult envelope. History no_match requires either
// absence:{kind:'confirmed-first-meeting',confirmation:...} or
// historyCoverage:{complete:true,noteIds:[stableId]} from actually checked notes.
// accountPreparation/mergePreparationEvidence accept a receipts object keyed by
// exactly those two branches. Contributions use the shared shape plus optional
// contradicts:[contributionId]; both versions of a conflicting ID are preserved.
//
// planBriefUpdate({identity,currentContent,currentRevision,expectedRevision,
//   updates:[{topicId,contributionId,text,sourceFingerprint,topicTitle?}]})
// Append only attributed source deltas to the recovered same brief. Stable
// identity/payload markers prevent repeats; changed source/text creates a new
// delta without replacing human text. The agent supplies any explicit correction
// or resolution text. Use the existing runner persistNotes adapter for CAS/save/
// readback; this function performs no writes and grants no storage authority.
const {createHash} = require('node:crypto');
const {validateSource,validateResult} = require('./meeting-research-contract.cjs');
const branches = Object.freeze(['backlog','history']);
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const date = value => nonempty(value) && Number.isFinite(Date.parse(value));
const clone = value => structuredClone(value);
const canonical = value => JSON.stringify(value, function(key,item) {
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    return Object.fromEntries(Object.keys(item).sort().map(k=>[k,item[k]]));
  }
  return item;
});
const equal = (a,b) => canonical(a) === canonical(b);
const digest = value => createHash('sha256').update(value).digest('hex');
const assert = (condition,message) => { if (!condition) throw new Error(message); };
const list = (value,name) => { assert(Array.isArray(value),name+' must be an array'); return value; };
const unique = (values,name) => { assert(values.every(nonempty)&&new Set(values).size===values.length,'Unique stable '+name+' required'); };

function selectAttentionWindow({orderedIssues,authorizedScope,orderingEvidence,attentionLabel,limit=10}) {
  assert(Number.isSafeInteger(limit)&&limit>0,'Positive integer selection limit required');
  assert(nonempty(authorizedScope),'Authorized backlog scope required');
  assert(nonempty(attentionLabel),'Explicit attention label required');
  list(orderedIssues,'orderedIssues');
  assert(orderedIssues.every(i=>i&&nonempty(i.id)&&nonempty(i.scopeId)&&Array.isArray(i.labels)&&i.labels.every(nonempty)),'Invalid issue metadata');
  unique(orderedIssues.map(i=>i.id),'issue identities');
  const scoped = orderedIssues.filter(i=>i.scopeId===authorizedScope);
  assert(orderingEvidence?.scopeId===authorizedScope&&orderingEvidence.direction==='highest-first'
    &&orderingEvidence.complete===true&&validateSource(orderingEvidence.source)
    &&equal(orderingEvidence.orderedIssueIds,scoped.map(i=>i.id)),'Verified complete scoped priority ordering required');
  const matching = scoped.filter(i=>i.labels.includes(attentionLabel));
  return {selected:clone(matching.slice(0,limit)),matchedCount:matching.length,limit,orderingEvidence:clone(orderingEvidence)};
}

// Opt-in epic-first strategy. Inputs are semantic, source-checked observations;
// this pure function neither retrieves sources nor guesses review from status.
function selectEpicQuestionAgenda({orderedIssues,authorizedScope,orderingEvidence,hierarchyEvidence,
  meetingContext,issueReads=[],noteRecords=[],normalizedQuestions=[],answerEvidence=[],historyCheck,
  limit=10,maxCandidates}) {
  assert(Number.isSafeInteger(limit)&&limit>0,'Positive integer selection limit required');
  assert(Number.isSafeInteger(maxCandidates)&&maxCandidates>0,'Positive integer candidate budget required');
  assert(nonempty(authorizedScope)&&nonempty(meetingContext),'Authorized scope and meeting context required');
  list(orderedIssues,'orderedIssues');
  assert(orderedIssues.every(i=>i&&nonempty(i.id)&&nonempty(i.scopeId)&&nonempty(i.type)
    &&['open','closed'].includes(i.state)&&(i.parentId===null||nonempty(i.parentId))&&typeof i.inBacklog==='boolean'),'Invalid epic-first metadata');
  unique(orderedIssues.map(i=>i.id),'issue identities');
  const scoped=orderedIssues.filter(i=>i.scopeId===authorizedScope);
  assert(orderingEvidence?.scopeId===authorizedScope&&orderingEvidence.direction==='highest-first'
    &&orderingEvidence.complete===true&&validateSource(orderingEvidence.source)
    &&equal(orderingEvidence.orderedIssueIds,scoped.map(i=>i.id)),'Verified complete scoped priority ordering required');
  assert(hierarchyEvidence?.scopeId===authorizedScope&&hierarchyEvidence.complete===true&&validateSource(hierarchyEvidence.source)
    &&equal(hierarchyEvidence.parents,scoped.map(i=>({id:i.id,parentId:i.parentId}))),'Verified complete scoped hierarchy required');
  const out={strategy:'epic-first',limit,maxCandidates,selected:[],excluded:[],gaps:[],checkedCandidateIds:[],complete:false};
  if(historyCheck?.complete!==true||historyCheck.meetingContext!==meetingContext||!validateSource(historyCheck.source)
    ||!equal(historyCheck.noteIds,noteRecords.filter(n=>n.meetingContext===meetingContext).map(n=>n.id)))
    return {...out,gaps:[{reason:'incomplete-prior-answer-check'}]};
  const byId=new Map(scoped.map(i=>[i.id,i])),group=new Map(),orphans=[];
  const epics=scoped.filter(i=>i.type==='epic'&&i.state==='open'&&i.parentId===null);
  for(const epic of epics)group.set(epic.id,[]);
  for(const item of scoped){
    if(item.type==='epic'){
      if(item.parentId!==null)out.gaps.push({id:item.id,reason:'unsupported-nested-epic'});
      continue;
    }
    if(item.parentId===null){if(item.inBacklog)orphans.push(item);else out.excluded.push({id:item.id,reason:'orphan-outside-backlog'});continue;}
    const visited=new Set([item.id]);let parent=byId.get(item.parentId),invalid=false;
    while(parent&&parent.type!=='epic'){
      if(visited.has(parent.id)){invalid=true;break;}visited.add(parent.id);
      parent=parent.parentId===null?null:byId.get(parent.parentId);
    }
    if(invalid||!parent){out.gaps.push({id:item.id,reason:'unresolved-or-cyclic-parent'});continue;}
    if(group.has(parent.id))group.get(parent.id).push(item);
    else out.excluded.push({id:item.id,reason:'parent-epic-not-open-root'});
  }
  const spikeRank=item=>item.type==='spike'&&item.spikeEvidence?.work==='completed'
    &&item.spikeEvidence.review==='awaiting'?0:1;
  // Input order supplies stable priority/tie order; category precedence applies
  // only within one epic, never across epics or the final orphan queue.
  const candidates=epics.flatMap(e=>[e,...group.get(e.id).slice().sort((a,b)=>spikeRank(a)-spikeRank(b))]).concat(orphans);
  const inspected=candidates.slice(0,maxCandidates);
  const questions=collectOpenQuestions({selectedIssues:inspected,issueReads:issueReads.filter(r=>inspected.some(i=>i.id===r.id)),
    noteRecords,normalizedQuestions,answerEvidence,meetingContext});
  const historyGaps=questions.gaps.filter(g=>g.ownerKind==='notes');
  if(historyGaps.length)return {...out,gaps:out.gaps.concat(historyGaps)};
  for(const item of inspected){
    if(out.selected.length===limit)break;
    out.checkedCandidateIds.push(item.id);
    const read=issueReads.find(r=>r.id===item.id);
    if(!read||read.state!=='found'||read.bodyComplete!==true||read.commentsComplete!==true||!validateSource(read.source)){
      out.gaps.push({id:item.id,reason:'incomplete-body-or-discussion'});continue;
    }
    if(item.type==='spike'){
      const evidence=item.spikeEvidence;
      if(!evidence||!validateSource(evidence.source)||!['completed','unfinished'].includes(evidence.work)){
        out.gaps.push({id:item.id,reason:'unknown-spike-work-state'});continue;
      }
      if(evidence.work==='completed'){
        if(evidence.complete!==true||!validateSource(evidence.reviewSource)||!['awaiting','approved','rejected'].includes(evidence.review)
          ||(['approved','rejected'].includes(evidence.review)&&evidence.explicit!==true)){
          out.gaps.push({id:item.id,reason:'unknown-explicit-review-state'});continue;
        }
        if(evidence.review!=='awaiting'){out.excluded.push({id:item.id,reason:'findings-already-reviewed'});continue;}
      }else if(evidence.blockedDecision!==true){out.excluded.push({id:item.id,reason:'unfinished-spike-without-blocked-decision'});continue;}
    }
    const open=questions.openQuestions.filter(q=>q.occurrences.some(o=>o.ownerKind==='issue'&&o.ownerId===item.id));
    if(!open.length){out.excluded.push({id:item.id,reason:'no-unresolved-question'});continue;}
    const rows=[];
    for(const q of open){
      const origin=q.occurrences.find(o=>o.ownerKind==='issue'&&o.ownerId===item.id);
      if(!nonempty(origin.decision)||!Array.isArray(origin.options)||!origin.options.length||!origin.options.every(nonempty)
        ||!nonempty(origin.recommendation)||!Array.isArray(origin.evidence)||!origin.evidence.length||!origin.evidence.every(validateSource)){
        out.gaps.push({id:item.id,questionId:q.originId,reason:'incomplete-decision-options-recommendation-evidence'});continue;
      }
      rows.push({...clone(q),decision:origin.decision,options:clone(origin.options),recommendation:origin.recommendation,evidence:clone(origin.evidence)});
    }
    if(rows.length)out.selected.push({...clone(item),questions:rows});
  }
  if(candidates.length>maxCandidates&&out.selected.length<limit)out.gaps.push({reason:'candidate-budget-exhausted',remaining:candidates.length-maxCandidates});
  out.gaps.push(...questions.gaps.filter(g=>g.ownerKind!=='issue'&&g.ownerKind!=='notes'));
  out.conflicts=clone(questions.conflicts);out.complete=out.gaps.length===0&&out.conflicts.length===0;
  return out;
}

function confirmedFirst(confirmation,meetingContext) {
  return confirmation?.confirmed===true&&confirmation.meetingContext===meetingContext&&validateSource(confirmation.source);
}
function validNote(note,meetingContext) {
  return note&&nonempty(note.id)&&note.meetingContext===meetingContext&&date(note.occurredAt)&&validateSource(note.source);
}
function planHistoryRead({meetingContext,previousNotes,currentNotes,visitedIds=[],relevantEarlierLinks=[],firstMeetingConfirmation}) {
  assert(nonempty(meetingContext),'Meeting context required');
  unique(list(visitedIds,'visitedIds'),'visited note identities');
  list(relevantEarlierLinks,'relevantEarlierLinks');
  const out = {state:'complete',requests:[],visitedIds:[...visitedIds],stopped:[],gaps:[]};
  if (!currentNotes) {
    if (confirmedFirst(firstMeetingConfirmation,meetingContext)) {
      assert(previousNotes?.state!=='found','First-meeting confirmation conflicts with previous notes');
      return {...out,state:'expected_absence',confirmation:clone(firstMeetingConfirmation)};
    }
    if (!previousNotes||previousNotes.state!=='found') {
      return {...out,state:previousNotes?.state==='unavailable'?'unavailable':'blocked',
        gaps:[{reason:previousNotes?.state==='no_match'?'unconfirmed-history-absence':'previous-notes-unavailable',state:previousNotes?.state||'unbound'}]};
    }
    assert(validNote(previousNotes,meetingContext),'Invalid or wrong-context previous notes');
    if (visitedIds.includes(previousNotes.id)) return {...out,stopped:[{id:previousNotes.id,reason:'cycle-or-already-visited'}]};
    return {...out,state:'read',requests:[clone(previousNotes)]};
  }
  assert(validNote(currentNotes,meetingContext),'Invalid or wrong-context current notes');
  if (currentNotes.state!=='found') return {...out,state:currentNotes.state==='unavailable'?'unavailable':'blocked',gaps:[{id:currentNotes.id,reason:'note-read-incomplete',state:currentNotes.state}]};
  if (!out.visitedIds.includes(currentNotes.id)) out.visitedIds.push(currentNotes.id);
  const requested = new Set();
  for (const link of relevantEarlierLinks) {
    assert(link&&nonempty(link.id),'Stable linked note identity required');
    let reason;
    if (link.relevant!==true) reason='unrelated';
    else if (link.authorized!==true) reason='outside-authorized-archive';
    else if (link.meetingContext!==meetingContext) reason='different-meeting-context';
    else if (out.visitedIds.includes(link.id)) reason='cycle-or-already-visited';
    else if (requested.has(link.id)) reason='duplicate-link';
    else if (!validNote(link,meetingContext)) reason='unverified-link-or-date';
    else if (Date.parse(link.occurredAt)>=Date.parse(currentNotes.occurredAt)) reason='not-earlier';
    else if (link.state!=='found') reason='linked-note-unavailable';
    if (reason) {
      out.stopped.push({id:link.id,reason});
      if (['unverified-link-or-date','linked-note-unavailable'].includes(reason)) out.gaps.push({id:link.id,reason,state:link.state});
    } else { requested.add(link.id); out.requests.push(clone(link)); }
  }
  out.state=out.requests.length?'read':out.gaps.length?'partial':'complete';
  return out;
}

function collectOpenQuestions({selectedIssues=[],issueReads=[],noteRecords=[],normalizedQuestions=[],answerEvidence=[],meetingContext}) {
  assert(nonempty(meetingContext),'Meeting context required');
  for (const [name,value] of Object.entries({selectedIssues,issueReads,noteRecords,normalizedQuestions,answerEvidence})) list(value,name);
  unique(selectedIssues.map(i=>i?.id),'selected issue identities');
  unique(issueReads.map(r=>r?.id),'issue read identities');
  unique(noteRecords.map(r=>r?.id),'note identities');
  const issues = new Set(selectedIssues.map(i=>i.id));
  const notes = new Map(noteRecords.filter(n=>n.meetingContext===meetingContext).map(n=>[n.id,n]));
  const inScope = record => record.ownerKind==='issue'?issues.has(record.ownerId):record.ownerKind==='notes'&&notes.has(record.ownerId);
  const out = {openQuestions:[],answeredQuestions:[],gaps:[],excluded:[],conflicts:[],complete:false};
  for (const id of issues) {
    const read=issueReads.find(r=>r.id===id);
    if (!read||read.state!=='found'||read.bodyComplete!==true||read.commentsComplete!==true||!validateSource(read.source)) {
      out.gaps.push({ownerKind:'issue',ownerId:id,reason:'incomplete-body-or-discussion',state:read?.state||'missing_response'});
    }
  }
  for (const note of noteRecords) {
    if (note.meetingContext!==meetingContext) {out.excluded.push({id:note.id,reason:'different-meeting-context'});continue;}
    if (!validNote(note,meetingContext)||note.state!=='found'||note.questionsComplete!==true||note.answersComplete!==true) {
      out.gaps.push({ownerKind:'notes',ownerId:note.id,reason:'incomplete-note-read',state:note.state});
    }
  }
  const groups=new Map(),seenOccurrences=new Map();
  for (const q of normalizedQuestions) {
    assert(q&&[q.id,q.originId,q.text,q.ownerId].every(nonempty)&&validateSource(q.source)&&date(q.recordedAt),'Invalid normalized question');
    if (!inScope(q)) {out.excluded.push({id:q.id,reason:'question-outside-selected-sources'});continue;}
    const proven=q.id===q.originId||(q.continuation?.proven===true&&validateSource(q.continuation.source));
    const originId=proven?q.originId:q.id;
    if (!proven) out.gaps.push({id:q.id,reason:'unproven-lineage',claimedOriginId:q.originId});
    const occurrenceKey=q.id+'\0'+q.source.reference+'\0'+q.source.verifiedTarget;
    const prior=seenOccurrences.get(occurrenceKey);
    if (prior&&equal(prior,q)) continue;
    if (prior) out.conflicts.push({kind:'question-record-conflict',originId,records:[clone(prior),clone(q)]});
    seenOccurrences.set(occurrenceKey,clone(q));
    if (!groups.has(originId)) groups.set(originId,{originId,occurrences:[],answerEvidence:[]});
    const priorOrigin=groups.get(originId).occurrences.find(old=>old.id===originId);
    if (q.id===originId&&priorOrigin&&(priorOrigin.ownerKind!==q.ownerKind||priorOrigin.ownerId!==q.ownerId
      ||priorOrigin.source.reference!==q.source.reference||priorOrigin.source.verifiedTarget!==q.source.verifiedTarget)) {
      out.conflicts.push({kind:'question-origin-conflict',originId,records:[clone(priorOrigin),clone(q)]});
    }
    groups.get(originId).occurrences.push(clone(q));
  }
  const seenAnswers=new Map();
  for (const answer of answerEvidence) {
    assert(answer&&[answer.id,answer.originId,answer.ownerId].every(nonempty)&&date(answer.recordedAt)&&validateSource(answer.source)
      &&['answered','open','conflict'].includes(answer.state)&&Array.isArray(answer.supersedes||[])&&(answer.supersedes||[]).every(nonempty),'Invalid normalized answer evidence');
    if (!inScope(answer)) {out.excluded.push({id:answer.id,reason:'answer-outside-selected-sources'});continue;}
    if (answer.supported!==true) {out.gaps.push({id:answer.id,reason:'unsupported-answer-link'});continue;}
    const group=groups.get(answer.originId);
    if (!group) {out.excluded.push({id:answer.id,reason:'unknown-question-origin'});continue;}
    if (Date.parse(answer.recordedAt)<Math.min(...group.occurrences.map(q=>Date.parse(q.recordedAt)))) {
      out.gaps.push({id:answer.id,reason:'answer-before-known-question'});continue;
    }
    const prior=seenAnswers.get(answer.id);
    if (prior&&equal(prior,answer)) continue;
    if (prior) {
      for (const originId of new Set([prior.originId,answer.originId])) {
        out.conflicts.push({kind:'answer-record-conflict',originId,records:[clone(prior),clone(answer)]});
      }
    }
    seenAnswers.set(answer.id,clone(answer));group.answerEvidence.push(clone(answer));
  }
  for (const group of groups.values()) {
    const superseded=new Set(),invalidSupersessions=new Set();
    for (const answer of group.answerEvidence) for (const id of answer.supersedes||[]) {
      const earlier=group.answerEvidence.filter(a=>a.id===id);
      if (!earlier.length||earlier.some(a=>Date.parse(a.recordedAt)>=Date.parse(answer.recordedAt))) {
        out.gaps.push({id:answer.id,reason:'invalid-supersession',targetId:id});
        invalidSupersessions.add(answer.id);
      } else superseded.add(id);
    }
    const active=group.answerEvidence.filter(a=>!superseded.has(a.id));
    const recordConflict=out.conflicts.some(c=>c.originId===group.originId);
    const contradictory=active.some(a=>a.state==='conflict')||(active.some(a=>a.state==='answered')&&active.some(a=>a.state==='open'));
    if (contradictory) out.conflicts.push({kind:'conflicting-answer-evidence',originId:group.originId,records:clone(active)});
    const earliest=[...group.occurrences].sort((a,b)=>Date.parse(a.recordedAt)-Date.parse(b.recordedAt));
    const origin=earliest.find(q=>q.id===group.originId)||earliest[0];
    const row={...clone(group),text:origin.text,origin:clone(origin),activeAnswerEvidence:clone(active),
      state:recordConflict||contradictory?'conflict':invalidSupersessions.size?'open':active.some(a=>a.state==='answered')?'answered':'open'};
    (row.state==='answered'?out.answeredQuestions:out.openQuestions).push(row);
  }
  out.complete=out.gaps.length===0&&out.conflicts.length===0;
  return out;
}

function validatePreparationReceipt(receipt,meetingContext) {
  if (!nonempty(meetingContext)||!branches.includes(receipt?.branch)||receipt.meetingContext!==meetingContext||!validateResult(receipt)) return false;
  if (receipt.absence&&(receipt.branch!=='history'||receipt.state!=='no_match')) return false;
  if (receipt.branch==='history'&&receipt.state==='no_match') {
    if (receipt.absence?.kind==='confirmed-first-meeting') return confirmedFirst(receipt.absence.confirmation,meetingContext)&&receipt.gaps.length===0
      &&!(receipt.historyCoverage?.noteIds?.length);
    return receipt.historyCoverage?.complete===true&&Array.isArray(receipt.historyCoverage.noteIds)
      &&receipt.historyCoverage.noteIds.length>0&&receipt.historyCoverage.noteIds.every(nonempty)
      &&new Set(receipt.historyCoverage.noteIds).size===receipt.historyCoverage.noteIds.length&&receipt.sources.length>0;
  }
  return true;
}
function accountPreparation({receipts={},meetingContext}) {
  assert(nonempty(meetingContext)&&receipts&&typeof receipts==='object'&&!Array.isArray(receipts),'Preparation receipts and context required');
  const unexpectedBranches=Object.keys(receipts).filter(branch=>!branches.includes(branch));
  const coverage=branches.map(branch=>{
    const r=receipts[branch];
    if (!r) return {branch,state:'missing_response',accounted:false,complete:false};
    if (r.branch!==branch||!validatePreparationReceipt(r,meetingContext)) return {branch,state:'invalid_response',accounted:false,complete:false};
    return {branch,state:r.state,accounted:true,complete:['found','no_match'].includes(r.state)&&r.gaps.every(g=>g.resolvedBy),checkedAt:r.checkedAt};
  });
  return {coverage,unexpectedBranches,accounted:!unexpectedBranches.length&&coverage.every(c=>c.accounted),complete:!unexpectedBranches.length&&coverage.every(c=>c.complete)};
}
function mergePreparationEvidence({receipts={},contributions=[],meetingContext}) {
  const accounting=accountPreparation({receipts,meetingContext});
  list(contributions,'contributions');
  const retained=[],byId=new Map(),conflicts=[];
  for (const c of contributions) {
    assert(c&&[c.id,c.topic,c.observation].every(nonempty)&&branches.includes(c.originBranch)&&branches.includes(c.targetBranch)
      &&validateSource(c.source)&&date(c.checkedAt)&&Array.isArray(c.contradicts||[])&&(c.contradicts||[]).every(nonempty),'Invalid Prepare contribution');
    const variants=byId.get(c.id)||[];
    if (variants.some(prior=>equal(prior,c))) continue;
    variants.push(clone(c));byId.set(c.id,variants);retained.push(clone(c));
  }
  for (const [id,variants] of byId) if (variants.length>1) conflicts.push({kind:'contribution-id-conflict',id,records:clone(variants)});
  const pairs=new Set();
  for (const c of retained) for (const id of c.contradicts||[]) {
    const pair=[c.id,id].sort().join('\0');
    if (!pairs.has(pair)) {
      pairs.add(pair);conflicts.push({kind:'declared-evidence-conflict',ids:[c.id,id],records:[clone(c),...clone(byId.get(id)||[])],missingReference:!byId.has(id)});
    }
  }
  const unreadContributions=retained.filter(c=>{
    const receipt=receipts[c.targetBranch];
    return receipt?.topic!==c.topic||!(receipt.consumedContributionIds||[]).includes(c.id);
  }).map(c=>({id:c.id,topic:c.topic,targetBranch:c.targetBranch,reason:'unread-contribution'}));
  const coverage=accounting.coverage.map(row=>{
    const unread=unreadContributions.filter(c=>c.targetBranch===row.branch);
    return unread.length?{...row,complete:false,unreadContributions:unread}:row;
  });
  return {...accounting,coverage,complete:accounting.complete&&!conflicts.length&&!unreadContributions.length,
    unreadContributions,receipts:clone(receipts),contributions:retained,conflicts};
}

function planBriefUpdate({identity,currentContent,currentRevision,expectedRevision,updates=[]}) {
  const safeId=value=>nonempty(value)&&/^[a-zA-Z0-9_-]+$/.test(value);
  assert(safeId(identity)&&typeof currentContent==='string','Stable brief identity and recovered content required');
  const validRevision=value=>value===null||nonempty(value)||(typeof value==='number'&&Number.isFinite(value));
  assert(validRevision(currentRevision)&&validRevision(expectedRevision),'Known current and expected revisions required');
  assert(currentRevision===expectedRevision,'Revision conflict: reread and reconcile human edits');
  list(updates,'updates');
  const seen=new Map(),appliedIds=[],reusedIds=[],additions=[];
  for (const update of updates) {
    assert(update&&safeId(update.topicId)&&safeId(update.contributionId)&&nonempty(update.text)&&nonempty(update.sourceFingerprint)
      &&!update.text.includes('<!-- cadence-prepare:')&&(!update.topicTitle||(nonempty(update.topicTitle)&&!/[\r\n]/.test(update.topicTitle)
        &&!update.topicTitle.includes('<!-- cadence-prepare:'))),'Invalid attributed brief update');
    const key=update.topicId+':'+update.contributionId;
    const fingerprint=digest(canonical({text:update.text,sourceFingerprint:update.sourceFingerprint}));
    assert(!seen.has(key)||seen.get(key)===fingerprint,'Conflicting copies of brief contribution');
    if (seen.has(key)) continue;
    seen.set(key,fingerprint);
    const marker=`<!-- cadence-prepare:${identity}:${key}:${fingerprint} -->`;
    const prefix=`<!-- cadence-prepare:${identity}:${key}:`;
    // Compare only the latest attributed state for this contribution. An older
    // identical state cannot suppress a correction after A -> B -> A.
    const previous=currentContent.lastIndexOf(prefix);
    const latest=previous<0?null:currentContent.slice(previous,currentContent.indexOf(' -->',previous)+4);
    if (latest===marker) {reusedIds.push(key);continue;}
    const label=previous>=0?'Updated evidence':'Preparation';
    additions.push(`### ${label}: ${update.topicTitle||update.topicId}\n\n${update.text}\n\n${marker}`);appliedIds.push(key);
  }
  return {identity,content:additions.length?currentContent+(currentContent.endsWith('\n')?'\n':'\n\n')+additions.join('\n\n')+'\n':currentContent,
    changed:additions.length>0,appliedIds,reusedIds,expectedRevision};
}

module.exports={branches,selectAttentionWindow,selectEpicQuestionAgenda,planHistoryRead,collectOpenQuestions,validatePreparationReceipt,accountPreparation,mergePreparationEvidence,planBriefUpdate};
