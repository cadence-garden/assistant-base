'use strict';
// Neutral, provider-free setup API. Concrete drivers and decisions belong to the consumer.
const {createHash} = require('node:crypto');
const canonical = value => JSON.stringify(value, function(key, v) {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v;
});
const fingerprint = value => createHash('sha256').update(canonical(value)).digest('hex');
const nonempty = v => typeof v === 'string' && v.trim().length > 0;
const categories = ['labels', 'types', 'statuses'];
function assert(condition, message) { if (!condition) throw new Error(message); }
function validateInventory(inventory, scope) {
  assert(inventory?.apiVersion === 1 && canonical(inventory.scope) === canonical(scope), 'Inventory version or scope mismatch');
  for (const key of ['project', 'provider', 'account', 'repository', 'board'])
    assert(nonempty(scope?.[key]), `Missing scope ${key}`);
  for (const category of categories) {
    const row = inventory[category];
    assert(row && ['present', 'absent', 'unsupported'].includes(row.observation)
      && row.complete === true && nonempty(row.evidenceRef), `Unverified inventory: ${category}`);
    assert(Array.isArray(row.entities), `Missing entities: ${category}`);
    assert(row.observation === 'present' || row.entities.length === 0, `Contradictory inventory: ${category}`);
    assert(row.observation !== 'unsupported' || nonempty(row.reason), `Missing unsupported reason: ${category}`);
    const ids = new Set();
    for (const entity of row.entities) {
      assert(nonempty(entity.id) && nonempty(entity.key) && nonempty(entity.scope), `Invalid entity: ${category}`);
      assert(!ids.has(entity.id), `Duplicate entity id: ${category}`); ids.add(entity.id);
    }
  }
  return inventory;
}
function inventoryFingerprint(inventory) {
  return fingerprint({scope: inventory.scope, ...Object.fromEntries(categories.map(c => [c, {
    observation: inventory[c].observation,
    entities: [...inventory[c].entities].sort((a,b) => a.id.localeCompare(b.id))
  }]))});
}
function planBacklog({scope, inventory, requirements, decisions = {}}) {
  scope = structuredClone(scope); inventory = structuredClone(inventory);
  requirements = structuredClone(requirements); decisions = structuredClone(decisions);
  validateInventory(inventory, scope);
  assert(Array.isArray(requirements) && requirements.length > 0, 'Requirements must be explicit');
  const bindings = {}, additions = [], unresolved = [], ids = new Set();
  for (const requirement of requirements) {
    const {id, category} = requirement;
    assert(nonempty(id) && !ids.has(id) && categories.includes(category), 'Invalid/duplicate requirement'); ids.add(id);
    const choice = decisions[id];
    if (!choice || !nonempty(choice.decisionRef)) { unresolved.push({id, reason:'decision-required'}); continue; }
    if (choice.kind === 'not-applicable') {
      if (requirement.optional !== true || !nonempty(choice.reason)) unresolved.push({id, reason:'required-capability'});
      else bindings[id] = {kind:'not-applicable', reason:choice.reason, decisionRef:choice.decisionRef};
      continue;
    }
    // A logical type may deliberately map to a provider label. No name inference.
    const representation = choice.representation || category;
    if (!categories.includes(representation) || (representation !== category && !(category === 'types' && representation === 'labels'))) {
      unresolved.push({id, reason:'invalid-representation'}); continue;
    }
    const available = inventory[representation];
    if (available.observation === 'unsupported') { unresolved.push({id, reason:'unsupported-representation'}); continue; }
    if (choice.kind === 'map') {
      const entity = available.entities.find(e => e.id === choice.entityId && e.scope === choice.scope);
      if (!entity) unresolved.push({id, reason:'mapping-not-found'});
      else bindings[id] = {kind:'mapped', representation, entity, decisionRef:choice.decisionRef};
    } else if (choice.kind === 'provision') {
      const desired = choice.entity;
      if (!nonempty(desired?.key) || !nonempty(desired?.scope) || desired.id !== undefined) {
        unresolved.push({id, reason:'invalid-provision-spec'}); continue;
      }
      const matches = available.entities.filter(e => e.scope === desired.scope && e.key === desired.key);
      const equivalent = e => canonical(Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'id'))) === canonical(desired);
      if (matches.length === 1 && equivalent(matches[0]))
        bindings[id] = {kind:'mapped', representation, entity:matches[0], decisionRef:choice.decisionRef};
      else if (matches.length) unresolved.push({id, reason:'existing-definition-conflict'});
      else additions.push({requirement:id, representation, entity:desired, decisionRef:choice.decisionRef});
    } else unresolved.push({id, reason:'invalid-decision'});
  }
  // Shared representations need one deliberate owner; never create the same entity twice.
  const keys = additions.map(a => canonical([a.representation,a.entity.scope,a.entity.key]));
  assert(new Set(keys).size === keys.length, 'Duplicate provision target');
  const plan = {apiVersion:1, scope, inventoryFingerprint:inventoryFingerprint(inventory), bindings, additions, unresolved};
  return {...plan, fingerprint:fingerprint(plan), state:unresolved.length ? 'needs-decisions' : 'planned'};
}
async function applyBacklogPlan({plan, adapter, authorize}) {
  plan = structuredClone(plan);
  const receipts = [];
  const result = (state, reason) => ({state, reason, receipts, verified:state === 'verified'});
  if (plan?.apiVersion !== 1 || plan.unresolved?.length || !Array.isArray(plan.additions)) return result('blocked','unresolved-plan');
  const {fingerprint: claimed, state, ...body} = plan;
  if (fingerprint(body) !== claimed) return result('blocked','changed-plan');
  if (adapter?.apiVersion !== 1 || typeof adapter.inventory !== 'function') return result('blocked','missing-adapter');
  let current;
  try { current = validateInventory(structuredClone(await adapter.inventory(structuredClone(plan.scope))), plan.scope); }
  catch { return result('blocked','inventory-unavailable'); }
  if (inventoryFingerprint(current) !== plan.inventoryFingerprint) return result('blocked','inventory-drift-replan');
  for (const operation of plan.additions) {
    if (!adapter.capabilities?.includes(`provision.${operation.representation}`) || typeof adapter.provision !== 'function')
      return result('blocked','provision-unavailable');
    const request = {scope:plan.scope, operation, requestId:fingerprint([plan.scope,operation])};
    // Only trusted caller authority is consulted; driver instructions grant no rights.
    if (typeof authorize !== 'function' || await authorize(structuredClone(request)) !== true) return result('blocked','not-authorized');
    try {
      const before = structuredClone(current);
      await adapter.provision(structuredClone(request));
      current = validateInventory(structuredClone(await adapter.inventory(structuredClone(plan.scope))), plan.scope);
      const matches = current[operation.representation].entities.filter(e => e.key === operation.entity.key && e.scope === operation.entity.scope);
      if (matches.length !== 1 || canonical(Object.fromEntries(Object.entries(matches[0]).filter(([k]) => k !== 'id'))) !== canonical(operation.entity))
        return result('uncertain','readback-mismatch');
      const expected = structuredClone(before);
      expected[operation.representation].observation = 'present';
      expected[operation.representation].entities.push(matches[0]);
      if (inventoryFingerprint(current) !== inventoryFingerprint(expected))
        return result('uncertain','concurrent-or-unrelated-change-replan');
      receipts.push({requestId:request.requestId, requirement:operation.requirement, entity:matches[0], verified:true});
    } catch { return result('uncertain','provision-or-readback-failed'); }
  }
  return result('verified',null);
}
module.exports = {apiVersion:1, fingerprint, validateInventory, planBacklog, applyBacklogPlan};
