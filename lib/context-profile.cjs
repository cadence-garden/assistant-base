'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const {isProtection} = require('./protection.cjs');
const id = value => typeof value === 'string' && /^[a-z][a-z0-9.-]*$/.test(value);
const strings = value => Array.isArray(value) && value.every(v => typeof v === 'string' && v.length > 0) && new Set(value).size === value.length;
function profileResourceSize(plant, ref, owner, files = plant.manifest().files) {
  if (!files.some(file => file.path === ref && file.owner === owner)) throw Error('Contextual reference must be a registered owning file: ' + ref);
  // A missing file has no size to check here; it is refused by name where it is loaded.
  try { return fs.statSync(plant.resource(ref, owner)).size; }
  catch (error) { if (error.code === 'ENOENT' && !isProtection(ref)) return 0; throw error; }
}
function validateProfile(profile, resource) {
  if (!profile || Object.keys(profile).some(k => !['version', 'core', 'modules', 'budget'].includes(k)) || profile.version !== 1 || !strings(profile.core) || !Array.isArray(profile.modules)) throw Error('Invalid contextual conduct profile');
  if (profile.budget !== undefined && (!profile.budget || Object.keys(profile.budget).some(k => !['maxCoreBytes', 'maxCoreResources', 'maxModuleBytes'].includes(k)) || !['maxCoreBytes', 'maxCoreResources'].every(k => Number.isSafeInteger(profile.budget[k]) && profile.budget[k] > 0) || (profile.budget.maxModuleBytes !== undefined && !(Number.isSafeInteger(profile.budget.maxModuleBytes) && profile.budget.maxModuleBytes > 0)))) throw Error('Invalid assistant core source budget');
  const modules = new Map();
  for (const module of profile.modules) {
    if (!module || Object.keys(module).some(k => !['id', 'triggers', 'resources', 'requires', 'projectMirrors', 'when'].includes(k)) || !id(module.id) || modules.has(module.id) || !strings(module.triggers) || !module.triggers.every(id) || !strings(module.resources) || !module.resources.length || !strings(module.requires) || !module.requires.every(id)) throw Error('Invalid contextual conduct module');
    // Opt-in gate: `when.roleTrait` "<trait>:<value>" restricts the
    // module to roles whose catalog entry resolves that trait (own or inherited).
    if (module.when !== undefined && (!module.when || typeof module.when !== 'object' || Array.isArray(module.when) || Object.keys(module.when).some(k => k !== 'roleTrait') || typeof module.when.roleTrait !== 'string' || !/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/.test(module.when.roleTrait))) throw Error('Invalid contextual module condition: ' + module.id);
    if (module.projectMirrors !== undefined && !strings(module.projectMirrors)) throw Error('Invalid contextual project mirrors');
    modules.set(module.id, module);
  }
  const done = new Set(), active = new Set();
  const visit = key => {
    if (!modules.has(key)) throw Error('Missing required contextual module: ' + key);
    if (active.has(key)) throw Error('Cyclic contextual module requirement: ' + key);
    if (done.has(key)) return;
    active.add(key); modules.get(key).requires.forEach(visit); active.delete(key); done.add(key);
  };
  modules.forEach((_, key) => visit(key));
  const sizes = new Map();
  for (const ref of [...profile.core, ...profile.modules.flatMap(m => [...m.resources, ...(m.projectMirrors || [])])]) sizes.set(ref, resource(ref));
  if (profile.budget) {
    const coreBytes = profile.core.reduce((sum, ref) => {const bytes=sizes.get(ref);if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('Core source size evidence unavailable');return sum+bytes;},0);
    if (coreBytes > profile.budget.maxCoreBytes || profile.core.length > profile.budget.maxCoreResources) throw Error('Assistant core source budget exceeded; explicit placement and budget review required');
    // R-13: an optional module budget bounds each module's own resources together.
    if (profile.budget.maxModuleBytes !== undefined) for (const module of profile.modules) if (module.resources.reduce((sum, ref) => sum + sizes.get(ref), 0) > profile.budget.maxModuleBytes) throw Error('Contextual module source budget exceeded: ' + module.id + '; explicit placement and budget review required');
  }
  return structuredClone(profile);
}
function selectProfile(plant, {profile = 'legacy', contexts = [], roles: activeRoles = []} = {}) {
  if (!['legacy', 'contextual'].includes(profile) || !strings(contexts) || !contexts.every(id)) throw Error('Invalid context profile selection');
  if (profile === 'legacy') {
    if (contexts.length) throw Error('Explicit contextual profile required for contexts');
    return null;
  }
  const manifest = plant.manifest(), declarations = manifest.contextualOwners || [];
  if (!declarations.some(d => d.profile)) throw Error('Contextual conduct is unsupported by this composition');
  // A role that only named roles may call (`callers` in its catalog entry) marks its modules too, so
  // a reader of the catalog sees it without opening the role.
  const callersOf = new Map((plant.roles?.() || []).filter(r => r.callers).map(r => [r.id, r.callers]));
  const catalog = [], core = [], legacyOwners = [], modules = new Map();
  for (const declaration of declarations) {
    if (!declaration.profile) {
      legacyOwners.push(declaration.owner);
      // Legacy baselines may reference dependency-owned paths; preserve the
      // actual manifest owner rather than assigning the declaring package.
      core.push(...declaration.legacy.map(path => ({path, owner: manifest.files.find(file => file.path === path)?.owner})));
      continue;
    }
    const own = validateProfile(declaration.profile, ref => profileResourceSize(plant, ref, declaration.owner, manifest.files));
    core.push(...own.core.map(path => ({path, owner: declaration.owner})));
    for (const module of own.modules) {
      if (modules.has(module.id)) throw Error('Ambiguous contextual module identity: ' + module.id);
      const callers = callersOf.get(module.id.split('.')[0]);
      const record = {...module, owner: declaration.owner, ...(callers ? {callers} : {})}; modules.set(module.id, record); catalog.push(record);
    }
  }
  const selected = new Set();
  const visit = key => { if (selected.has(key)) return; const module = modules.get(key); module.requires.forEach(visit); selected.add(key); };
  // C2: a scoped role's own modules (`{role}.{task}` of a role with a context map)
  // load only with that role's core through role resolution, never from conduct alone.
  const scopedRoles = new Set((plant.roles?.() || []).filter(r => r.contextual?.contextMap).map(r => r.id));
  const roleModule = m => scopedRoles.has(m.id.split('.')[0]) && !activeRoles.includes(m.id.split('.')[0]);
  for (const context of contexts) {
    const matches = catalog.filter(m => m.id === context || m.triggers.includes(context));
    if (!matches.length) throw Error('Unknown contextual operation: ' + context);
    matches.filter(m => !roleModule(m)).forEach(m => visit(m.id));
  }
  const resources = [...core, ...[...selected].flatMap(key => {const m = modules.get(key); return m.resources.map(path => ({path, owner:m.owner}));})];
  const revision = crypto.createHash('sha256').update(JSON.stringify({declarations, files: manifest.files, version: plant.version})).digest('hex');
  const projectMirrors = [...new Set([...selected].flatMap(key => modules.get(key).projectMirrors || []))];
  return {resources, projectMirrors, contextProfile: {id: profile, version:1, revision, catalog, selected:[...selected], contexts:[...contexts], legacyOwners}};
}
// An additive, exact-identity representation. Unmatched and legacy callers keep
// the original definition; malformed declarations never become a fallback.
function validateRepresentation(value, {role = false, resource} = {}) {
  const keys = role ? ['when', 'entry', 'context', 'delegation', 'interface', 'contextMap'] : ['entry', 'context'];
  if (!value || Object.keys(value).some(k => !keys.includes(k)) || typeof value.entry !== 'string' || !strings(value.context)) throw Error('Invalid contextual representation');
  if (role) {
    if (!value.when || Object.keys(value.when).some(k => !['capabilityIds', 'flowIds'].includes(k)) || !strings(value.when.capabilityIds) || !value.when.capabilityIds.length || !value.when.capabilityIds.every(id) || (value.when.flowIds !== undefined && (!strings(value.when.flowIds) || !value.when.flowIds.length || !value.when.flowIds.every(id))) || !strings(value.delegation) || !strings(value.interface) || !value.interface.length || typeof value.contextMap !== 'string') throw Error('Invalid scoped role representation');
  }
  for (const ref of [value.entry, ...value.context, ...(value.delegation || []), ...(value.interface || []), ...(role ? [value.contextMap] : [])]) resource(ref);
  return value;
}
function representation(definition, {profile, capabilityId, flowId} = {}) {
  const value = definition.contextual;
  if (profile !== 'contextual' || !value) return definition;
  if (value.when && (!value.when.capabilityIds.includes(capabilityId) || (value.when.flowIds && !value.when.flowIds.includes(flowId)))) return definition;
  return {...definition, ...value};
}
// A role context map is the v1 profile plus optional annotations that conduct
// selection ignores: `layer` (inheritable parent pins, Base Assistant) and
// `authored` (role-create provenance). Validate the profile without them.
const ANNOTATIONS = ['layer', 'authored'];
function mapProfile(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw Error('Invalid contextual conduct profile');
  const profile = {}, annotations = {};
  for (const [key, value] of Object.entries(map)) (ANNOTATIONS.includes(key) ? annotations : profile)[key] = value;
  if (annotations.authored !== undefined && (!annotations.authored || typeof annotations.authored !== 'object' || Array.isArray(annotations.authored) || typeof annotations.authored.role !== 'string' || !Array.isArray(annotations.authored.sources))) throw Error('Invalid authored provenance block');
  return {profile, layer: annotations.layer, authored: annotations.authored};
}
module.exports = {mapProfile, validateProfile,selectProfile, validateRepresentation, representation, profileResourceSize};
