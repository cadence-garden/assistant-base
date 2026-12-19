'use strict';
// A role that only named roles may call says so in its catalog entry and on each of its modules.
const test = require('node:test');
const assert = require('node:assert');
const {selectProfile} = require('../lib/context-profile.cjs');
const tools = require('../toolshed');

test('the catalog marks every Instance CRUD module as called only by Publisher, and no other module', () => {
  const {catalog} = selectProfile(tools, {profile: 'contextual'}).contextProfile;
  const crud = catalog.filter(m => m.id.startsWith('instance-crud.'));
  assert.strictEqual(crud.length, 4);
  for (const m of crud) assert.deepStrictEqual(m.callers, ['publisher'], m.id);
  assert.deepStrictEqual(catalog.filter(m => m.callers && !crud.includes(m)), []);
});

test('the role entry and its Skills say it too', () => {
  assert.deepStrictEqual(tools.roles().filter(r => r.callers).map(r => [r.id, r.callers]), [['instance-crud', ['publisher']]]);
  const skills = tools.capabilities().filter(c => c.actor === 'instance-crud');
  assert.strictEqual(skills.length, 4);
  for (const s of skills) assert.match(s.description, /^Called only by Publisher\. /, s.id);
});

test('invalid callers are refused', () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const {createPackage} = require('../lib/resources.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'role-callers-'));
  try {
    fs.cpSync(path.join(__dirname, '..', 'toolshed'), dir, {recursive: true});
    const file = path.join(dir, 'package-manifest.json');
    for (const callers of [[], 'publisher', ['Not An Id'], [1]]) {
      const m = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'toolshed', 'package-manifest.json'), 'utf8'));
      m.roles.find(r => r.id === 'instance-crud').callers = callers;
      fs.writeFileSync(file, JSON.stringify(m));
      assert.throws(() => createPackage({directory: dir, dependencies: [require('..')]}).roles(), /Invalid role callers: instance-crud/, JSON.stringify(callers));
    }
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
});
