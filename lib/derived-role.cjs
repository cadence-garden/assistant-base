'use strict';
// Derived-role route (Base Assistant). A role or capability that declares
// `extends: {id, revision}` resolves its parent chain (root first) from the
// installed composition instead of copying the parent's rules. Each parent layer
// contributes its core, its context map and the modules the operation selects.
const fs = require('node:fs');
const {validateProfile, profileResourceSize, mapProfile} = require('./context-profile.cjs');
const REVISION = /^sha256:[0-9a-f]{64}$/;
const OPERATION = /^[a-z][a-z0-9.-]*$/;
const PATTERN_MODES = ['installed'];

function gap(message, detail) {
  const error = Error('Base Assistant gap: ' + message);
  error.gap = detail;
  return error;
}

function validateExtends(value, from) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !['id', 'revision', 'patterns'].includes(k)) || typeof value.id !== 'string' || !/^[a-z0-9-]+$/.test(value.id) || typeof value.revision !== 'string' || !REVISION.test(value.revision) || (value.patterns !== undefined && !PATTERN_MODES.includes(value.patterns))) throw Error('Invalid extends declaration: ' + from);
  return value;
}

function validateLayer(layer, file) {
  const strings = v => Array.isArray(v) && v.every(x => typeof x === 'string' && OPERATION.test(x));
  if (!layer || typeof layer !== 'object' || typeof layer.id !== 'string' || !layer.definition || typeof layer.definition.source !== 'string' || !REVISION.test(layer.definition.revision || '')) throw Error('Invalid inheritable layer declaration: ' + file);
  if (layer.invocation !== undefined && (Object.keys(layer.invocation).some(k => !['always', 'capability'].includes(k)) || !strings(layer.invocation.always || []) || !strings(layer.invocation.capability || []))) throw Error('Invalid layer invocation triggers: ' + file);
  if (layer.priorRevisions !== undefined && (!Array.isArray(layer.priorRevisions) || layer.priorRevisions.some(p => !p || !REVISION.test(p.revision || '')))) throw Error('Invalid prior layer revisions: ' + file);
  if (layer.patterns !== undefined && (!Array.isArray(layer.patterns) || layer.patterns.some(p => !p || !['public', 'internal'].includes(p.layer) || typeof p.owner !== 'string' || typeof p.version !== 'string' || !Array.isArray(p.resources)))) throw Error('Invalid layer patterns pin: ' + file);
  return layer;
}

// Reads and validates one parent's context map. The v1 conduct schema is checked
// unchanged; the inheritable `layer` block carries definition and source pins.
function readMap(plant, role, descriptor) {
  if (typeof role.contextMap !== 'string') throw gap(`parent role ${role.id} has no context map`, {role: role.id, reason: 'missing context map'});
  let file;
  try { file = descriptor(role.contextMap, role.owner, 'base'); }
  catch (error) { throw gap(`${role.owner}:${role.contextMap} is unavailable (${error.message})`, {role: role.id, owner: role.owner, path: role.contextMap, reason: error.message}); }
  const {layer, profile} = mapProfile(JSON.parse(fs.readFileSync(file.absolute, 'utf8')));
  const files = plant.manifest().files;
  try { validateProfile(profile, ref => profileResourceSize(plant, ref, role.owner, files)); }
  catch (error) { throw gap(`context map ${role.owner}:${role.contextMap} does not resolve (${error.message})`, {role: role.id, owner: role.owner, path: role.contextMap, reason: error.message}); }
  if (profile.core.length !== 1 || profile.core[0] !== role.entry) throw gap(`parent role ${role.id} core does not match its context map`, {role: role.id, reason: 'core mismatch'});
  return {file, profile, layer: layer === undefined ? null : validateLayer(layer, role.contextMap)};
}

// Root-first parent chain for the selected role and its capability. When both name a parent, one chain must
// contain the other: the longer one loads, and the pin of the shorter one is checked at the same parent
// (`also`). Missing parents, cycles and two parents that do not fit together are exact gaps.
function chainOf(plant, {role, capability}) {
  const own = role && (role.extends !== undefined || role.abstract) ? follow(plant, role, role.extends, role.abstract) : [];
  if (!capability || capability.extends === undefined) return own;
  const task = follow(plant, {id: capability.id}, capability.extends, false), taskParent = task.at(-1);
  if (!own.length) return task;
  const actorParent = own.at(-1), at = (chain, id) => chain.find(m => m.role.id === id);
  const inOwn = at(own, taskParent.role.id), inTask = at(task, actorParent.role.id);
  if (inOwn) { inOwn.also = taskParent; return own; }
  if (inTask) { if (actorParent.pin) inTask.also = actorParent; return task; }
  throw gap(`${capability.id} extends ${taskParent.role.id}, but its actor ${role.id} extends ${actorParent.role.id}, and neither builds on the other. Way out: give both the same parent, or one that builds on the other`, {role: role.id, capability: capability.id, parent: taskParent.role.id, actorParent: actorParent.role.id, reason: 'conflicting parents'});
}

