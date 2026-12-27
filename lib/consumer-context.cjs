'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {selectProfile, representation, validateProfile, profileResourceSize, mapProfile} = require('./context-profile.cjs');
const {resolveDerived} = require('./derived-role.cjs');
const {installable} = require('./protection.cjs');
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (root, target) => target === root || target.startsWith(root + path.sep);
function relativePath(value) {
  if (typeof value !== 'string' || !value || path.isAbsolute(value) || path.win32.isAbsolute(value) || /:/.test(value) || value.split(/[\\/]/).some(p => !p || p === '.' || p === '..')) throw Error('Unsafe consumer resource path');
  if (value.split(/[\\/]/).some(p => /^\.npmrc$|^\.env(?:\.|$)|^auth\.json$|^credentials(?:\.|$)|^secrets(?:\.|$)|^id_(?:rsa|ed25519)$/i.test(p))) throw Error('Credentials are not context resources');
  return value.replaceAll('\\', '/');
}
function consumerRoot(consumer, plant) {
  if (typeof consumer !== 'string' || !path.isAbsolute(consumer)) throw Error('Explicit absolute consumer root required');
  if (fs.lstatSync(consumer).isSymbolicLink()) throw Error('Consumer root must not be a symlink');
  const root = fs.realpathSync(consumer);
  if (root.split(path.sep).some(p => ['node_modules', '.tmp', '.cache', '.npm', '.pnpm', '.yarn', '.venv', 'site-packages'].includes(p.toLowerCase()))) throw Error('Consumer must not be a dependency or cache');
  if (plant.owners().some(o => inside(path.dirname(o.root), root))) throw Error('Consumer is inside a resource owner');
  return root;
}
function existingFile(root, relative) {
  relative = relativePath(relative);
  if (relative.split('/').some(p => ['node_modules', '.git', '.tmp', '.cache', '.npm', '.pnpm', '.yarn', '.venv', 'site-packages'].includes(p.toLowerCase()))) throw Error('Project additions must be consumer-owned');
  let absolute = root;
  for (const part of relative.split('/')) {
    absolute = path.join(absolute, part);
    try { if (fs.lstatSync(absolute).isSymbolicLink()) throw Error('Symlink project addition'); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  const stat = fs.statSync(absolute);
  if (!stat.isFile() || stat.nlink !== 1 || !inside(root, fs.realpathSync(absolute))) throw Error('Project addition is not an exclusively owned file');
  return {owner: null, path: relative, absolute, layer: 'project'};
}
function validateProjectContexts(contexts) {
  if (!Array.isArray(contexts) || contexts.some(c => typeof c !== 'string' || !/^[a-z][a-z0-9.-]*$/.test(c))) throw Error('Invalid project context selection');
}
// Names whose file it is and how to get out of it, so that nobody has to search for the package.
function damaged(file, relative, reason) {
  const error = Error(`${reason}: ${relative} of ${file.owner}. Way out: install ${installable(file.owner)} again`);
  error.gap = {owner: file.owner, path: relative, reason};
  return error;
}
function createConsumerResolver(plant) {
  // Installed resources are immutable: take one read-only manifest view instead of
  // cloning the whole file list on every resolution.
  let installedView;
  const installed = () => installedView ??= plant.manifest();
  function descriptor(relative, owner, layer) {
    const file = typeof plant.record === 'function' ? plant.record(relative, owner) : plant.manifest().files.find(f => f.path === relative && (!owner || f.owner === owner));
    if (!file) { plant.resource(relative, owner); throw Error('Unknown or ambiguous resource identity'); }
    let absolute;
    try { absolute = plant.resource(relative, owner); }
    catch (error) { throw error.code === 'ENOENT' ? damaged(file, relative, 'Installed resource missing') : error; }
    if (digest(fs.readFileSync(absolute)) !== file.sha256) throw damaged(file, relative, 'Installed resource integrity mismatch');
    return {owner: file.owner, path: relative, absolute, layer, revision: 'sha256:' + file.sha256};
  }
  function appendProject(resources, root, {capabilityId, roleId, flowId, contexts = [], overridePaths = [], projectAdditions = []} = {}) {
    // Existing mirrored additions are compatible inputs, never mandatory outputs.
    const paths = ['AGENTS.md', '.cadence/shared-conduct.md', ...resources.map(r => r.path), ...packageReferences(), ...overridePaths];
    // Scoped additions can be supplied by a confirmed consumer binding. Nothing
    // is inferred from an example or written when that binding is absent.
    for (const addition of projectAdditions) {
      if (!addition || Object.keys(addition).some(k => !['path', 'capabilityId', 'roleId', 'flowId', 'contexts', 'required'].includes(k))) throw Error('Invalid scoped project addition');
      if (addition.required !== undefined && typeof addition.required !== 'boolean') throw Error('Invalid required project addition');
      if (addition.contexts !== undefined && (!Array.isArray(addition.contexts) || !addition.contexts.length || addition.contexts.some(c => typeof c !== 'string' || !/^[a-z][a-z0-9.-]*$/.test(c)))) throw Error('Invalid project addition contexts');
      if ((!addition.contexts || addition.contexts.some(c => contexts.includes(c))) && (!addition.capabilityId || addition.capabilityId === capabilityId) && (!addition.roleId || addition.roleId === roleId) && (!addition.flowId || addition.flowId === flowId)) {
        const found = existingFile(root, addition.path);
        if (!found && addition.required) throw Error('Missing required project addition: ' + addition.path);
        paths.push(addition.path);
      }
    }
    for (const relative of new Set(paths)) {
      const found = existingFile(root, relative);
      if (found) resources.push({...found, revision: 'sha256:' + digest(fs.readFileSync(found.absolute))});
    }
    return resources;
  }
  // The contextual profile is the default wherever the
  // composition declares one; legacy stays an explicit opt-out for one release.
  function defaultProfile(profile) {
    if (profile !== undefined) return profile;
    return (installed().contextualOwners || []).some(d => d.profile) ? 'contextual' : 'legacy';
  }
  function sharedOperations() {
    return new Set((installed().contextualOwners || []).flatMap(o => o.profile?.modules || []).flatMap(m => [m.id, ...m.triggers]));
  }
  function packageReferences() {
    const manifest = installed();
    return [...new Set([...(manifest.baseline || []), ...(manifest.ordinaryContext || [])])];
  }
  function taskOverrides(root, capability) {
    const entry = existingFile(root, capability.entry);
    if (!entry) return {};
    const text = fs.readFileSync(entry.absolute, 'utf8').replace(/```[\s\S]*?```/g, '');
    const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
    const values = {actor: new Set(), status: new Set()}, tableValues = {actor: new Set(), status: new Set()};
    const value = input => input.trim().replace(/^(["'`])([\s\S]*)\1$/, '$2').trim();
    for (const match of front.matchAll(/^(owner|actor|agent|status):\s*([^\r\n]+)$/gm)) values[match[1] === 'status' ? 'status' : 'actor'].add(value(match[2]));
    for (const match of text.matchAll(/^\|\s*`?(owner|actor|agent|status)`?\s*\|\s*([^|]+)\|/gm)) tableValues[match[1] === 'status' ? 'status' : 'actor'].add(value(match[2]));
    const result = {};
    for (const [key, candidates] of Object.entries(values)) {
      if (!candidates.size) for (const item of tableValues[key]) candidates.add(item);
      if (candidates.size > 1) throw Error('Conflicting project task metadata: ' + key);
      if (candidates.size) {
        const selected = [...candidates][0];
        if (!/^[a-z0-9-]+$/.test(selected)) throw Error('Unsupported project task metadata: ' + key);
        result[key] = selected;
      }
    }
    if (result.status === 'active' && capability.status !== 'active') throw Error('Project metadata cannot activate a planned or unsupported package implementation');
    return result;
  }
  function effectiveCapabilities({consumer} = {}) {
    const root = consumerRoot(consumer, plant);
    return plant.capabilities().map(capability => {
      const overrides = taskOverrides(root, capability);
      return {...capability, ...overrides, projectMetadata: Object.keys(overrides).length ? overrides : null};
    });
  }
  function resolveConduct({consumer, projectAdditions = [], profile, contexts = [], projectContexts = []} = {}) {
    profile = defaultProfile(profile);
    validateProjectContexts(projectContexts);
    const root = consumerRoot(consumer, plant);
    plant.requireProtections?.();
    const selected = selectProfile(plant, {profile, contexts});
    const refs = selected?.resources || packageReferences().map(path => ({path}));
    const resources = [...new Map(refs.map(ref => {const item = descriptor(ref.path, ref.owner, 'baseline'); return [item.owner + ':' + item.path, item];})).values()];
    return {consumer: root, ...(selected ? {contextProfile:selected.contextProfile} : {}), resources: appendProject(resources, root, {projectAdditions, overridePaths:selected?.projectMirrors || [], contexts:[...projectContexts, ...contexts, ...(selected?.contextProfile.selected || [])]}), writes: [], activated: false};
  }
  function resolveContext({consumer, capabilityId, roleId, flowId, projectAdditions = [], profile, contexts = [], projectContexts = []} = {}) {
    profile = defaultProfile(profile);
    validateProjectContexts(projectContexts);
    const root = consumerRoot(consumer, plant), resources = [], seen = new Set();
    const add = (ref, owner, layer) => {
      const item = descriptor(ref, owner, layer), key = item.owner + ':' + item.path;
      if (!seen.has(key)) { seen.add(key); resources.push(item); }
    };
    // Operations unknown to the shared conduct catalog may belong to an inherited
    // parent layer (derived-role route); they are checked once the chain is known.
    // Every contextual operation also goes to the derived-role route: an operation can be
    // both a shared catalog trigger (a scoped role's module) and a Base Assistant module.
    const shared = sharedOperations(), deferred = profile === 'contextual' ? [...contexts] : [];
    // C2: only the role being resolved (named, or the capability's actor) may select its own modules.
    const {findRole: roleOf} = require('./derived-role.cjs'), allRoles = plant.roles();
    const ownActor = capabilityId !== undefined ? plant.capabilities().find(c => c.id === capabilityId)?.actor : undefined;
    const activeRoles = [roleId, ownActor].filter(Boolean).map(id => roleOf(allRoles, id)?.id ?? id);
    const selected = selectProfile(plant, {profile, contexts: profile === 'contextual' ? contexts.filter(c => shared.has(c)) : contexts, roles: activeRoles});
    for (const ref of selected?.resources || packageReferences().map(path => ({path}))) add(ref.path, ref.owner, 'baseline');
    const baseIndex = resources.length;
    let capability = null;
    const overridePaths = [...(selected?.projectMirrors || [])];
    if (capabilityId !== undefined) {
      const installed = plant.capabilities().find(c => c.id === capabilityId);
      const overrides = installed && taskOverrides(root, installed);
      capability = installed && {...installed, ...overrides, projectMetadata: Object.keys(overrides).length ? overrides : null};
      if (!capability) throw Error('Unknown capability: ' + capabilityId);
      overridePaths.push(capability.entry, ...(capability.context || []));
      const task = representation(capability, {profile});
      for (const ref of task.context || []) add(ref, undefined, 'task');
      add(task.entry, capability.owner, 'task');
      for (const extension of capability.extensions || []) for (const ref of extension.context || []) add(ref, extension.owner, 'process');
    }
    const availableRoles = plant.roles();
    const {findRole} = require('./derived-role.cjs');
    const canonical = id => findRole(availableRoles, id)?.id ?? id;
    const {stopIfAmbiguous} = require('./derived-role.cjs');
    for (const id of [roleId, capability?.actor]) if (id) stopIfAmbiguous(plant, id);
    if (roleId !== undefined) roleId = canonical(roleId);
    const actor = capability ? canonical(capability.actor) : undefined;
    if (capability?.projectMetadata?.actor) {
      if (roleId && roleId !== actor) throw Error('Explicit role does not match effective project task actor');
      if (!availableRoles.some(r => r.id === actor)) throw Error('Unsupported project task role: ' + capability.actor);
    }
    if (!roleId && capability && availableRoles.some(r => r.id === actor)) roleId = actor;
    let role = null;
    if (roleId !== undefined) {
      role = availableRoles.find(r => r.id === roleId);
      if (!role) throw Error('Unknown role: ' + roleId);
      overridePaths.push(role.entry, ...(role.context || []), ...(role.delegation || []));
      const body = selectedRole(role, {profile, capabilityId, flowId});
      for (const ref of [body.entry, ...(body.context || [])]) add(ref, role.owner, 'role');
      for (const ref of body.delegation || []) add(ref, role.owner, 'delegation');
      // A scoped role's modules triggered by the selected capability's own ID load
      // with its core (one module per owned Skill, named on the card).
      if (body.profileMap && capability) {
        const modules = new Map(body.profileMap.modules.map(m => [m.id, m])), picked = new Set();
        const visit = id => { if (picked.has(id) || !modules.has(id)) return; modules.get(id).requires.forEach(visit); picked.add(id); };
        body.profileMap.modules.filter(m => m.triggers.includes(capability.id)).forEach(m => visit(m.id));
        if (picked.size) {
          // The role core, its context map and the triggered modules load before
          // the Skill they route to, so the map is resolved before the operation.
          add(body.contextMap, role.owner, 'role');
          for (const id of picked) for (const ref of modules.get(id).resources) {
            const item = {...descriptor(ref, role.owner, 'role'), module: id}, key = item.owner + ':' + item.path;
            if (!seen.has(key)) { seen.add(key); resources.push(item); }
          }
          const scoped = new Set([body.entry, body.contextMap, ...[...picked].flatMap(id => modules.get(id).resources)]);
          const moved = resources.filter(r => r.layer === 'role' && r.owner === role.owner && scoped.has(r.path));
          const rest = resources.filter(r => !moved.includes(r));
          const at = rest.findIndex(r => r.layer === 'task');
          resources.splice(0, resources.length, ...(at < 0 ? [...rest, ...moved] : [...rest.slice(0, at), ...moved, ...rest.slice(at)]));
        }
      }
      for (const extension of role.extensions || []) {
        for (const ref of extension.context || []) add(ref, extension.owner, 'process');
        for (const ref of extension.delegation || []) add(ref, extension.owner, 'delegation');
      }
    }
    // Derived-role route: inherited layers load after the shared baseline and
    // before the task and role, each with its owner, revision and pin status.
    const derived = resolveDerived(plant, descriptor, {role, capability, contexts: deferred});
    for (const context of deferred) if (!shared.has(context) && !derived.operations.has(context)) throw Error('Unknown contextual operation: ' + context);
    const inherited = derived.resources.filter(item => { const key = item.owner + ':' + item.path; if (seen.has(key)) return false; seen.add(key); return true; });
    resources.splice(baseIndex, 0, ...inherited);
    for (const item of derived.own) { const key = item.owner + ':' + item.path; if (!seen.has(key)) { seen.add(key); resources.push(item); } }
    return {consumer: root, capability, role, ...(derived.inheritance ? {inheritance: derived.inheritance} : {}), roleRepresentation: role && (representation(role, {profile,capabilityId,flowId}) === role ? 'legacy' : 'contextual'), ...(selected ? {contextProfile:selected.contextProfile} : {}), resources: appendProject(resources, root, {capabilityId, roleId, flowId, overridePaths, projectAdditions, contexts:[...projectContexts, ...contexts, ...(selected?.contextProfile.selected || [])]}), writes: [], activated: false};
  }
  function selectedRole(role, options) {
    const body = representation(role, options);
    // A role whose entry is its own scoped core (an authored, derived role such as
    // Author) keeps its map under every profile, so the
    // modules its capabilities trigger load for legacy consumers too.
    const sameCore = body === role && role.contextual?.contextMap && role.contextual.entry === role.entry;
    if (body === role && !sameCore) return body;
    const mapRef = sameCore ? role.contextual.contextMap : body.contextMap;
    const mapFile = descriptor(mapRef, role.owner, 'role');
    const files = installed().files;
    const map = validateProfile(mapProfile(JSON.parse(fs.readFileSync(mapFile.absolute, 'utf8'))).profile, ref => profileResourceSize(plant, ref, role.owner, files));
    if (map.core.length !== 1 || map.core[0] !== body.entry || !map.budget) throw Error('Scoped role requires its own budgeted core');
    const declared = installed().contextualOwners.find(o => o.owner === role.owner)?.profile;
    for (const module of map.modules) if (!declared?.modules.some(m => JSON.stringify(m) === JSON.stringify(module))) throw Error('Role module is not registered unchanged: ' + module.id);
    return {...body, contextMap: mapRef, profileMap: map, ...(sameCore ? {legacyRepresentation: true} : {})};
  }
  function resolveRole(options = {}) {
    if (!options.roleId) throw Error('Explicit roleId required');
    return resolveContext(options);
  }
  function resolveInterface({consumer, roleId, projectAdditions = [], profile = 'contextual', contexts = [], projectContexts = [], capabilityId, flowId} = {}) {
    validateProjectContexts(projectContexts);
    if (!roleId) throw Error('Explicit roleId required');
    const {findRole, stopIfAmbiguous, validateExtends} = require('./derived-role.cjs');
    stopIfAmbiguous(plant, roleId);
    const roles = plant.roles(), root = consumerRoot(consumer, plant), role = findRole(roles, roleId);
    if (!role) throw Error('Unknown role: ' + roleId);
    roleId = role.id;
    if (role.extends !== undefined) validateExtends(role.extends, role.id);
    let capability = null;
    if (capabilityId !== undefined) {
      const installed = plant.capabilities().find(c => c.id === capabilityId);
      if (!installed) throw Error('Unknown capability: ' + capabilityId);
      const overrides = taskOverrides(root, installed);
      capability = {...installed, ...overrides, projectMetadata: Object.keys(overrides).length ? overrides : null};
      if (capability.actor && (findRole(roles, capability.actor)?.id ?? capability.actor) !== roleId) throw Error('Explicit role does not match effective task actor');
    }
    const body = selectedRole(role, {profile,capabilityId,flowId});
    if (!body.interface?.length) throw Error('Explicit delegate interface unavailable: ' + roleId);
    if ((role.extensions || []).some(e => ((e.context || []).length || (e.delegation || []).length) && !e.interface?.length)) throw Error('Explicit delegate extension interface unavailable: ' + roleId);
    const selected = selectProfile(plant, {profile, contexts, roles: [role.id]});
    const refs = selected?.resources || packageReferences().map(path => ({path}));
    const interfaces = [...body.interface.map(path => ({path,owner:role.owner})), ...(role.extensions || []).flatMap(e => (e.interface || []).map(path => ({path,owner:e.owner})))];
    const overridePaths = [...(capability ? [capability.entry, ...(capability.context || []), ...(capability.extensions || []).flatMap(e => e.context || [])] : []), role.entry, ...(role.context || []), ...(role.delegation || []), ...(role.extensions || []).flatMap(e => [...(e.context || []),...(e.delegation || [])])];
    overridePaths.push(...(selected?.projectMirrors || []), body.entry, ...(body.context || []), ...(body.delegation || []));
    if (capability) {const task = representation(capability, {profile}); overridePaths.push(task.entry, ...(task.context || []));}
    const resources = [...new Map([...refs.map(ref => descriptor(ref.path, ref.owner, 'baseline')), ...interfaces.map(ref => descriptor(ref.path, ref.owner, 'interface'))].map(item => [item.owner + ':' + item.path, item])).values()];
    return {consumer:root, role, capability, roleRepresentation: body === role || body.legacyRepresentation ? 'legacy' : 'contextual', ...(selected ? {contextProfile:selected.contextProfile} : {}), resources:appendProject(resources,root,{roleId,capabilityId,flowId,overridePaths,projectAdditions,contexts:[...projectContexts, ...contexts,...(selected?.contextProfile.selected || [])]}), writes:[], activated:false};
  }
  return {resolveConduct, resolveContext, resolveRole, resolveInterface, effectiveCapabilities};
}
module.exports = {createConsumerResolver, consumerRoot, existingFile, relativePath};
