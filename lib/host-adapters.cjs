'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {consumerRoot, existingFile, relativePath} = require('./consumer-context.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function productEntry(root, entry) {
  if (!entry || Object.keys(entry).some(k => !['id', 'owner', 'path', 'sha256'].includes(k)) || !/^[a-z0-9-]+$/.test(entry.id) || !/^(?:@[a-z0-9-]+\/)?[a-z0-9-]+$/.test(entry.owner) || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw Error('Product entries require an explicit owner, identity, path and SHA256');
  const relative = relativePath(entry.path), ownerRoot = path.join(root, 'node_modules', entry.owner);
  // Product-owned entries must be installed in this consumer, not sourced from
  // an arbitrary absolute file or a neighboring project.
  let current = root;
  for (const segment of ['node_modules', ...entry.owner.split('/'), ...relative.split('/')]) {
    current = path.join(current, segment);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || stat.isFile() && stat.nlink !== 1) throw Error('Linked product entry is not an owned resource');
  }
  const metadataFile = path.join(ownerRoot, 'package.json'), metadataStat = fs.lstatSync(metadataFile);
  if (!metadataStat.isFile() || metadataStat.isSymbolicLink() || metadataStat.nlink !== 1) throw Error('Product metadata is not exclusively owned');
  const metadata = JSON.parse(fs.readFileSync(metadataFile));
  if (metadata.name !== entry.owner) throw Error('Product entry owner mismatch');
  if (!fs.statSync(current).isFile() || hash(fs.readFileSync(current)) !== entry.sha256) throw Error('Product entry integrity mismatch');
  return {id: entry.id, owner: entry.owner, path: relative, absolute: current, layer: 'product'};
}
function createHostAdapterRenderer(plant) {
  return function renderHostAdapters({consumer, runtimes, capabilityIds, entries = [], check = false} = {}) {
    if (!Array.isArray(runtimes) || !runtimes.length || runtimes.some(r => !['codex', 'claude'].includes(r))) throw Error('Explicit supported native adapter runtimes required');
    const root = consumerRoot(consumer, plant);
    const available = (plant.effectiveCapabilities ? plant.effectiveCapabilities({consumer: root}) : plant.capabilities()).filter(c => c.public !== false && c.status === 'active');
    const ids = capabilityIds === undefined ? available.map(c => c.id) : capabilityIds;
    if (!Array.isArray(ids) || ids.some(id => !available.some(c => c.id === id))) throw Error('Only active public capabilities can have native adapters');
    if (!Array.isArray(entries)) throw Error('Explicit product entry array required');
    const productEntries = new Map();
    for (const entry of entries) {
      const resolved = productEntry(root, entry);
      if (productEntries.has(entry.id)) throw Error('Ambiguous product adapter identity');
      productEntries.set(entry.id, resolved);
    }
    const plans = [], conflicts = [], unchanged = [];
    // An explicitly supplied product frontdoor owns that adapter identity. It
    // does not replace any Plant capability or its implementation metadata.
    for (const id of new Set([...ids, ...productEntries.keys()])) {
      if (!/^[a-z0-9-]+$/.test(id)) throw Error('Invalid adapter capability identity');
      // Resolve with the same package API before preparing any writes.
      const entry = productEntries.get(id);
      const context = entry ? plant.resolveConduct({consumer: root}) : plant.resolveContext({consumer: root, capabilityId: id});
      for (const runtime of new Set(runtimes)) {
        const relative = (runtime === 'codex' ? '.agents' : '.claude') + '/skills/' + id + '/SKILL.md';
        const existing = existingFile(root, relative);
        const old = existing ? fs.readFileSync(existing.absolute) : null;
        const pkgRelative = path.relative(path.dirname(path.join(root, relative)), path.dirname(plant.owners().find(o => o.name === plant.name).root)).replaceAll('\\', '/');
        const productRelative = entry && path.relative(path.dirname(path.join(root, relative)), entry.absolute).replaceAll('\\', '/');
        const selection = entry
          ? `call \`resolveConduct({consumer: <absolute consumer root>})\`, load its installed baseline descriptors, then read the product-owned [${id} entry](${productRelative}) (owner \`${entry.owner}\`, resource \`${entry.path}\`). Apply existing applicable project additions last`
          : `call \`resolveContext({consumer: <absolute consumer root>, capabilityId: '${id}'})\`. Read its resource descriptors in order; existing project additions apply last`;
        const gates = entry ? 'Check the effective actor and status through the owning product entry; its conduct resolver alone does not declare them.' : 'Check the effective actor and status returned by the resolver.';
        const body = `---\nname: ${id}\ndescription: Resolve the installed ${id} task with this project's confirmed context.\n---\n\n# Installed task: ${id}\n\nRead the consumer AGENTS.md first. Load the selected installed package API at \`${pkgRelative}\` and ${selection}. ${gates} Do not dispatch a planned or unsupported task, and never fall back to its previous actor. Preserve delegation boundaries and readiness gates. This adapter does not enable a role or prove native dispatch.\n`;
        if (old && old.equals(Buffer.from(body))) unchanged.push(relative);
        else if (old) conflicts.push({path: relative, reason: 'Existing native adapter belongs to the consumer; preserve it'});
        else plans.push({path: relative, absolute: path.join(root, relative), bytes: body, fullFileSha256: hash(body), capabilityId: entry ? entry.id : context.capability.id});
      }
    }
    // Validate all output ancestors before any write. Re-check immediately before
    // apply so a concurrent authored file cannot be overwritten.
    if (conflicts.length) return {created: [], planned: plans.map(p => p.path), unchanged, conflicts, check, activated: false};
    for (const item of plans) if (existingFile(root, item.path)) throw Error('Adapter target changed during preflight');
    if (!check) {
      for (const item of plans) {
        fs.mkdirSync(path.dirname(item.absolute), {recursive: true});
        if (existingFile(root, item.path)) throw Error('Adapter target changed during apply');
        fs.writeFileSync(item.absolute, item.bytes, {flag: 'wx'});
      }
    }
    return {created: check ? [] : plans.map(p => p.path), planned: check ? plans.map(p => p.path) : [], unchanged, conflicts, check, activated: false, receipts: plans.map(({path, fullFileSha256, capabilityId}) => ({path, fullFileSha256, capabilityId, generator: 'cadence-host-adapter-v1'}))};
  };
}
module.exports = {createHostAdapterRenderer};