function follow(plant, from, declaration, self) {
  const roles = plant.roles(), chain = [], seen = new Set();
  if (self) { seen.add(from.id); chain.unshift({role: from, pin: null}); }
  while (declaration !== undefined) {
    validateExtends(declaration, from.id);
    if (seen.has(declaration.id)) throw gap(`inheritance cycle at ${declaration.id}`, {role: from.id, parent: declaration.id, reason: 'cycle'});
    seen.add(declaration.id);
    stopIfAmbiguous(plant, declaration.id);
    const parent = findRole(roles, declaration.id);
    if (!parent) throw gap(`${from.id} extends ${declaration.id}, which is not installed`, {role: from.id, parent: declaration.id, reason: 'missing parent'});
    chain.unshift({role: parent, pin: declaration, by: from.id});
    from = parent; declaration = parent.extends;
  }
  return chain;
}

function pinStatus(layer, pin, by, parent) {
  if (!pin) return {status: 'self', current: layer?.definition.revision ?? null};
  const current = layer?.definition.revision ?? null;
  // A pin that cannot be compared is as unknown as a wrong one: nothing is loaded on trust.
  if (!current) throw gap(`${by} pins ${parent} at ${pin.revision}, but ${parent} records no revision. Way out: record layer.definition.revision in the context map of ${parent} and pin that revision in ${by}`, {role: by, parent, declared: pin.revision, current: null, reason: 'unavailable revision'});
  if (pin.revision === current) return {declared: pin.revision, current, status: 'current'};
  if ((layer.priorRevisions || []).some(p => p.revision === pin.revision)) return {declared: pin.revision, current, status: 'older'};
  throw gap(`${by} pins ${layer.id} at ${pin.revision}, which is not available (current ${current})`, {role: by, parent: layer.id, declared: pin.revision, current, reason: 'unavailable revision'});
}

function patternPins(plant, layer, pin, by) {
  const report = typeof plant.patterns === 'function' ? plant.patterns() : null;
  const observed = (layer?.patterns || []).map(entry => {
    const installed = entry.layer === 'public' ? report?.public : report?.internal;
    return {...entry, installed: installed?.version ?? null};
  });
  if (pin?.patterns !== 'installed') return {observed, load: []};
  if (!report) throw gap(`${by} requires the installed Patterns layers, but this composition reports none`, {role: by, reason: 'missing patterns'});
  if (report.skipped) throw gap(`${by} requires the installed Patterns layers; ${report.skipped.name}@${report.skipped.version} is installed but incompatible (${report.skipped.reason})`, {role: by, reason: 'incompatible patterns'});
  for (const entry of observed) {
    if (entry.layer === 'internal' && !entry.installed) continue; // public distribution profile
    if (entry.installed !== entry.version) throw gap(`${by} pins ${entry.owner}@${entry.version}, installed ${entry.installed ?? 'none'}`, {role: by, owner: entry.owner, declared: entry.version, installed: entry.installed, reason: 'patterns version'});
  }
  return {observed, load: observed.filter(entry => entry.installed).flatMap(entry => entry.resources.map(path => ({path, owner: entry.owner})))};
}

// A catalog role trait (`mindset`) is the role's own value, else the nearest
// value up its `extends` chain; a derived role overrides it by declaring its own.
const TRAITS = {mindset: ['senior', 'leaf']};
function validateTraits(role) {
  for (const [trait, values] of Object.entries(TRAITS)) if (role[trait] !== undefined && !values.includes(role[trait])) throw Error(`Invalid role trait ${trait}: ${role.id}`);
  return role;
}
function roleTrait(plant, role, trait) {
  const roles = plant.roles(), seen = new Set();
  for (let at = role; at && !seen.has(at.id); at = at.extends ? findRole(roles, at.extends.id) : null) {
    seen.add(at.id);
    if (at[trait] !== undefined) return {value: at[trait], from: at.id};
  }
  return {value: null, from: null};
}
const traitHolds = (plant, role, when) => {
  if (!when?.roleTrait) return true;
  const [trait, value] = when.roleTrait.split(':');
  return !!role && roleTrait(plant, role, trait).value === value;
};
function unknownModule(plant, role, module, context) {
  const [trait, value] = module.when.roleTrait.split(':');
  const resolved = role ? roleTrait(plant, role, trait) : {value: null, from: null};
  const error = Error(`unknown-module: ${module.id} (${context}) requires ${trait}: ${value}; role ${role?.id ?? '(none)'} resolves ${trait} ${resolved.value ?? 'unset'}`);
  error.code = 'unknown-module';
  error.gap = {code: 'unknown-module', module: module.id, context, role: role?.id ?? null, requires: module.when.roleTrait, resolved: resolved.value, from: resolved.from};
  return error;
}

