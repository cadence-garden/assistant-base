'use strict';
// Composition check for an install of the public Cadence packages.
// Usage: node compose-check.cjs <garden-dir>   (the garden has @cadence-garden/* installed)
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const garden = path.resolve(process.argv[2] || '.');
const req = require('node:module').createRequire(path.join(garden, 'package.json'));
const scrum = req('@cadence-garden/agentic-scrum');
const fail = [];
const v = scrum.verify(); if (!v.valid) fail.push('verify: ' + JSON.stringify(v.problems.slice(0, 3)));
const owners = [...new Set(scrum.manifest().files.map(f => f.owner))];
if (!owners.every(o => o.startsWith('@cadence-garden/'))) fail.push('owners: ' + owners);
for (const r of scrum.roles()) { try { scrum.resolveRole({consumer: garden, roleId: r.id}); } catch (e) { fail.push(r.id + ': ' + e.message); } }
for (const c of scrum.capabilities()) { try { scrum.resolveContext({consumer: garden, capabilityId: c.id}); } catch (e) { fail.push(c.id + ': ' + e.message); } }
const cli = path.join(path.dirname(req.resolve('@cadence-garden/gardener/package.json')), 'bin/cadence-gardener.mjs');
for (const args of [['doctor'], ['conduct', '--profile', 'contextual'], ['skills'], ['role', 'scrum-gardener']]) {
  const r = spawnSync(process.execPath, [cli, ...args], {cwd: garden, encoding: 'utf8'});
  if (r.status !== 0) {
    let why = r.stderr.trim();
    try { const j = JSON.parse(r.stdout); why = (j.problems || [j.error]).filter(Boolean).join('; ') || why; } catch {}
    fail.push('cadence-gardener ' + args.join(' ') + ': ' + why.slice(0, 300));
  }
}
// Pro operations without the extension: ok, reported unavailable.
for (const op of ['assistant.author', 'assistant.dispatch', 'assistant.accept', 'assistant.resolve']) {
  const r = spawnSync(process.execPath, [cli, 'conduct', '--profile', 'contextual', '--contexts', op], {cwd: garden, encoding: 'utf8'});
  let j = null; try { j = JSON.parse(r.stdout); } catch {}
  if (!j?.ok || !JSON.stringify(j.gardenerContext?.unavailable ?? '').includes(op)) fail.push('conduct ' + op + ': ' + (r.stdout || r.stderr).slice(0, 200));
}
// First step of a new user: bootstrap dry-run writes nothing and succeeds.
{
  const fs = require('node:fs');
  const created = !fs.existsSync(path.join(garden, 'AGENTS.md'));
  if (created) fs.writeFileSync(path.join(garden, 'AGENTS.md'), '# Project\n');
  try {
    const r = spawnSync(process.execPath, [cli, 'bootstrap', '--runtimes', 'claude', '--dry-run'], {cwd: garden, encoding: 'utf8'});
    let j = null; try { j = JSON.parse(r.stdout); } catch {}
    if (r.status !== 0 || !j?.ok) fail.push('bootstrap --dry-run: ' + (r.stdout || r.stderr).slice(0, 200));
  } finally { if (created) fs.rmSync(path.join(garden, 'AGENTS.md')); }
}
console.log(JSON.stringify({roles: scrum.roles().length, capabilities: scrum.capabilities().length, files: v.files, fail}, null, 1));
process.exit(fail.length ? 1 : 0);
