'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {isProtection, installable} = require('./protection.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const inside = (root, value) => value === root || value.startsWith(root + path.sep);
function safe(relative) {
  if (typeof relative !== 'string' || path.isAbsolute(relative) || path.win32.isAbsolute(relative) || relative.includes(':') || relative.split(/[\\/]/).some(p => p === '..' || p === '.' || p === '')) throw Error('Use a nonempty resource path inside its owner package.');
  return relative.replaceAll('\\', '/');
}
function createPackage({directory, dependencies = [], patterns = null}) {
  directory = fs.realpathSync(directory);
  const metadata = JSON.parse(fs.readFileSync(path.join(directory, 'package.json')));
  const payload = path.join(directory, 'payload');
  if (fs.lstatSync(payload).isSymbolicLink()) throw Error('Package payload must not be a symlink');
  const root = fs.realpathSync(payload);
  if (!inside(directory, root)) throw Error('Package payload escapes its owner');
  const own = JSON.parse(fs.readFileSync(path.join(directory, 'package-manifest.json')));
  const ownPaths = new Set();
  for (const file of own.files) {
    const canonical = safe(file.path);
    if (canonical !== file.path) throw Error('Noncanonical resource identity: ' + file.path);
    const identity = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
    if (ownPaths.has(identity)) throw Error('Ambiguous resource identity: ' + file.path);
    ownPaths.add(identity);
  }
  const owners = new Map([[metadata.name, {root, files: own.files}]]);
  const paths = new Map(own.files.map(f => [f.path, {...f, owner: metadata.name}]));
  for (const dependency of dependencies) {
    for (const owner of dependency.owners()) {
      if (owners.has(owner.name) && owners.get(owner.name).root !== owner.root) throw Error('Conflicting dependency owner: ' + owner.name);
      owners.set(owner.name, owner);
    }
    for (const record of dependency.manifest().files) {
      const existing = paths.get(record.path);
      if (existing && (existing.owner !== record.owner || existing.sha256 !== record.sha256)) throw Error('Duplicate resource ownership: ' + record.path);
      paths.set(record.path, record);
    }
  }
  // A mounted owner (e.g. the public patterns package) keeps its installed layout;
  // its resource identities carry the mount prefix, e.g. cadence-patterns/patterns/x.md.
  const physical = (ownerName, relative) => {
    const mount = owners.get(ownerName).mount;
    if (!mount) return relative;
    if (relative + '/' === mount) return '';
    if (!relative.startsWith(mount)) throw Error('Resource outside its owner mount: ' + relative);
    return relative.slice(mount.length);
  };
  const descend = (base, relative) => {
    let current = base;
    for (const part of relative ? relative.split('/') : []) {
      current = path.join(current, part);
      if (fs.lstatSync(current).isSymbolicLink()) return null;
    }
    return current;
  };
  function resource(relative, owner) {
    relative = safe(relative);
    if (owner && !owners.has(owner)) throw Error('Unknown resource owner: ' + owner);
    const record = paths.get(relative);
    if (!record) {
      const matches = [...new Set([...paths.values()].filter(f => f.path.startsWith(relative + '/') && (!owner || owner === f.owner)).map(f => f.owner))];
      if (matches.length !== 1) throw Error('Unknown or multi-owner resource directory: ' + relative);
      const base = owners.get(matches[0]).root, local = physical(matches[0], relative);
      if (descend(base, local) === null) throw Error('Resource directory contains a symlink');
      const resolved = fs.realpathSync(path.join(base, local));
      if (!inside(base, resolved) || !fs.statSync(resolved).isDirectory()) throw Error('Invalid resource directory');
      return resolved;
    }
    if (owner && record.owner !== owner) throw Error('Unknown resource or owner: ' + relative);
    const base = owners.get(record.owner).root, local = physical(record.owner, relative);
    if (descend(base, local) === null) throw Error('Resource path contains a symlink');
    const resolved = fs.realpathSync(path.join(base, local));
    if (!inside(base, resolved) || !fs.statSync(resolved).isFile()) throw Error('Resource escapes package: ' + relative);
    return resolved;
  }
  // The catalog asks only whether a file is registered. Whether it is there and unchanged is asked where it
  // is loaded, so that one damaged file stops only what needs it. `requireProtections` has looked for the protections.
  function registered(relative, owner) {
    const record = paths.get(safe(relative));
    if (!record || (owner && record.owner !== owner)) return resource(relative, owner);
    return isProtection(relative) ? resource(relative, owner) : record;
  }
  // A missing protection stops everything, whether or not the catalog names it: programs, schemas and the texts
  // about who may write. Roles, tasks and the shared conduct all ask here first.
  let protectionsPresent = false;
  function requireProtections() {
    if (protectionsPresent) return;
    for (const record of paths.values()) if (isProtection(record.path)) {
      try { resource(record.path, record.owner); }
      catch (error) { throw error.code === 'ENOENT' ? Error(`Protection missing: ${record.path} of ${record.owner}. Everything stops. Way out: install ${installable(record.owner)} again`) : error; }
    }
    protectionsPresent = true;
  }
  function resolveLink(from, target) {
    if (typeof target !== 'string') throw Error('Invalid resource reference');
    const qualified = target.match(/^cadence-resource:([^:]+):(.+)$/);
    if (qualified) return resource(qualified[2].split('#')[0], qualified[1]);
    const relative = target.split('#')[0];
    if (!relative || /^(?:[a-z]+:|\/)/i.test(relative)) throw Error('Not a relative package resource');
    return resource(path.posix.normalize(path.posix.join(path.posix.dirname(safe(from)), relative)));
  }
  function verify() {
    const problems = [];
    for (const [name, owner] of owners) {
      const expected = new Map(owner.files.map(f => [f.path, f.sha256]));
      const seen = new Set(), mount = owner.mount || '', unmanaged = new Set((owner.unmanaged || []).map(n => mount + n));
      const walk = (folder, prefix = mount) => {
        for (const entry of fs.readdirSync(folder, {withFileTypes: true})) {
          const rel = prefix + entry.name, actual = path.join(folder, entry.name);
          if (unmanaged.has(rel)) continue;
          if (entry.isSymbolicLink()) { problems.push({owner: name, path: rel, problem: 'unexpected symlink'}); continue; }
          if (entry.isDirectory()) { walk(actual, rel + '/'); continue; }
          seen.add(rel);
          if (!expected.has(rel)) problems.push({owner: name, path: rel, problem: 'unexpected file'});
          else if (!entry.isFile() || hash(fs.readFileSync(actual)) !== expected.get(rel)) problems.push({owner: name, path: rel, problem: 'content changed'});
        }
      };
      walk(owner.root);
      for (const rel of expected.keys()) if (!seen.has(rel)) problems.push({owner: name, path: rel, problem: 'missing file'});
    }
    // For a caller that goes on in spite of a problem: with a protection among them it must not.
    for (const problem of problems) problem.protection = isProtection(problem.path);
    problems.push(...roleProblems().map(p => ({owner: p.owner, path: p.path, problem: p.reason, protection: p.code === 'invalid-catalog'})));
    return {valid: problems.length === 0, files: paths.size, problems};
  }
  // Everything in the catalog that cannot be used, with its way out. Loads no instruction text and never throws,
  // so that a start can always say what is broken.
  function roleProblems() {
    const {validateExtends} = require('./derived-role.cjs'), found = [];
    const list = read => { try { return read(); } catch (error) { found.push({id: null, owner: metadata.name, path: 'package-manifest.json', code: 'invalid-catalog', reason: error.message, wayOut: 'correct the catalog of the package that is named, or install it again'}); return []; } };
    const known = list(roles);
    found.unshift(...structuredClone([...ambiguous.values()]));
    for (const one of [...known, ...list(capabilities)]) if (one.extends !== undefined) {
      try { validateExtends(one.extends, one.id); }
      catch (error) { found.push({id: one.id, owner: one.owner, path: one.entry, code: 'invalid-pin', reason: error.message, wayOut: `give ${one.id} a parent with the exact revision that this parent records`}); }
    }
    return found;
  }
  let manifestCache, capabilitiesCache, rolesCache, ambiguous = new Map();
  // Installed resources are immutable: compose once, hand out clones.
  function manifest() {
    manifestCache ??= composeManifest();
    return structuredClone(manifestCache);
  }
  function record(relative, owner) {
    const found = paths.get(relative);
    return found && (!owner || found.owner === owner) ? {...found} : undefined;
  }
  function composeManifest() {
    const inheritedEntries = {}, inheritedOwners = {};
    for (const dependency of dependencies) {
      const inherited = dependency.manifest();
      for (const [key, value] of Object.entries(inherited.entrypoints || {})) {
        const owner = inherited.entrypointOwners?.[key] || dependency.name;
        if (inheritedEntries[key] && (inheritedEntries[key] !== value || inheritedOwners[key] !== owner) && !own.entrypoints?.[key]) throw Error('Declare the ambiguous package entrypoint: ' + key);
        inheritedEntries[key] = value; inheritedOwners[key] = owner;
      }
    }
    const entrypoints = {...inheritedEntries, ...(own.entrypoints || {})};
    const entrypointOwners = {...inheritedOwners};
    for (const key of Object.keys(own.entrypoints || {})) entrypointOwners[key] = own.entrypointOwners?.[key] || metadata.name;
    for (const [key, owner] of Object.entries(own.entrypointOwners || {})) {
      if (!Object.hasOwn(own.entrypoints || {}, key) || !owners.has(owner)) throw Error('Invalid declared entrypoint owner: ' + key);
    }
    for (const key of Object.keys(entrypoints)) if (!owners.has(entrypointOwners[key])) throw Error('Unknown entrypoint owner: ' + key);
    const ownContext = {owner: metadata.name, version: metadata.version, profile: own.contextualConduct || null, legacy: [...new Set([...(own.baseline || []), ...(own.ordinaryContext || [])])]};
    const contextualOwners = [...new Map([ownContext, ...dependencies.flatMap(d => d.manifest().contextualOwners || [{owner:d.name, version:d.version, profile:null, legacy:[...(d.manifest().baseline || []), ...(d.manifest().ordinaryContext || [])]}])].map(d => [d.owner, d])).values()];
    return {...structuredClone(own), contextualOwners: structuredClone(contextualOwners), entrypoints, entrypointOwners, baseline: [...new Set([...(own.baseline || []), ...dependencies.flatMap(d => d.manifest().baseline || [])])], ordinaryContext: [...new Set([...(own.ordinaryContext || []), ...dependencies.flatMap(d => d.manifest().ordinaryContext || [])])], files: [...paths.values()].map(f => ({...f})), dependencies: dependencies.map(d => ({name: d.name, version: d.version})), discoveryLinks: [...new Map([...(own.discoveryLinks || []), ...dependencies.flatMap(d => d.manifest().discoveryLinks || [])].map(link => [JSON.stringify(link), link])).values()]};
  }
  function entrypoint(key) {
    const declared = manifest();
    if (!Object.hasOwn(declared.entrypoints, key)) throw Error('Unknown package entrypoint: ' + key);
    return resource(declared.entrypoints[key], declared.entrypointOwners[key]);
  }
  function capabilities() {
    capabilitiesCache ??= composeCapabilities();
    return structuredClone(capabilitiesCache);
  }
  function composeCapabilities() {
    requireProtections();
    const all = new Map();
    const baseDefinition = c => Object.fromEntries(Object.entries(c).filter(([key]) => !['extensions', 'readiness'].includes(key)));
    const mergeExtensions = extensions => [...new Map(extensions.map(extension => [JSON.stringify(extension), extension])).values()];
    for (const c of [...(own.capabilities || []).map(c => ({...c, owner: metadata.name, readiness: {status: 'requires-project-check', prerequisites: c.prerequisites || []}})), ...dependencies.flatMap(d => d.capabilities())]) {
      const existing = all.get(c.id);
      if (existing && JSON.stringify(baseDefinition(existing)) !== JSON.stringify(baseDefinition(c))) throw Error('Duplicate capability identity');
      all.set(c.id, {...c, extensions: mergeExtensions([...(existing?.extensions || []), ...(c.extensions || [])])});
    }
    for (const extension of own.capabilityExtensions || []) {
      if (!extension || Object.keys(extension).some(key => !['id', 'context', 'prerequisites'].includes(key)) || !Array.isArray(extension.context) || (extension.prerequisites !== undefined && !Array.isArray(extension.prerequisites))) throw Error('Invalid capability extension: only task context and prerequisites can extend an implementation.');
      const base = all.get(extension.id);
      if (!base) throw Error('Extension names an unknown capability: ' + extension.id);
      for (const reference of extension.context) registered(reference, metadata.name);
      base.extensions = mergeExtensions([...base.extensions, {...structuredClone(extension), owner: metadata.name}]);
    }
    return [...all.values()].map(c => {
      if (c.contextual !== undefined) require('./context-profile.cjs').validateRepresentation(c.contextual, {resource: ref => registered(ref, c.owner)});
      registered(c.entry, c.owner);
      return {...structuredClone(c), readiness: {status: 'requires-project-check', prerequisites: [...new Set([...(c.prerequisites || []), ...c.extensions.flatMap(extension => extension.prerequisites || [])])]}};
    });
  }
  function context(id) {
    const selected = capabilities().find(c => c.id === id);
    if (!selected) throw Error('Unknown capability: ' + id);
    const refs = [...new Set([...(own.baseline || []), ...dependencies.flatMap(d => d.manifest().baseline || []), ...(selected.context || []), ...selected.extensions.flatMap(extension => extension.context), selected.entry])];
    return {capability: selected, resources: refs.map(ref => ({path: ref, owner: paths.get(ref)?.owner, absolute: resource(ref)}))};
  }
  function roles() {
    rolesCache ??= composeRoles();
    return structuredClone(rolesCache);
  }
  const doubled = id => ambiguous.get(id) || [...ambiguous.values()].find(entry => entry.aliases.includes(id));
  // The role of this name, or of this old name, that stands twice in the catalog; undefined when there is none.
  function ambiguousRole(id) {
    rolesCache ??= composeRoles();
    return structuredClone(doubled(id));
  }
  function ambiguousRoles() {
    rolesCache ??= composeRoles();
    return structuredClone([...ambiguous.values()]);
  }
  function composeRoles() {
    requireProtections();
    const result = new Map();
    ambiguous = new Map(dependencies.flatMap(d => d.ambiguousRoles?.() || []).map(p => [p.id, p]));
    for (const role of [...(own.roles || []).map(r => ({...r, owner: metadata.name, extensions: []})), ...dependencies.flatMap(d => d.roles?.() || [])]) {
      if (!role || !/^[a-z0-9-]+$/.test(role.id) || !Array.isArray(role.context || []) || !Array.isArray(role.delegation || []) || (role.interface !== undefined && (!Array.isArray(role.interface) || !role.interface.length))) throw Error('Invalid role metadata');
      registered(role.entry, role.owner);
      if (role.contextMap !== undefined) registered(role.contextMap, role.owner);
      if (role.aliases !== undefined && (!Array.isArray(role.aliases) || !role.aliases.every(a => typeof a === 'string' && /^[a-z0-9-]+$/.test(a) && a !== role.id))) throw Error('Invalid role aliases: ' + role.id);
      if (role.callers !== undefined && (!Array.isArray(role.callers) || !role.callers.length || !role.callers.every(a => typeof a === 'string' && /^[a-z0-9-]+$/.test(a)))) throw Error('Invalid role callers: ' + role.id);
      require('./derived-role.cjs').validateTraits(role);
      if (role.contextual !== undefined) require('./context-profile.cjs').validateRepresentation(role.contextual, {role:true, resource: ref => registered(ref, role.owner)});
      for (const ref of [...(role.context || []), ...(role.delegation || []), ...(role.interface || [])]) registered(ref, role.owner);
      const existing = result.get(role.id);
      if (existing && JSON.stringify(existing) !== JSON.stringify(role)) ambiguous.set(role.id, {id: role.id, aliases: [...(ambiguous.get(role.id)?.aliases || []), ...(existing.aliases || [])], owner: role.owner, path: role.entry, code: 'ambiguous-role', reason: `Ambiguous role identity: ${role.id} (${existing.owner}:${existing.entry} and ${role.owner}:${role.entry})`, wayOut: 'rename one of the two roles, or install packages that fit together'});
      result.set(role.id, structuredClone(role));
    }
    // Every old name of either role stands for the double name too.
    for (const [id, entry] of ambiguous) { entry.aliases = [...new Set([...entry.aliases, ...(result.get(id)?.aliases || [])])]; result.delete(id); }
    for (const extension of own.roleExtensions || []) {
      if (!extension || Object.keys(extension).some(k => !['id', 'context', 'delegation', 'interface'].includes(k)) || !Array.isArray(extension.context || []) || !Array.isArray(extension.delegation || []) || (extension.interface !== undefined && (!Array.isArray(extension.interface) || !extension.interface.length))) throw Error('Invalid role extension');
      const role = result.get(extension.id) || [...result.values()].find(r => (r.aliases || []).includes(extension.id));
      if (!role && doubled(extension.id)) continue;
      if (!role) throw Error('Unknown extended role: ' + extension.id);
      for (const ref of [...(extension.context || []), ...(extension.delegation || []), ...(extension.interface || [])]) registered(ref, metadata.name);
      role.extensions = [...new Map([...(role.extensions || []), {...extension, owner: metadata.name}].map(e => [JSON.stringify(e), e])).values()];
    }
    const ids = new Set(result.keys()), aliases = new Map();
    for (const role of result.values()) for (const alias of role.aliases || []) {
      if (ids.has(alias) || (aliases.has(alias) && aliases.get(alias) !== role.id)) throw Error('Ambiguous role alias: ' + alias);
      aliases.set(alias, role.id);
    }
    return [...result.values()];
  }
  // A composing package (scrum-core, Scrum, a consumer) inherits the
  // Patterns layers its Assistant Base dependency reports, so derived roles that require
  // the installed Patterns (`patterns: installed`) resolve in every composition.
  if (!patterns) {
    const reports = [...new Map(dependencies.filter(d => typeof d.patterns === 'function').map(d => d.patterns()).map(r => [JSON.stringify(r), r])).values()];
    if (reports.length > 1) throw Error('Conflicting Patterns layers in dependencies');
    patterns = reports[0] || null;
  }
  const patternsInfo = patterns ? structuredClone(patterns) : null;
  const api = {contextualRepresentationVersion: 1, name: metadata.name, version: metadata.version, root, resource, record, entrypoint, resolveLink, manifest, verify, capabilities, context, roles, roleProblems, ambiguousRole, ambiguousRoles, requireProtections, owners: () => [...owners].map(([name, owner]) => ({name, ...owner})), ...(patternsInfo ? {patterns: () => structuredClone(patternsInfo)} : {})};
  Object.assign(api, require('./consumer-context.cjs').createConsumerResolver(api));
  api.renderHostAdapters = require('./host-adapters.cjs').createHostAdapterRenderer(api);
  api.planRetirement = require('./consumer-migration.cjs').planRetirement;
  api.applyRetirement = require('./consumer-migration.cjs').applyRetirement;
  return Object.freeze(api);
}
module.exports = {createPackage};
