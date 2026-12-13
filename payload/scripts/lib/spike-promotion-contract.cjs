'use strict';
// Offline decisions and bounded callbacks; real source/authority/provider checks
// remain caller-owned. No tracker adapter or source-completion side effect.
const { digest: planDigest } = require('./spike-investigation-contract.cjs');
const { validateSource } = require('./meeting-research-contract.cjs');
const text = x => typeof x === 'string' && x.trim().length > 0;
const refs = x => Array.isArray(x) && x.length > 0 && x.every(validateSource);
const { deliveryGraphError } = require('./delivery-dependency-contract.cjs');
const kinds = new Set(['create','update','link','status','summary','skip','defer']);
function planError(plan) {
  if (!plan || !text(plan.spikeId) || !text(plan.researchRevision) || !validateSource(plan.source)
      || !['delivery','no-delivery','negative','defer'].includes(plan.resolution) || typeof plan.closeSource !== 'boolean'
      || !Array.isArray(plan.actions) || !plan.actions.length) return 'invalid-plan';
  if (plan.closeSource && (!text(plan.sourceCompletion?.status) || !text(plan.sourceCompletion?.preconditionDigest))) return 'missing-source-completion';
  const ids = new Set(), targetKeys = new Set();
  for (const a of plan.actions) {
    if (!a || typeof a !== 'object' || !text(a.id) || ids.has(a.id) || !kinds.has(a.kind) || !text(a.preconditionDigest)
        || !a.expected || typeof a.expected !== 'object' || !Object.keys(a.expected).length || !a.payload || typeof a.payload !== 'object'
        || !refs(a.sourceRefs) || !Array.isArray(a.dependencies)) return 'invalid-action';
    if (a.kind === 'create' && (!text(a.payload.type) || !text(a.payload.title) || !text(a.payload.body) || !text(a.payload.targetKey))) return 'incomplete-create';
    if (a.kind === 'create') {
      if (targetKeys.has(a.payload.targetKey) || a.payload.targetKey === plan.spikeId) return 'ambiguous-create-target';
      targetKeys.add(a.payload.targetKey);
    }
    if (['update','status','summary'].includes(a.kind) && !text(a.payload.target)) return 'missing-target';
    if (['update','status'].includes(a.kind) && a.payload.target === plan.spikeId) return 'source-mutation-reserved';
    if (a.kind === 'status' && !text(a.payload.status)) return 'missing-status';
    if (a.kind === 'link' && !['from','to','relation'].every(k => text(a.payload[k]))) return 'incomplete-link';
    if (['skip','defer'].includes(a.kind) && !text(a.payload.reason)) return 'missing-disposition-reason';
    ids.add(a.id);
  }
  if (plan.actions.filter(a => a.kind === 'summary' && a.payload.target === plan.spikeId && text(a.payload.body)).length !== 1) return 'missing-source-summary';
  const pending = new Set(ids), done = new Set();
  while (pending.size) {
    const next = plan.actions.filter(a => pending.has(a.id) && a.dependencies.every(d => done.has(d)));
    if (!next.length) return 'missing-or-cyclic-dependency';
    next.forEach(a => { pending.delete(a.id); done.add(a.id); });
  }
  return deliveryGraphError(plan);
}
function promotionGate({ plan, approval, researchReviewed = false, currentResearchRevision, criticalGaps = [], attention = false }) {
  const error = planError(plan);
  if (error) return { action: 'blocked', reason: error };
  if (attention && !validateSource(plan.overrideAttentionSource)) return { action: 'skip', reason: 'needs-attention' };
  if (!researchReviewed || currentResearchRevision !== plan.researchRevision || criticalGaps.length) return { action: 'blocked', reason: 'research-gap-or-revision' };
  const digest = planDigest(plan);
  if (approval?.human !== true || !validateSource(approval.source) || approval.spikeId !== plan.spikeId || approval.digest !== digest) return { action: 'await-approval', digest };
  return { action: 'apply', digest };
}
function resolveTarget(target, plan, receipts) {
  const create = plan.actions.find(a => a.kind === 'create' && a.payload.targetKey === target);
  if (!create) return target;
  const r = receipts.find(r => r.id === create.id);
  return r?.status === 'verified' && r.actionDigest === planDigest(create) && r.planDigest === planDigest(plan)
    && r.targetKey === target && refs(r.evidence) && text(r.targetId) ? r.targetId : null;
}
function matchesIdentity(record, plan, a, receipts) {
  if (a.kind === 'create') return record.targetKey === a.payload.targetKey && text(record.targetId);
  if (a.kind === 'link') return text(record.targetId) && ['from','to'].every(k => {
    const expected = resolveTarget(a.payload[k], plan, receipts);
    return expected && record.relationship?.[k] === expected;
  }) && record.relationship?.relation === a.payload.relation;
  const expected = resolveTarget(a.payload.target, plan, receipts);
  return text(expected) && record.targetId === expected;
}
function validObservation(o, plan, a, receipts) {
  return o?.complete === true && o.actionId === a.id && o.actionDigest === planDigest(a)
    && o.planDigest === planDigest(plan) && o.researchRevision === plan.researchRevision
    && refs(o.evidence) && typeof o.matchesExpected === 'boolean'
    && (!o.matchesExpected || matchesIdentity(o, plan, a, receipts));
}
function reconcileAction({ plan, approval, currentResearchRevision, actionId, receipt, observation, receipts = [] }) {
  const gate = promotionGate({ plan, approval, researchReviewed: true, currentResearchRevision });
  if (gate.action !== 'apply') return gate;
  const a = plan.actions.find(a => a.id === actionId);
  if (!a) return { action: 'blocked', reason: 'unknown-action' };
  if (['skip','defer'].includes(a.kind)) return { action: a.kind };
  if (!validObservation(observation, plan, a, receipts)) return { action: 'reconcile', reason: 'incomplete-or-mismatched-readback' };
  if (observation.preExistingAttention && !validateSource(a.overrideAttentionSource)) return { action: 'blocked', reason: 'needs-attention' };
  if (observation.changedByHuman) return { action: 'replan', reason: 'human-change' };
  const targets = a.kind === 'link' ? [a.payload.from, a.payload.to] : a.kind === 'create' ? [] : [a.payload.target];
  if (targets.some(target => !resolveTarget(target, plan, receipts))) return { action: 'blocked', reason: 'unverified-created-target' };
  if (observation.matchesExpected) return text(observation.targetId) ? { action: 'reuse' } : { action: 'reconcile', reason: 'missing-actual-target' };
  if (observation.preconditionDigest !== a.preconditionDigest) return { action: 'replan', reason: 'precondition-changed' };
  const attempts = receipt?.actionDigest === planDigest(a) ? receipt.attempts : 0;
  if (!Number.isInteger(attempts) || attempts < 0 || attempts >= 2) return { action: 'blocked', reason: 'retry-limit' };
  return { action: 'execute' };
}
function validReceipt(r, plan, a, receipts = []) {
  const status = a.kind === 'skip' ? 'skipped' : a.kind === 'defer' ? 'deferred' : 'verified';
  return r?.id === a.id && r.actionDigest === planDigest(a) && r.planDigest === planDigest(plan)
    && r.status === status && refs(r.evidence) && (status !== 'verified' || matchesIdentity(r, plan, a, receipts));
}
function closureGate({ plan, approval, currentResearchRevision, investigationComplete = false, humanKeepOpen = false, receipts = [] }) {
  if (promotionGate({ plan, approval, researchReviewed: true, currentResearchRevision }).action !== 'apply') return { close: false, reason: 'approval-or-current-research' };
  if (!investigationComplete || humanKeepOpen || !plan.closeSource) return { close: false, reason: 'research-or-human-direction' };
  if (!Array.isArray(receipts) || new Set(receipts.map(r => r.id)).size !== receipts.length) return { close: false, reason: 'ambiguous-receipts' };
  for (const a of plan.actions) {
    const r = receipts.find(r => r.id === a.id);
    if (!validReceipt(r, plan, a, receipts)) return { close: false, reason: 'pending-action', id: a.id };
    for (const d of a.dependencies) {
      const dep = plan.actions.find(x => x.id === d), dr = receipts.find(x => x.id === d);
      if (!validReceipt(dr, plan, dep, receipts) || dr.status !== 'verified') return { close: false, reason: 'unverified-dependency', id: d };
    }
  }
  return { close: true, reason: 'research-and-approved-handoff-complete' };
}
async function bounded(fn, input, timeoutMs, signal) {
  if (signal?.aborted) throw new Error('cancelled');
  const controller = new AbortController(); let timer, cancel;
  try {
    return await Promise.race([Promise.resolve().then(() => fn({ ...input, signal: controller.signal })), new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, timeoutMs);
      cancel = () => { controller.abort(); reject(new Error('cancelled')); }; signal?.addEventListener('abort', cancel, { once: true });
    })]);
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}
async function runPromotion({ plan, approval, researchReviewed, currentResearchRevision, criticalGaps = [], attention = false,
  receipts = [], observe, execute, checkpoint, timeoutMs = 30000, signal, investigationComplete = false, humanKeepOpen = false }) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('Invalid timeout');
  const gate = promotionGate({ plan, approval, researchReviewed, currentResearchRevision, criticalGaps, attention });
  const state = { gate, receipts: receipts.map(r => ({ ...r })), events: [], unfinished: [] };
  if (gate.action !== 'apply') return { ...state, closure: { close: false, reason: gate.reason || gate.action } };
  if (new Set(state.receipts.map(r => r.id)).size !== state.receipts.length) return { ...state, closure: { close: false, reason: 'ambiguous-receipts' } };
  const remaining = new Set(plan.actions.map(a => a.id)), processed = new Set();
  while (remaining.size) {
    const a = plan.actions.find(a => remaining.has(a.id) && a.dependencies.every(d => processed.has(d)));
    if (!a) break; // planError already rejects missing/cyclic dependencies.
    remaining.delete(a.id); processed.add(a.id);
    if (signal?.aborted) { state.unfinished.push({ id: a.id, reason: 'cancelled' }); break; }
    if (a.dependencies.some(d => {
      const dep = plan.actions.find(x => x.id === d), receipt = state.receipts.find(x => x.id === d);
      return !validReceipt(receipt, plan, dep, state.receipts) || receipt.status !== 'verified';
    })) { state.unfinished.push({ id: a.id, reason: 'unverified-dependency' }); continue; }
    let receipt = state.receipts.find(r => r.id === a.id);
    const save = r => { receipt = r; state.receipts = [...state.receipts.filter(x => x.id !== a.id), r]; };
    if (['skip','defer'].includes(a.kind)) {
      save({ id: a.id, actionDigest: planDigest(a), planDigest: gate.digest, status: a.kind === 'skip' ? 'skipped' : 'deferred', attempts: 0, evidence: a.sourceRefs, reason: a.payload.reason });
    } else {
      for (;;) {
        let observation;
        try {
          if (typeof observe !== 'function') throw new Error('unbound-readback');
          observation = await bounded(observe, { plan, action: a, receipts: state.receipts }, timeoutMs, signal);
        } catch (e) { state.unfinished.push({ id: a.id, reason: 'readback-unavailable', detail: e.message }); break; }
        const decision = reconcileAction({ plan, approval, currentResearchRevision, actionId: a.id, receipt, observation, receipts: state.receipts });
        state.events.push({ id: a.id, action: decision.action });
        if (decision.action === 'reuse') {
          save({ id: a.id, actionDigest: planDigest(a), planDigest: gate.digest, status: 'verified', targetId: observation.targetId,
            targetKey: observation.targetKey, relationship: observation.relationship, attempts: receipt?.attempts || 0, evidence: observation.evidence }); break;
        }
        if (decision.action !== 'execute') { state.unfinished.push({ id: a.id, reason: decision.reason || decision.action }); break; }
        if (typeof execute !== 'function') { state.unfinished.push({ id: a.id, reason: 'unbound-execution' }); break; }
        if (typeof checkpoint !== 'function') { state.unfinished.push({ id: a.id, reason: 'unbound-checkpoint' }); break; }
        const attempts = (receipt?.actionDigest === planDigest(a) ? receipt.attempts : 0) + 1;
        save({ id: a.id, actionDigest: planDigest(a), planDigest: gate.digest, status: 'uncertain', attempts, evidence: observation.evidence });
        if (checkpoint) {
          try {
            const saved = await bounded(checkpoint, { state: structuredClone(state) }, timeoutMs, signal);
            if (saved?.stateDigest !== planDigest(state) || !refs(saved.evidence)) throw new Error('checkpoint-readback-mismatch');
          }
          catch (e) { state.unfinished.push({ id: a.id, reason: 'checkpoint-uncertain', detail: e.message }); break; }
        }
        try { await bounded(execute, { plan, action: a, receipts: state.receipts, preconditionDigest: observation.preconditionDigest }, timeoutMs, signal); }
        catch (e) { receipt.detail = e.message; }
        // Success/lost response both require complete actual readback before reuse/retry.
      }
    }
    // A failed durable reservation ends this invocation; a later save cannot
    // establish whether that earlier reservation was actually persisted.
    if (state.unfinished.some(x => x.reason === 'checkpoint-uncertain')) break;
    if (checkpoint) {
      try {
        const saved = await bounded(checkpoint, { state: structuredClone(state) }, timeoutMs, signal);
        if (saved?.stateDigest !== planDigest(state) || !refs(saved.evidence)) throw new Error('checkpoint-readback-mismatch');
      }
      catch (e) { state.unfinished.push({ id: a.id, reason: 'checkpoint-uncertain', detail: e.message }); break; }
    }
  }
  const closure = closureGate({ plan, approval, currentResearchRevision, investigationComplete, humanKeepOpen, receipts: state.receipts });
  if (state.unfinished.length || signal?.aborted) return { ...state, closure: { close: false, reason: 'unfinished-or-cancelled' } };
  return { ...state, closure };
}
module.exports = { planDigest, planError, promotionGate, reconcileAction, closureGate, runPromotion };
if (require.main === module) {
  try {
    const request = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
    const checks = { planDigest, promotionGate, reconcileAction, closureGate };
    if (!Object.hasOwn(checks, request.check)) throw new Error('Unknown check');
    process.stdout.write(JSON.stringify(checks[request.check](request.input)) + '\n');
  } catch (e) { process.stderr.write(e.message + '\n'); process.exitCode = 1; }
}
