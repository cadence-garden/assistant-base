'use strict';
// Portable decisions and bounded orchestration over caller-resolved callbacks.
// No provider/model adapter, authentication, semantic truth check or activation.
const { createHash } = require('node:crypto');
const { validateSource, validateResult } = require('./meeting-research-contract.cjs');
const text = x => typeof x === 'string' && x.trim().length > 0;
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const digest = v => createHash('sha256').update(JSON.stringify(canonical(v))).digest('hex');
function roleOrder({ context, functionalUI, designRelevant }) {
  if (!['functional', 'infrastructure'].includes(context) || typeof designRelevant !== 'boolean'
      || typeof functionalUI !== 'boolean' || (context === 'infrastructure' && functionalUI)) throw new Error('Invalid research context');
  const design = functionalUI || designRelevant;
  return [...(design ? ['designer'] : []), ...(context === 'functional' ? ['qa', 'dev'] : ['dev', 'qa'])];
}
function validateContribution(r, a, role, predecessors = []) {
  if (!r || r.role !== role || r.spikeId !== a.spikeId || r.runId !== a.runId || r.inputRevision !== a.inputRevision
      || !text(r.id) || !text(r.checkedScope) || !text(r.checkedAt) || Number.isNaN(Date.parse(r.checkedAt))
      || !Array.isArray(r.evidence) || !r.evidence.length || !r.evidence.every(validateSource)
      || !Array.isArray(r.blockingGaps) || !Array.isArray(r.consumedContributionIds)
      || !predecessors.every(p => p.id !== r.id && r.consumedContributionIds.includes(p.id)
        && r.predecessorDigests?.[p.id] === digest(p))) return false;
  if (r.status === 'included') return text(r.findings);
  if (r.status === 'unavailable') return text(r.reason) && r.blockingGaps.length > 0;
  return ['not-applicable', 'no-match'].includes(r.status) && text(r.reason);
}
function researchRoute({ assignment, contributions = {} }) {
  const order = roleOrder(assignment), predecessors = [], gaps = [];
  for (const role of order) {
    const r = contributions[role];
    if (!validateContribution(r, assignment, role, predecessors)) gaps.push({ role, reason: r?.status || 'no-response' });
    else if (r.blockingGaps.length) gaps.push({ role, reason: r.status === 'unavailable' ? 'unavailable' : 'material-source-gap', gaps: r.blockingGaps });
    if (r) predecessors.push(r);
  }
  return { order: [...order, 'po'], gaps, readyForHumanDecision: gaps.length === 0 };
}
function validateSpikeResearchReceipt(result, assignment) {
  return validateResult(result) && result.spikeId === assignment.spikeId
    && result.runId === assignment.runId && result.inputRevision === assignment.inputRevision
    && result.branch === assignment.branch && ['backlog','documentation','history','communications'].includes(result.branch);
}
function researchRecord({ spikeId, existing, choice = 'spike-comments', taskAuthority = false, taskBindings = false }) {
  const allowed = ['document', 'spike-comments', 'task-comments'];
  if (!text(spikeId)) return { action: 'blocked', reason: 'missing-spike' };
  if (existing) {
    if (!allowed.includes(existing.kind) || existing.spikeId !== spikeId || !text(existing.ref) || !text(existing.revision)
        || existing.readComplete !== true || !validateSource(existing.evidence)
        || (existing.kind === 'task-comments' && (existing.parentId !== spikeId || existing.logicalType !== 'Task')))
      return { action: 'blocked', reason: 'unverified-existing-record' };
    return { action: 'reuse', record: existing };
  }
  if (!allowed.includes(choice)) throw new Error('Unknown research record');
  if (choice === 'task-comments' && !(taskAuthority && taskBindings)) return { action: 'blocked', reason: 'task-authority-or-bindings' };
  return { action: choice === 'task-comments' ? 'create-task' : 'use-record', kind: choice };
}
function pocGate({ spikeId, inputRevision, decision, experiment, result, capabilitiesReady = false }) {
  if (!text(spikeId) || !text(inputRevision) || decision?.human !== true || !validateSource(decision.source)
      || decision.spikeId !== spikeId || decision.inputRevision !== inputRevision) return { action: 'await-human' };
  if (decision.kind === 'not-required') return { action: 'omit', basis: decision.source };
  if (['defer', 'stop', 'clarify'].includes(decision.kind)) return { action: decision.kind };
  if (decision.kind !== 'test' || !experiment || !text(experiment.approach) || !text(experiment.scope)
      || !text(experiment.environment) || !Array.isArray(experiment.actions) || !experiment.actions.length
      || !experiment.actions.every(text) || !Array.isArray(experiment.observations) || !experiment.observations.length
      || !experiment.observations.every(text) || !Number.isFinite(experiment.budgetMs) || experiment.budgetMs <= 0
      || decision.experimentDigest !== digest(experiment)) return { action: 'await-human', reason: 'experiment-mismatch' };
  if (!result) return capabilitiesReady ? { action: 'experiment', experimentDigest: digest(experiment) }
    : { action: 'blocked', reason: 'experiment-capability' };
  if (result.spikeId !== spikeId || result.inputRevision !== inputRevision || result.experimentDigest !== digest(experiment)
      || !['success', 'failure', 'inconclusive'].includes(result.outcome) || !result.evidence?.length
      || !result.evidence.every(validateSource) || !text(result.conditions) || !text(result.limitations))
    return { action: 'record-gap', reason: 'incomplete-or-mismatched-result' };
  return { action: 'human-review', outcome: result.outcome, fallbackProven: false };
}
async function bounded(callback, packet, timeoutMs, signal) {
  if (signal?.aborted) throw new Error('cancelled');
  const controller = new AbortController();
  let timer, cancel;
  try {
    return await Promise.race([Promise.resolve().then(() => callback({ ...packet, signal: controller.signal })),
      new Promise((_, reject) => {
        timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs);
        cancel = () => { controller.abort(); reject(new Error('cancelled')); };
        signal?.addEventListener('abort', cancel, { once: true });
      })]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
async function runInvestigation({ assignment, records = {}, dispatch, checkpoint, maxAttempts = 2, timeoutMs = 30000, signal }) {
  const order = roleOrder(assignment);
  if (!['spikeId','runId','inputRevision'].every(k => text(assignment[k])) || !Number.isInteger(maxAttempts)
      || maxAttempts < 1 || maxAttempts > 2 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid assignment or limits');
  const state = { records: { ...records }, events: [], unfinished: [], rejectedReceipts: [] }, predecessors = [];
  for (const role of order) {
    if (signal?.aborted) { state.unfinished.push({ role, reason: 'cancelled' }); break; }
    let r = state.records[role];
    if (validateContribution(r, assignment, role, predecessors) && !r.blockingGaps.length) state.events.push({ role, outcome: 'reused' });
    else {
      let accepted = false;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          if (typeof dispatch !== 'function') throw new Error('unbound-dispatch');
          const result = await bounded(dispatch, { assignment, role, predecessors: [...predecessors], previous: r, attempt }, timeoutMs, signal);
          if (!validateContribution(result, assignment, role, predecessors)) {
            state.rejectedReceipts.push({ role, attempt, result });
            throw new Error('invalid-receipt');
          }
          r = result; state.records[role] = r;
          state.events.push({ role, attempt, outcome: r.blockingGaps.length ? 'source-gap' : 'accepted' });
          accepted = !r.blockingGaps.length;
          // A sourced access/coverage gap needs changed input, not immediate redispatch.
          break;
        } catch (e) { state.events.push({ role, attempt, outcome: e.message }); if (signal?.aborted) break; }
      }
      if (checkpoint) {
        try { await bounded(checkpoint, { state: structuredClone(state) }, timeoutMs, signal); }
        catch (e) { state.unfinished.push({ role, reason: 'checkpoint-uncertain', detail: e.message }); break; }
      }
      if (!accepted) { state.unfinished.push({ role, reason: r?.blockingGaps?.length ? 'material-source-gap' : 'no-valid-receipt' }); break; }
    }
    predecessors.push(r);
  }
  const route = researchRoute({ assignment, contributions: state.records });
  return { ...state, ...route, readyForHumanDecision: route.readyForHumanDecision && !state.unfinished.length };
}
module.exports = { digest, roleOrder, validateContribution, validateSpikeResearchReceipt, researchRoute, researchRecord, pocGate, runInvestigation };
if (require.main === module) {
  (async () => {
    try {
      const request = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
      const checks = { researchRoute, researchRecord, pocGate };
      if (!Object.hasOwn(checks, request.check)) throw new Error('Unknown check');
      process.stdout.write(JSON.stringify(checks[request.check](request.input)) + '\n');
    } catch (e) { process.stderr.write(e.message + '\n'); process.exitCode = 1; }
  })();
}
