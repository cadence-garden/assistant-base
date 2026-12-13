'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function buildPackage({directory, outputRelative = '.tmp/npm-package', metadata, catalog, runtimeFiles = []}) {
  const root = fs.realpathSync(directory);
  if (root.split(path.sep).some(part => ['node_modules', '.npm', '.cache', '.tmp'].includes(part)) || fs.existsSync(path.join(root, 'package-manifest.json'))) throw Error('Build from an owned source directory, not an installed dependency/cache.');
  if (!outputRelative.startsWith('.tmp/')) throw Error('Build output must use the source cache directory.');
  const output = path.resolve(root, outputRelative);
  if (!output.startsWith(path.join(root, '.tmp') + path.sep)) throw Error('Build output escapes the source cache directory.');
  function contained(relative) {
    const absolute = path.resolve(root, relative);
    if (absolute === root || !absolute.startsWith(root + path.sep)) throw Error('Package path escapes source root');
    let current = root;
    for (const segment of path.relative(root, absolute).split(path.sep)) {
      current = path.join(current, segment);
      try { if (fs.lstatSync(current).isSymbolicLink()) throw Error('Package path has a symlink segment: ' + relative); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return absolute;
  }
  metadata ??= JSON.parse(fs.readFileSync(contained('package.json')));
  catalog ??= JSON.parse(fs.readFileSync(contained('resource-catalog.json')));
  const textExtensions = new Set(['.md', '.json', '.yaml', '.yml', '.toml', '.cjs', '.py', '.ps1', '.sh', '.graphql', '.js', '.css', '.html', '.txt']);
  const sourceBytes = rel => {
    if (rel.split(/[\\/]/).some(part => ['node_modules', '.git', '.tmp', '.npmrc'].includes(part))) throw Error('Dependencies, source cache and credentials are not package resources.');
    const bytes = fs.readFileSync(contained(rel));
    return textExtensions.has(path.extname(rel)) ? Buffer.from(new TextDecoder('utf-8', {fatal: true}).decode(bytes).replace(/\r\n/g, '\n')) : bytes;
  };
  // Explicit resources: maintenance reports, source provenance, tests and private
  // project material are never admitted by scanning the repository.
  const files = [];
  const visit = rel => {
    if (path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) throw Error('Unsafe package input');
    if (rel.split(/[\\/]/).some(part => ['node_modules', '.git', '.tmp', '.npmrc'].includes(part))) throw Error('Dependencies, source cache and credentials are not package resources.');
    const source = contained(rel), stat = fs.lstatSync(source);
    if (stat.isSymbolicLink()) throw Error('Package input symlink: ' + rel);
    if (stat.isFile()) files.push(rel);
    else throw Error('Allowlist each resource file explicitly; directories are not package inputs: ' + rel);
  };
  catalog.resources.forEach(visit);
  const representationResource = ref => {if (!files.includes(ref)) throw Error('Contextual representation references an unlisted resource: ' + ref); return sourceBytes(ref).length;};
  for (const definition of [...(catalog.roles || []), ...(catalog.capabilities || [])]) {
    if (definition.contextual === undefined) continue;
    const role = (catalog.roles || []).includes(definition);
    require('./context-profile.cjs').validateRepresentation(definition.contextual, {role, resource: representationResource});
    if (role) {
      const map = require('./context-profile.cjs').mapProfile(JSON.parse(sourceBytes(definition.contextual.contextMap))).profile;
      require('./context-profile.cjs').validateProfile(map, representationResource);
      if (map.core.length !== 1 || map.core[0] !== definition.contextual.entry || !map.budget) throw Error('Scoped role requires its own budgeted core');
      for (const module of map.modules) if (!catalog.contextualConduct?.modules.some(m => JSON.stringify(m) === JSON.stringify(module))) throw Error('Role module is not registered unchanged: ' + module.id);
    }
  }
  // Inheritable parent layers (derived-role route): validate each map's v1 profile
  // and its definition block against the allowlisted resources.
  for (const role of catalog.roles || []) {
    if (role.extends !== undefined) require('./derived-role.cjs').validateExtends(role.extends, role.id);
    if (role.contextMap === undefined) continue;
    const {layer, profile: map} = require('./context-profile.cjs').mapProfile(JSON.parse(sourceBytes(role.contextMap)));
    require('./context-profile.cjs').validateProfile(map, representationResource);
    if (map.core.length !== 1 || map.core[0] !== role.entry || !map.budget) throw Error('Inheritable role requires its own budgeted core: ' + role.id);
    if (layer !== undefined && (!layer.definition || !/^sha256:[0-9a-f]{64}$/.test(layer.definition.revision || ''))) throw Error('Inheritable layer requires a pinned definition revision: ' + role.id);
  }
  for (const capability of catalog.capabilities || []) if (capability.extends !== undefined) require('./derived-role.cjs').validateExtends(capability.extends, capability.id);
  if (catalog.contextualConduct) require('./context-profile.cjs').validateProfile(catalog.contextualConduct, ref => { if (!files.includes(ref)) throw Error('Context profile references an unlisted resource: ' + ref); return sourceBytes(ref).length; });
  if (new Set(files).size !== files.length) throw Error('Duplicate package input');
  contained(outputRelative);
  if (!Array.isArray(runtimeFiles)) throw Error('Runtime inputs must be an array');
  const runtimeInputs = runtimeFiles.map(rel => {
    if (typeof rel !== 'string' || path.isAbsolute(rel) || path.win32.isAbsolute(rel) || rel.split(/[\\/]/).some(part => !part || part === '.' || part === '..')) throw Error('Unsafe runtime input');
    const destination = path.resolve(output, rel);
    if (!destination.startsWith(output + path.sep)) throw Error('Runtime destination escapes package');
    const bytes = sourceBytes(rel);
    return {destination, bytes};
  });
  fs.rmSync(output, {recursive: true, force: true});
  fs.mkdirSync(path.join(output, 'payload'), {recursive: true});
  const manifest = {schemaVersion: 2, name: metadata.name, version: metadata.version, entrypoints: catalog.entrypoints, ...(catalog.entrypointOwners ? {entrypointOwners: structuredClone(catalog.entrypointOwners)} : {}), ...(catalog.contextualConduct ? {contextualConduct: structuredClone(catalog.contextualConduct)} : {}), baseline: catalog.baseline || [], ordinaryContext: catalog.ordinaryContext || [], roles: catalog.roles || [], roleExtensions: catalog.roleExtensions || [], capabilities: catalog.capabilities || [], capabilityExtensions: catalog.capabilityExtensions || [], discoveryLinks: catalog.discoveryLinks || [], files: []};
  for (const rel of files.sort()) {
    const bytes = sourceBytes(rel);
    const destination = path.join(output, 'payload', rel);
    fs.mkdirSync(path.dirname(destination), {recursive: true}); fs.writeFileSync(destination, bytes);
    manifest.files.push({path: rel, owner: metadata.name, sha256: crypto.createHash('sha256').update(bytes).digest('hex')});
  }
  for (const {destination, bytes} of runtimeInputs) {
    fs.mkdirSync(path.dirname(destination), {recursive: true}); fs.writeFileSync(destination, bytes);
  }
  const published = {...metadata}; delete published.scripts;
  fs.writeFileSync(path.join(output, 'package.json'), JSON.stringify(published, null, 2) + '\n');
  fs.writeFileSync(path.join(output, 'package-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  const bins = typeof metadata.bin === 'string' ? [metadata.bin] : Object.values(metadata.bin || {});
  for (const rel of new Set(bins)) {
    const executable = path.resolve(output, rel);
    if (!executable.startsWith(output + path.sep)) throw Error('Executable escapes package');
    fs.chmodSync(executable, 0o755);
  }
  return {name: metadata.name, version: metadata.version, files: files.length, output};
}
module.exports = {buildPackage};
