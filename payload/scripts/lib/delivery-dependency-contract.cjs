'use strict';
// Neutral decisions only. Callers own live reads, approval and provider bindings.
const { validateSource } = require('./meeting-research-contract.cjs');
const text = x => typeof x === 'string' && x.trim().length > 0;
const refs = x => Array.isArray(x) && x.length > 0 && x.every(validateSource);
function deliveryGraphError(plan) {
  if (!plan || typeof plan !== 'object') return 'invalid-plan';
  if (plan.resolution !== 'delivery') return null;
  if (!Array.isArray(plan.actions) || plan.actions.some(a => !a || !a.payload || !Array.isArray(a.dependencies))) return 'invalid-action';
  const graph = plan.deliveryGraph;
  if (!text(graph?.assessment?.conclusion) || !refs(graph?.assessment?.sourceRefs) || !Array.isArray(graph.edges)) return 'missing-foundation-assessment';
  const seen = new Set(), incoming = new Map();
  for (const edge of graph.edges) {
    if (!edge || typeof edge !== 'object') return 'invalid-delivery-dependency';
    const { prerequisite, dependent } = edge;
    if (!text(prerequisite) || !text(dependent) || prerequisite === dependent || !refs(edge.sourceRefs)) return 'invalid-delivery-dependency';
    const key = JSON.stringify([prerequisite, dependent]);
    if (seen.has(key)) return 'duplicate-delivery-dependency';
    seen.add(key);
    incoming.set(dependent, [...(incoming.get(dependent) || []), prerequisite]);
    const links = plan.actions.filter(a => a.kind === 'link' && a.payload.relation === 'blocks' && a.payload.from === prerequisite && a.payload.to === dependent);
    if (links.length !== 1) return 'missing-or-ambiguous-blocking-link';
    for (const endpoint of [prerequisite, dependent]) {
      const creator = plan.actions.find(a => a.kind === 'create' && a.payload.targetKey === endpoint);
      if (creator && !links[0].dependencies.includes(creator.id)) return 'missing-dependency-create-join';
    }
  }
  // Every persisted blocks action belongs to the approved semantic graph.
  if (plan.actions.some(a => a.kind === 'link' && a.payload.relation === 'blocks' && !seen.has(JSON.stringify([a.payload.from, a.payload.to])))) return 'unplanned-blocking-link';
  const visiting = new Set(), done = new Set();
  function visit(id) {
    if (visiting.has(id)) return false;
    if (done.has(id)) return true;
    visiting.add(id);
    for (const dep of incoming.get(id) || []) if (!visit(dep)) return false;
    visiting.delete(id); done.add(id); return true;
  }
  return [...incoming.keys()].every(visit) ? null : 'cyclic-delivery-dependency';
}
function dependencyReadiness({ targetId, observation, phase }) {
  if (!['refinement','implementation'].includes(phase)) throw new Error('Unknown dependency phase');
  const gaps = [];
  if (!text(targetId) || observation?.targetId !== targetId || observation?.complete !== true || !refs(observation.evidence) || !Array.isArray(observation.blockers)) gaps.push('dependency-read-unavailable');
  else {
    const seen = new Set();
    for (const blocker of observation.blockers) {
      if (!blocker || typeof blocker !== 'object') { gaps.push('invalid-blocker-readback'); continue; }
      if (!text(blocker.id) || blocker.id === targetId || seen.has(blocker.id) || !refs(blocker.evidence)) gaps.push('invalid-blocker-readback');
      seen.add(blocker.id);
      // Closed, PR-open or a parent association alone cannot establish integration.
      const fulfilled = blocker.kind === 'code'
        ? blocker.implemented === true && blocker.integration?.merged === true && text(blocker.requiredBase) && blocker.integration.base === blocker.requiredBase && refs(blocker.integration.evidence)
        : ['research','design','configuration','decision'].includes(blocker.kind) && blocker.completion?.accepted === true && refs(blocker.completion.evidence);
      if (!fulfilled) gaps.push(`prerequisite-unfulfilled:${blocker.id}`);
    }
  }
  return { action: phase === 'refinement' ? 'refine' : gaps.length ? 'blocked' : 'implement', ready: gaps.length === 0, gaps };
}
module.exports = { deliveryGraphError, dependencyReadiness };
