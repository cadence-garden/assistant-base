'use strict';
// Shared portable source/receipt and selective refresh decisions. No flow admission,
// transcript requirement, provider, model or persistent writes.
const branches = Object.freeze(['backlog', 'documentation', 'history', 'communications']);
const success = new Set(['found', 'no_match']);
const states = new Set([...success, 'unavailable', 'blocked']);
const nonempty = x => typeof x === 'string' && x.trim().length > 0;
function validateSource(source) {
  return Boolean(source && ['reference','verifiedTarget','kind','checkedAt','uncertainty'].every(k=>nonempty(source[k]))
    && !Number.isNaN(Date.parse(source.checkedAt)));
}
function validateResult(result) {
  if (!result || !states.has(result.state)) return false;
  if (!nonempty(result.topic) || !nonempty(result.searchedScope) || !nonempty(result.scopeFingerprint)
      || !nonempty(result.checkedAt) || Number.isNaN(Date.parse(result.checkedAt))) return false;
  for (const key of ['sources','findings','priorityEvidence','gaps','consumedContributionIds']) if (!Array.isArray(result[key])) return false;
  if (!result.sources.every(validateSource) || !result.findings.every(nonempty) || !result.consumedContributionIds.every(nonempty)) return false;
  if (result.state === 'found' && (!result.sources.length || !result.findings.length)) return false;
  if (result.state === 'no_match' && result.findings.length) return false;
  if (!success.has(result.state) && !result.gaps.length) return false;
  const fields = ['topicOrItem','expectedMaterial','checkedScope','observation','uncertainty','suggestedFollowUp'];
  if (!result.gaps.every(g => g && fields.every(k => nonempty(g[k])) && Array.isArray(g.sourceReferences) && g.sourceReferences.every(ref=>nonempty(ref)||validateSource(ref)))) return false;
  return true;
}
function selectResearch({assignments, records={}, contributions=[], requests=[], handledRequests=[]}) {
  return assignments.map(a => {
    if (!branches.includes(a.branch) || !nonempty(a.topic) || !nonempty(a.scopeFingerprint)) throw new Error('Invalid assignment scope');
    const key = `${a.branch}:${a.topic}${a.source?':'+a.source:''}`;
    const r = records[key];
    const combined = a.branch === 'communications' && !a.source;
    const sourceMatches = source => !source || source === a.source || (combined && ['chat','email'].includes(source));
    const refresh = requests.filter(q => q.origin === 'reviewer' && q.inScope === true && q.branch === a.branch
      && q.topic === a.topic && sourceMatches(q.source) && nonempty(q.fingerprint) && !handledRequests.includes(q.fingerprint));
    const unread = contributions.filter(c => c.topic === a.topic && c.targetBranch === a.branch
      && sourceMatches(c.targetSource) && !(r?.consumedContributionIds || []).includes(c.id));
    const reasons = [];
    if (!validateResult(r) || r.topic !== a.topic) reasons.push('missing-or-invalid-result');
    else {
      if (!success.has(r.state)) reasons.push(r.state);
      if (r.scopeFingerprint !== a.scopeFingerprint) reasons.push('changed-input');
      if (r.gaps.some(g => !g.resolvedBy)) reasons.push('unresolved-gap');
      if(a.branch==='communications'&&!a.source&&['chat','email'].some(k=>!validateResult(r.channels?.[k])||r.channels[k].topic!==a.topic||r.channels[k].scopeFingerprint!==a.scopeFingerprint||!success.has(r.channels[k].state)||r.channels[k].gaps.some(g=>!g.resolvedBy))) reasons.push('incomplete-channel-coverage');
    }
    if (refresh.length) reasons.push('reviewer-refresh');
    if (unread.length) reasons.push('unread-contribution');
    let sources;
    if (combined) {
      const channels = ['chat','email'];
      const failed = channels.filter(k=>!validateResult(r?.channels?.[k]) || r.channels[k].topic!==a.topic
        || r.channels[k].scopeFingerprint!==a.scopeFingerprint || !success.has(r.channels[k].state) || r.channels[k].gaps.some(g=>!g.resolvedBy));
      const full = !validateResult(r) || r.topic!==a.topic || r.scopeFingerprint!==a.scopeFingerprint
        || ((!success.has(r.state)||r.gaps.some(g=>!g.resolvedBy)) && !failed.length);
      const requested = [...refresh.map(q=>q.source), ...unread.map(c=>c.targetSource)];
      sources = full || requested.some(s=>!s) ? channels : channels.filter(k=>failed.includes(k)||requested.includes(k));
    }
    return {key,sources,action:reasons.length?'research':'reuse',reasons,checkedAt:r?.checkedAt,
      requests:refresh.map(q=>q.fingerprint),contributions:unread.map(c=>c.id)};
  });
}
module.exports={branches,validateSource,validateResult,selectResearch};