// A parent role that is asked for itself knows the operations of its own map. Without such an operation the
// answer stays as it is: the map is read only when an operation is asked. An abstract role stands in its chain.
function ownModules(plant, descriptor, role, contexts) {
  const none = {resources: [], operations: new Set(), refused: null};
  if (!role?.contextMap || role.abstract || !contexts.length) return none;
  const {profile} = readMap(plant, role, descriptor), modules = new Map(profile.modules.map(m => [m.id, m])), selected = new Set();
  const visit = id => { if (selected.has(id)) return; modules.get(id).requires.forEach(visit); selected.add(id); };
  for (const context of contexts) for (const module of profile.modules.filter(m => m.id === context || m.triggers.includes(context))) {
    if (!traitHolds(plant, role, module.when)) { none.refused ??= unknownModule(plant, role, module, context); continue; }
    none.operations.add(context); visit(module.id);
  }
  for (const id of selected) for (const path of modules.get(id).resources) none.resources.push({...descriptor(path, role.owner, 'role'), module: id});
  return none;
}

function resolveDerived(plant, descriptor, {role, capability, contexts = []}) {
  const chain = chainOf(plant, {role, capability}), own = ownModules(plant, descriptor, role, contexts);
  if (!chain.length) {
    if (own.refused) throw own.refused;
    return {resources: [], own: own.resources, inheritance: null, operations: own.operations};
  }
  const resources = [], layers = [], operations = new Set();
  // The selected role, or the capability's own actor, decides gated modules.
  const subject = role || null;
  const gated = [];
  // The leaf's own declaration (held by its immediate parent) states whether the
  // installed Patterns layers are required, e.g. for Cadence authoring.
  // With two parents either of them may ask for the Patterns.
  const asks = [chain.at(-1), ...chain.map(m => m.also).filter(Boolean)].find(m => m.pin?.patterns) ?? chain.at(-1), leafPin = asks.pin;
  for (const [index, member] of chain.entries()) {
    const {file, profile, layer} = readMap(plant, member.role, descriptor);
    const available = profile.modules.filter(m => traitHolds(plant, subject, m.when));
    gated.push(...profile.modules.filter(m => !available.includes(m)));
    for (const module of available) { operations.add(module.id); module.triggers.forEach(t => operations.add(t)); }
    const requested = [...(layer?.invocation?.always || []), ...(capability ? layer?.invocation?.capability || [] : []), ...contexts];
    const selected = new Set(), modules = new Map(available.map(m => [m.id, m]));
    const visit = id => { if (selected.has(id)) return; const m = modules.get(id); m.requires.forEach(visit); selected.add(id); };
    for (const operation of requested) available.filter(m => m.id === operation || m.triggers.includes(operation)).forEach(m => visit(m.id));
    const kind = index === 0 ? 'base' : 'parent';
    const status = pinStatus(layer, member.pin, member.by, member.role.id);
    const also = member.also && {by: member.also.by, ...pinStatus(layer, member.also.pin, member.also.by, member.role.id)};
    const patterns = patternPins(plant, layer, leafPin, asks.by);
    const stamp = (item, extra = {}) => ({...item, layer: kind, revision: 'sha256:' + plant.record(item.path, item.owner).sha256, inheritedFrom: member.role.id, ...extra});
    const load = (path, owner, extra) => {
      try { return stamp(descriptor(path, owner, kind), extra); }
      catch (error) { throw gap(`${owner}:${path} is unavailable (${error.message})`, {role: member.role.id, owner, path, reason: error.message}); }
    };
    const definition = layer?.definition ?? null;
    resources.push(load(member.role.entry, member.role.owner, {definition, pin: status}));
    resources.push(stamp(file, {definition}));
    for (const id of selected) for (const path of modules.get(id).resources) resources.push(load(path, member.role.owner, {module: id}));
    for (const ref of patterns.load) resources.push({...load(ref.path, ref.owner), layer: 'patterns'});
    layers.push({id: member.role.id, owner: member.role.owner, layer: kind, definition, pin: status, ...(also ? {alsoPinned: also} : {}), contextMap: member.role.contextMap, selected: [...selected], patterns: patterns.observed});
  }
  // A gated module requested by a role without its trait is an exact gap; no bytes load.
  for (const context of contexts) {
    if (operations.has(context) || own.operations.has(context)) continue;
    const hit = gated.find(m => m.id === context || m.triggers.includes(context));
    if (hit) throw unknownModule(plant, subject, hit, context);
  }
  if (own.refused) throw own.refused;
  own.operations.forEach(operation => operations.add(operation));
  const traits = subject ? {mindset: roleTrait(plant, subject, 'mindset').value ?? 'leaf'} : null;
  return {resources, own: own.resources, inheritance: {version: 1, chain: layers, ...(traits ? {traits} : {})}, operations};
}

// A renamed role keeps its old ID as an alias (for example `author` for
// `author`); lookups accept either, and results always carry the canonical ID.
function findRole(roles, id) {
  return roles.find(r => r.id === id) || roles.find(r => Array.isArray(r.aliases) && r.aliases.includes(id)) || null;
}

// Two different roles with one name: neither is chosen, whoever needs the name is refused.
function stopIfAmbiguous(plant, id) {
  const problem = plant.ambiguousRole?.(id);
  if (!problem) return;
  const error = Error(`${problem.reason}. Way out: ${problem.wayOut}`);
  error.gap = {role: problem.id, owner: problem.owner, path: problem.path, reason: 'ambiguous role'};
  throw error;
}

module.exports = {stopIfAmbiguous, findRole, resolveDerived, chainOf, validateExtends, validateTraits, roleTrait};
