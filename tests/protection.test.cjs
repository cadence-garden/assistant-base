'use strict';
// What counts as a protection, and what happens when one is missing or changed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {isProtection, installable} = require('../lib/protection.cjs');

const BASE = path.join(__dirname, '..');
const made = [];
process.on('exit', () => { for (const dir of made) fs.rmSync(dir, {recursive: true, force: true}); });
const project = () => { const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'protection-project-'))); made.push(dir); return dir; };
// The package without one file or with one changed file, and with the toolshed composed on it.
function copy({remove, change}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'protection-')));
  made.push(dir);
  for (const name of ['index.cjs', 'package.json', 'package-manifest.json', 'lib', 'payload', 'toolshed']) fs.cpSync(path.join(BASE, name), path.join(dir, name), {recursive: true});
  if (remove) fs.rmSync(path.join(dir, remove));
  if (change) fs.appendFileSync(path.join(dir, change), 'x');
  return () => require(path.join(dir, 'toolshed'));
}
const refusal = call => { try { call(); } catch (error) { return error.message; } return 'NOT REFUSED'; };
const everything = plant => { const consumer = project(); return {
  roles: () => plant.roles(), tasks: () => plant.capabilities(), conduct: () => plant.resolveConduct({consumer}),
  role: () => plant.resolveRole({consumer, roleId: 'source-reader'}), task: () => plant.resolveContext({consumer, capabilityId: 'source-read'}),
}; };

const CRUD = ['crud-comment', 'crud-instance', 'crud-item-field', 'crud-pull-request'];
for (const id of CRUD) test(`the task ${id} counts as a protection, with its card`, () => {
  for (const file of ['SKILL.md', 'ticket.md']) assert.strictEqual(isProtection(`skills/crud/${id}/${file}`), true, file);
});
test('other instruction texts do not count as a protection', () => {
  for (const file of ['skills/source-reader/source-read/SKILL.md', 'agents/evidence-judge/core.md', 'agents/base-assistant/context-map.json', 'docs/crude-oil.md'])
    assert.strictEqual(isProtection(file), false, file);
});

test('without damage everything loads', () => {
  for (const [name, call] of Object.entries(everything(copy({})()))) assert.doesNotThrow(call, name);
});
// Of each kind one file. The catalog names neither the schema nor the programs.
for (const [file, shown] of [
  ['payload/schemas/publisher-binding.schema.json', 'schemas/publisher-binding.schema.json'],
  ['payload/scripts/lib/publisher-document.cjs', 'scripts/lib/publisher-document.cjs'],
  ['payload/scripts/validate-publication-package.py', 'scripts/validate-publication-package.py'],
  ['toolshed/payload/agents/publisher/core.md', 'agents/publisher/core.md'],
  ...CRUD.map(id => [`toolshed/payload/skills/crud/${id}/SKILL.md`, `skills/crud/${id}/SKILL.md`]),
]) test(`missing ${shown} stops everything, and verify() still answers`, () => {
  const plant = copy({remove: file})();
  for (const [name, call] of Object.entries(everything(plant))) assert.ok(refusal(call).startsWith(`Protection missing: ${shown} of `), `${name}: ${refusal(call)}`);
  assert.ok(plant.verify().problems.some(p => p.path === shown && p.problem === 'missing file' && p.protection === true));
});
test('a changed protection stops whoever loads it, and verify() marks it', () => {
  const plant = copy({change: 'toolshed/payload/skills/crud/crud-pull-request/SKILL.md'})(), consumer = project();
  assert.match(refusal(() => plant.resolveContext({consumer, capabilityId: 'crud-pull-request'})), /integrity mismatch/);
  assert.doesNotThrow(() => plant.resolveRole({consumer, roleId: 'source-reader'}));
  assert.strictEqual(plant.verify().problems.find(p => p.path === 'skills/crud/crud-pull-request/SKILL.md')?.protection, true);
});

test('the way out names a package that can be installed', () => {
  assert.strictEqual(installable('@cadence-garden/assistant-base/toolshed'), '@cadence-garden/assistant-base');
  assert.strictEqual(installable('@made/team'), '@made/team');
  assert.strictEqual(installable('plain'), 'plain');
  const wayOut = / Way out: install @cadence-garden\/assistant-base again$/;
  assert.match(refusal(() => copy({remove: 'toolshed/payload/agents/publisher/core.md'})().roles()), wayOut);
  assert.match(refusal(() => copy({remove: 'toolshed/payload/agents/source-reader/core.md'})().resolveRole({consumer: project(), roleId: 'source-reader'})), wayOut);
});
