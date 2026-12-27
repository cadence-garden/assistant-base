'use strict';
// The repaired behaviour of C38 and U8 stands in context-next.test.cjs.
// Eight rules about the context of a role: C38, U1, U2, U3, U4, U5, U8, U9.
// "good": the plain example of the rule. "as today": the rule is silent, only the program speaks.
// The right answers come from the rules, startup-and-rollout.md and contextual-conduct.md.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {SUBJECT, sum, REV, BASE, TEAM, EXTRA, folder, world, roleOf, mapOf, paths, pinOf, refusal, snapshot} = require('./context-world.cjs');

const same = assert.deepStrictEqual;
const REVISION = /^sha256:[0-9a-f]{64}$/;
const clean = world(); // never changed by a test
const installed = p => { roleOf(p, 'leaf').extends.patterns = 'installed'; };
const pin = (id, revision) => p => { roleOf(p, id).extends.revision = revision; };

const ROOT = ['agents/root/core.md', 'agents/root/map.json', 'agents/root/start.md'];
const MID = ['agents/mid/core.md', 'agents/mid/map.json'];
const LEAF = ['shared/core.md', ...ROOT, ...MID, 'agents/leaf/core.md', 'AGENTS.md'];
const SIBLING = ['shared/core.md', ...ROOT, 'agents/sibling/core.md', 'AGENTS.md'];
const SOLO = ['shared/core.md', 'agents/solo/core.md', 'AGENTS.md'];
const CONDUCT = ['shared/core.md', 'AGENTS.md'];

// What does not depend on the damage still loads, in full.
function othersLoad(w, {sibling = true} = {}) {
  same(paths(w.role('solo')), SOLO);
  same(paths(w.conduct()), CONDUCT);
  if (sibling) same(paths(w.role('sibling')), SIBLING);
}
// The gap names these fields exactly, gives a reason, and the message is the promised one.
function gapIs(refused, fields, reason) {
  same(Object.fromEntries(Object.keys(fields).map(k => [k, refused.gap?.[k]])), fields, refused.message);
  assert.match(String(refused.gap?.reason), reason);
  assert.match(refused.message, /^Base Assistant gap: /);
}

// ---------------------------------------------------------------- C38
const inRoot = id => `agents/root/${id}.md`;
const leafWith = (...contexts) => paths(clean.role('leaf', {contexts}));

test('C38 good: a known operation is accepted and the role itself loads', () => {
  assert.ok(leafWith('cost.resolve').includes('agents/leaf/core.md'));
});
test('C38-1 without an operation only the module for every start loads', () => {
  same(paths(clean.role('leaf')), LEAF);
});
test('C38-2 an operation loads its module and no other', () => {
  same(leafWith('cost.resolve'), ['shared/core.md', ...ROOT, inRoot('cost'), ...MID, 'agents/leaf/core.md', 'AGENTS.md']);
});
test('C38-3 a required module loads before the one that needs it', () => {
  same(leafWith('helper.prepare'), ['shared/core.md', ...ROOT, inRoot('cost'), inRoot('helper'), ...MID, 'agents/leaf/core.md', 'AGENTS.md']);
});
test('C38-4 the ID of a module selects it like its operation', () => {
  same(leafWith('root.helper'), leafWith('helper.prepare'));
});
test('C38-5 the second operation of a module selects it too', () => {
  assert.ok(leafWith('question.send').includes(inRoot('cards')));
});
test('C38-6 an operation of the middle parent loads the module of that parent', () => {
  same(leafWith('review.ask'), ['shared/core.md', ...ROOT, ...MID, 'agents/mid/review.md', 'agents/leaf/core.md', 'AGENTS.md']);
});
test('C38-7 two operations load both modules, a shared requirement once', () => {
  const got = leafWith('cost.resolve', 'helper.prepare');
  same(got.filter(p => p === inRoot('cost')).length, 1);
  same(got.filter(p => p === inRoot('helper')).length, 1);
});
test('C38-8 an operation of the shared conduct loads its module after the required one', () => {
  same(paths(clean.conduct({contexts: ['text.write']})), ['shared/core.md', 'shared/storage.md', 'shared/writing.md', 'AGENTS.md']);
});
test('C38-9 an operation of the role itself loads its own module and the required one', () => {
  const got = leafWith('draft.write').filter(p => p.startsWith('agents/leaf/')).sort();
  same(got, ['agents/leaf/core.md', 'agents/leaf/draft.md', 'agents/leaf/style.md']);
});
test('C38-10 a task loads the modules that its own ID selects, before the text of the task', () => {
  same(paths(clean.task('draft')), ['shared/core.md', ...ROOT, inRoot('cards'), ...MID,
    'agents/leaf/core.md', 'agents/leaf/map.json', 'agents/leaf/style.md', 'agents/leaf/draft.md', 'skills/draft.md', 'AGENTS.md']);
});
test('C38-11 an unknown operation is refused by name', () => {
  assert.match(refusal(() => clean.role('leaf', {contexts: ['no.such']})).message, /^Unknown contextual operation: no\.such$/);
});
test('C38-12 an operation that is almost right is refused', () => {
  for (const almost of ['cost.resolv', 'cost.resolves', 'cost', 'root', 'root.cos'])
    assert.match(refusal(() => clean.role('leaf', {contexts: [almost]})).message, /^Unknown contextual operation: /, almost);
});
test('C38-13 one unknown operation among good ones is refused', () => {
  for (const contexts of [['cost.resolve', 'no.such'], ['no.such', 'cost.resolve']])
    assert.match(refusal(() => clean.role('leaf', {contexts})).message, /^Unknown contextual operation: no\.such$/);
});
test('C38-14 an unknown operation is refused without a role as well', () => {
  assert.match(refusal(() => clean.conduct({contexts: ['no.such']})).message, /^Unknown contextual operation: no\.such$/);
});
test('C38-15 a role without that parent does not know the operation of the parent', () => {
  assert.match(refusal(() => clean.role('solo', {contexts: ['cost.resolve']})).message, /^Unknown contextual operation: cost\.resolve$/);
});
test('C38-16 the module of another role never loads', () => {
  same(paths(clean.role('sibling', {contexts: ['draft.write']})).filter(p => p.startsWith('agents/leaf/')), []);
  same(paths(clean.conduct({contexts: ['draft.write']})), CONDUCT);
});
test('C38-17 a module for senior roles is refused to another role, with module, role and value', () => {
  const refused = refusal(() => clean.role('leaf', {contexts: ['question.answer']}));
  same([refused.code, refused.gap?.module, refused.gap?.role, refused.gap?.resolved], ['unknown-module', 'root.senior', 'leaf', null]);
  assert.match(refused.message, /^unknown-module: root\.senior /);
});
test('C38-18 a senior role gets the module, also when the parent says senior', () => {
  for (const id of ['leaf', 'mid']) {
    const got = paths(world(p => { roleOf(p, id).mindset = 'senior'; }).role('leaf', {contexts: ['question.answer']}));
    same(got.slice(4, 6), [inRoot('cards'), inRoot('senior')], id);
  }
});
test('C38-19 the own value of a role goes before the value of its parent', () => {
  const w = world(p => { roleOf(p, 'mid').mindset = 'senior'; roleOf(p, 'leaf').mindset = 'leaf'; });
  same(refusal(() => w.role('leaf', {contexts: ['question.answer']})).code, 'unknown-module');
});
test('C38-20 a requirement that is in no map is refused, the role that does not use the map loads', () => {
  const w = world(p => { mapOf(p, 'root').modules[3].requires = ['root.nowhere']; });
  const refused = refusal(() => w.role('leaf', {contexts: ['helper.prepare']}));
  gapIs(refused, {role: 'root', owner: BASE, path: 'agents/root/map.json'}, /root\.nowhere/);
  othersLoad(w, {sibling: false});
});
test('C38-21 the answer lists the modules that were selected', () => {
  const got = clean.role('leaf', {contexts: ['helper.prepare', 'review.ask', 'text.write']});
  same(got.inheritance.chain.map(l => [l.id, l.selected]), [['root', ['root.start', 'root.cost', 'root.helper']], ['mid', ['mid.review']]]);
  same(got.contextProfile.selected, ['storage', 'writing']);
});

test('C38-22 a task with an operation from the own map of its actor loads that module once, and everything of the plain call stays', () => {
  const w = world(p => { p.team.manifest.capabilities[1].actor = 'mid'; });
  const plain = paths(w.task('count')), got = paths(w.task('count', {contexts: ['review.ask']}));
  same(['agents/mid/core.md', 'skills/count.md', 'agents/mid/review.md'].map(f => plain.filter(p => p === f).length), [1, 1, 0]);
  same(got.filter(p => p === 'agents/mid/review.md').length, 1);
  same(plain.filter(p => got.filter(g => g === p).length !== 1), []);
});

// ---------------------------------------------------------------- U1
test('U1 good: a derived role loads with its own core', () => {
  assert.ok(paths(clean.role('leaf')).includes('agents/leaf/core.md'));
});
test('U1-1 shared core, parents from the root down, role and project stand in this order', () => {
  same(paths(clean.role('leaf')), LEAF);
  same(clean.role('leaf').resources.map(r => r.layer), ['baseline', 'base', 'base', 'base', 'parent', 'parent', 'role', 'project']);
});
test('U1-2 the chain is named from the root to the nearest parent, each with its owner', () => {
  same(clean.role('leaf').inheritance.chain.map(l => [l.id, l.owner]), [['root', BASE], ['mid', TEAM]]);
});
test('U1-3 a role with one parent has only that parent', () => {
  same(paths(clean.role('sibling')), SIBLING);
});
test('U1-4 a role without a parent has no chain', () => {
  const got = clean.role('solo');
  same(paths(got), SOLO);
  same(got.inheritance, undefined);
});
test('U1-5 the additions of the project stand last, after every package file', () => {
  const got = clean.task('draft', {projectAdditions: [{path: 'notes/house-style.md'}]});
  same(paths(got).slice(-2), ['AGENTS.md', 'notes/house-style.md']);
});
test('U1-6 an addition for this role loads, one for another role or operation does not', () => {
  const add = one => paths(clean.role('leaf', {projectAdditions: [{path: 'notes/house-style.md', ...one}], contexts: ['cost.resolve']})).includes('notes/house-style.md');
  same([add({roleId: 'leaf'}), add({roleId: 'mid'}), add({contexts: ['cost.resolve']}), add({contexts: ['text.write']}), add({roleId: 'leaf', contexts: ['text.write']})],
    [true, false, true, false, false]);
});
test('U1-7 the project copy of a package file loads last, next to the package file', () => {
  const got = world(p => { p.project['agents/leaf/core.md'] = 'Local rules.\n'; }).role('leaf');
  same(got.resources.filter(r => r.path === 'agents/leaf/core.md').map(r => r.layer), ['role', 'project']);
  same(got.resources.at(-1).path, 'agents/leaf/core.md');
});
test('U1-8 no file of one owner stands twice', () => {
  const keys = clean.task('draft', {contexts: ['cost.resolve', 'request.receive', 'draft.write', 'role.start']}).resources.map(r => r.owner + ':' + r.path);
  same(keys, [...new Set(keys)]);
});
test('U1-9 the same call gives the same answer, also after a new start', () => {
  const plant = clean.open(), ask = p => p.resolveRole({consumer: clean.project, roleId: 'leaf', contexts: ['cost.resolve']});
  same(ask(plant), ask(plant));
  same(ask(plant), ask(clean.open()));
});
test('U1-10 a task with its own parent gets it when its actor has none', () => {
  const w = world(p => { p.team.manifest.capabilities[1].extends = {id: 'root', revision: REV.root}; });
  same(paths(w.task('count')), ['shared/core.md', ...ROOT, inRoot('cards'), 'skills/count.md', 'agents/solo/core.md', 'AGENTS.md']);
});
test('U1-11 the root role itself loads its own core, map and first module', () => {
  same(paths(clean.role('root')).sort(), ['shared/core.md', ...ROOT, 'AGENTS.md'].sort());
});
test('U1 as today: a parent is found by its former name, the answer has the present one', () => {
  const w = world(p => { roleOf(p, 'mid').aliases = ['middle']; roleOf(p, 'leaf').extends.id = 'middle'; });
  same(w.role('leaf').inheritance.chain.map(l => l.id), ['root', 'mid']);
});

// ---------------------------------------------------------------- U2
const withPatterns = (change = () => {}) => world(p => { installed(p); change(p); });
const PATTERNS = ['patterns/ask.md', 'house/house.md'];

test('U2 good: a role that asks for the Patterns loads when the versions fit', () => {
  assert.ok(paths(withPatterns().role('leaf')).includes('agents/leaf/core.md'));
});
test('U2-1 the public and the additional Patterns load, each with its owner', () => {
  const got = withPatterns().role('leaf').resources.filter(r => PATTERNS.includes(r.path));
  same(got.map(r => [r.path, r.owner, r.layer]), [['patterns/ask.md', BASE, 'patterns'], ['house/house.md', EXTRA, 'patterns']]);
});
test('U2-2 another public version is refused with both versions', () => {
  for (const version of ['1.0.1', '0.9.9', '1.0.0-rc.1', '1.0']) {
    const w = withPatterns(p => { p.patterns.public.version = version; });
    gapIs(refusal(() => w.role('leaf')), {role: 'leaf', owner: BASE, declared: '1.0.0', installed: version}, /version/);
    othersLoad(w);
  }
});
test('U2-3 another version of the additional Patterns is refused with both versions', () => {
  const w = withPatterns(p => { p.patterns.internal.version = '3.1.1'; });
  gapIs(refusal(() => w.role('leaf')), {role: 'leaf', owner: EXTRA, declared: '3.1.0', installed: '3.1.1'}, /version/);
  othersLoad(w);
});
test('U2-4 without the additional layer the public Patterns load alone', () => {
  same(paths(withPatterns(p => { p.patterns.internal = null; }).role('leaf')).filter(p => PATTERNS.includes(p)), ['patterns/ask.md']);
});
test('U2-5 without any Patterns the role that asks for them is refused, others load', () => {
  const w = withPatterns(p => { p.patterns = null; });
  gapIs(refusal(() => w.role('leaf')), {role: 'leaf'}, /patterns/);
  othersLoad(w);
});
test('U2-6 without the public layer the additional one alone is not enough', () => {
  const w = withPatterns(p => { p.patterns.public = null; });
  gapIs(refusal(() => w.role('leaf')), {role: 'leaf', owner: BASE, declared: '1.0.0', installed: null}, /version/);
});
test('U2-7 a changed Patterns file is refused with owner and path', () => {
  for (const [key, file, owner] of [['base', 'patterns/ask.md', BASE], ['extra', 'house/house.md', EXTRA]]) {
    const w = withPatterns();
    w.spoil(key, file);
    gapIs(refusal(() => w.role('leaf')), {owner, path: file}, /integrity/);
    othersLoad(w);
  }
});
test('U2-8 a Patterns file of a package that is not installed is refused', () => {
  const w = withPatterns(p => { mapOf(p, 'root').layer.patterns[0].owner = '@made/other'; });
  gapIs(refusal(() => w.role('leaf')), {owner: '@made/other', path: 'patterns/ask.md'}, /owner/);
});
test('U2-9 the answer states the pinned and the installed version', () => {
  same(withPatterns().role('leaf').inheritance.chain[0].patterns.map(p => [p.owner, p.version, p.installed]), [[BASE, '1.0.0', '1.0.0'], [EXTRA, '3.1.0', '3.1.0']]);
});
test('U2 as today: a role that does not ask for the Patterns loads none and is not stopped by their version', () => {
  const got = world(p => { p.patterns.public.version = '1.0.1'; }).role('leaf');
  same(paths(got), LEAF);
  same(got.inheritance.chain[0].patterns[0].installed, '1.0.1');
});
test('U2 as today: a layer that the composition marks as skipped is refused with its reason', () => {
  const w = withPatterns(p => { p.patterns.skipped = {name: EXTRA, version: '4.0.0', reason: 'too new'}; });
  const refused = refusal(() => w.role('leaf'));
  gapIs(refused, {role: 'leaf'}, /incompatible/);
  assert.match(refused.message, /@made\/extra@4\.0\.0.*too new/);
});

// ---------------------------------------------------------------- U3
const everything = w => w.task('draft', {contexts: ['helper.prepare', 'review.ask', 'text.write']});
const packageFiles = answer => answer.resources.filter(r => r.layer !== 'project');
const onDisk = (w, r) => w.place({[BASE]: 'base', [TEAM]: 'team', [EXTRA]: 'extra'}[r.owner], r.path);

test('U3 good: every package file in the answer has a path and an owner', () => {
  const got = packageFiles(everything(withPatterns()));
  same(got.length, 19);
  same(got.filter(r => !r.path || !r.owner), []);
});
test('U3-1 every package file has the SHA-256 of its bytes as revision', () => {
  const w = withPatterns(), got = packageFiles(everything(w));
  same(got.map(r => [r.path, r.revision]), got.map(r => [r.path, sum(fs.readFileSync(onDisk(w, r)))]));
});
test('U3-2 the same holds for the conduct without a role', () => {
  same(packageFiles(clean.conduct()).map(r => [r.owner, r.path, r.revision]), [[BASE, 'shared/core.md', sum(fs.readFileSync(clean.place('base', 'shared/core.md')))]]);
});
test('U3-3 the owner is the package that ships the file', () => {
  const got = Object.fromEntries(packageFiles(everything(withPatterns())).map(r => [r.path, r.owner]));
  same([got['shared/core.md'], got['agents/root/start.md'], got['agents/mid/review.md'], got['skills/draft.md'], got['house/house.md']], [BASE, BASE, TEAM, TEAM, EXTRA]);
});
test('U3-4 the core of each parent carries the revision of its definition', () => {
  const got = Object.fromEntries(clean.role('leaf').resources.map(r => [r.path, r.definition?.revision]));
  same([got['agents/root/core.md'], got['agents/mid/core.md']], [REV.root, REV.mid]);
});
test('U3-5 another text gives another revision, for this file only', () => {
  const at = w => Object.fromEntries(packageFiles(w.role('leaf')).map(r => [r.path, r.revision]));
  const other = world(p => { p.team.files = p.team.files.filter(f => f !== 'agents/leaf/core.md'); p.team.maps['agents/leaf/core.md'] = 'another text'; });
  const a = at(clean), b = at(other);
  same(Object.keys(a).filter(k => a[k] !== b[k]), ['agents/leaf/core.md']);
});
test('U3-6 loading writes nothing into the project or a package', () => {
  const w = withPatterns(), before = snapshot(w.root), got = everything(w);
  same(snapshot(w.root), before);
  same([got.writes, got.activated], [[], false]);
});

// ---------------------------------------------------------------- U4
test('U4 good: a role with the pin of the present revision loads', () => {
  same(paths(clean.role('leaf')), LEAF);
});
test('U4-1 the answer states for each parent which revision was declared', () => {
  const got = clean.role('leaf');
  same([pinOf(got, 'root')?.declared, pinOf(got, 'mid')?.declared], [REV.root, REV.mid]);
});
test('U4-2 a role without a pin is refused by name', () => {
  const w = world(p => { delete roleOf(p, 'leaf').extends.revision; });
  assert.match(refusal(() => w.role('leaf')).message, /extends.*\bleaf\b/);
});
test('U4-3 a pin that is no exact revision is refused by name', () => {
  for (const wrong of [null, '', '1.0.0', 'latest', 'sha256:', REV.mid.slice(7), REV.mid.slice(0, -1), REV.mid + 'd', REV.mid.toUpperCase(), ' ' + REV.mid, [REV.mid]])
    assert.match(refusal(() => world(pin('leaf', wrong)).role('leaf')).message, /^Invalid extends declaration: leaf$/, JSON.stringify(wrong));
});
test('U4-4 a pin without the name of the parent is refused', () => {
  const w = world(p => { delete roleOf(p, 'leaf').extends.id; });
  assert.match(refusal(() => w.role('leaf')).message, /^Invalid extends declaration: leaf$/);
});
test('U4-5 the parent in the middle needs a pin as well', () => {
  const w = world(p => { delete roleOf(p, 'mid').extends.revision; });
  assert.match(refusal(() => w.role('leaf')).message, /^Invalid extends declaration: mid$/);
});
test('U4-6 a task with its own parent needs a pin as well', () => {
  const w = world(p => { p.team.manifest.capabilities[1].extends = {id: 'root'}; });
  assert.match(refusal(() => w.task('count')).message, /^Invalid extends declaration: count$/);
  same(paths(w.role('leaf')), LEAF);
});
test('U4 as today: an unknown field beside the pin is refused', () => {
  const w = world(p => { roleOf(p, 'leaf').extends.version = '1.0.0'; });
  assert.match(refusal(() => w.role('leaf')).message, /^Invalid extends declaration: leaf$/);
});

// ---------------------------------------------------------------- U5
test('U5 good: a pin equal to the present revision is reported as current', () => {
  same([pinOf(clean.role('leaf'), 'mid'), pinOf(clean.role('leaf'), 'root')?.status], [{declared: REV.mid, current: REV.mid, status: 'current'}, 'current']);
});
test('U5-1 a recorded earlier pin loads everything and is reported as older', () => {
  const got = world(pin('leaf', REV.midOld)).role('leaf');
  same(paths(got), LEAF);
  same(pinOf(got, 'mid'), {declared: REV.midOld, current: REV.mid, status: 'older'});
});
test('U5-2 every recorded earlier revision counts, not only the last', () => {
  for (const revision of [REV.rootOld, REV.rootOldest])
    same(pinOf(world(pin('sibling', revision)).role('sibling'), 'root'), {declared: revision, current: REV.root, status: 'older'});
});
test('U5-3 an older pin of the parent is reported there, the pin of the role stays current', () => {
  const got = world(pin('mid', REV.rootOld)).role('leaf');
  same([pinOf(got, 'root')?.status, pinOf(got, 'mid')?.status], ['older', 'current']);
});
test('U5-4 the core of the parent carries the same report', () => {
  const got = world(pin('leaf', REV.midOld)).role('leaf');
  same(got.resources.find(r => r.path === 'agents/mid/core.md')?.pin, {declared: REV.midOld, current: REV.mid, status: 'older'});
});
test('U5-5 a revision recorded for another role does not count', () => {
  for (const [id, revision] of [['leaf', REV.rootOld], ['leaf', REV.root], ['mid', REV.midOld]])
    assert.match(refusal(() => world(pin(id, revision)).role('leaf')).message, new RegExp(`^Base Assistant gap: ${id} pins `));
});
test('U5-6 a pin that differs in one sign from a recorded one is unknown', () => {
  const almost = REV.midOld.slice(0, -1) + 'f';
  gapIs(refusal(() => world(pin('leaf', almost)).role('leaf')), {role: 'leaf', parent: 'mid', declared: almost}, /revision/);
});
test('U5 as today: under an older pin the present text loads, with its present checksum', () => {
  const w = world(pin('leaf', REV.midOld)), core = w.role('leaf').resources.find(r => r.path === 'agents/mid/core.md');
  same(core?.revision, sum(fs.readFileSync(w.place('team', 'agents/mid/core.md'))));
  same(core?.definition?.revision, REV.mid);
});

// ---------------------------------------------------------------- U8
test('U8 good: undamaged packages verify and every role and task loads', () => {
  const plant = clean.open();
  same(plant.verify().valid, true);
  same(plant.roles().map(r => refusal(() => plant.resolveRole({consumer: clean.project, roleId: r.id})).gap), [null, null, null, null, null]);
  same(paths(clean.role('leaf')), LEAF);
  othersLoad(clean);
});
test('U8-1 a changed file of the parent stops the role, others load', () => {
  for (const [key, file, sibling] of [['team', 'agents/mid/core.md', true], ['team', 'agents/mid/map.json', true], ['base', 'agents/root/core.md', false], ['base', 'agents/root/map.json', false], ['base', 'agents/root/start.md', false]]) {
    const w = world();
    w.spoil(key, file);
    assert.match(refusal(() => w.role('leaf')).message, /^Base Assistant gap: .*integrity/, file);
    othersLoad(w, {sibling});
  }
});
test('U8-2 a changed own file stops the role or its task, others load', () => {
  const core = world(), skill = world(), module = world();
  core.spoil('team', 'agents/leaf/core.md');
  assert.match(refusal(() => core.role('leaf')).message, /integrity.*agents\/leaf\/core\.md/);
  othersLoad(core);
  skill.spoil('team', 'skills/draft.md');
  assert.match(refusal(() => skill.task('draft')).message, /integrity.*skills\/draft\.md/);
  same(paths(skill.role('leaf')), LEAF);
  module.spoil('team', 'agents/leaf/style.md');
  assert.match(refusal(() => module.task('draft')).message, /integrity.*agents\/leaf\/style\.md/);
  othersLoad(module);
});
test('U8-3 a changed module stops only the operation that needs it', () => {
  const w = world();
  w.spoil('base', 'agents/root/cost.md');
  same(paths(w.role('leaf')), LEAF);
  assert.ok(paths(w.role('leaf', {contexts: ['question.send']})).includes(inRoot('cards')));
  for (const operation of ['cost.resolve', 'helper.prepare'])
    gapIs(refusal(() => w.role('leaf', {contexts: [operation]})), {role: 'root', owner: BASE, path: inRoot('cost')}, /integrity/);
});
test('U8-4 a changed module of the shared conduct stops only its operation', () => {
  const w = world();
  w.spoil('base', 'shared/storage.md');
  assert.match(refusal(() => w.conduct({contexts: ['text.write']})).message, /integrity.*shared\/storage\.md/);
  othersLoad(w);
});
test('U8-5 a changed shared core stops everything that starts with it', () => {
  const w = world();
  w.spoil('base', 'shared/core.md');
  for (const call of [() => w.conduct(), () => w.role('leaf'), () => w.role('solo')])
    assert.match(refusal(call).message, /integrity.*shared\/core\.md/);
});
test('U8-6 a missing module of the parent stops the operation that needs it, others load', () => {
  const w = world();
  w.remove('base', 'agents/root/cost.md');
  gapIs(refusal(() => w.role('leaf', {contexts: ['cost.resolve']})), {role: 'root', owner: BASE}, /cost\.md/);
  othersLoad(w, {sibling: false});
});
test('U8-7 a missing text of a task stops the task, roles load', () => {
  const w = world();
  w.remove('team', 'skills/draft.md');
  assert.match(refusal(() => w.task('draft')).message, /draft\.md/);
  same(paths(w.role('leaf')), LEAF);
  othersLoad(w);
});
test('U8-8 a parent that is not installed stops the role, others load', () => {
  const w = world(p => { roleOf(p, 'leaf').extends.id = 'gone'; });
  gapIs(refusal(() => w.role('leaf')), {role: 'leaf', parent: 'gone'}, /missing parent/);
  same(paths(w.role('mid')), ['shared/core.md', ...ROOT, 'agents/mid/core.md', 'AGENTS.md']);
  othersLoad(w);
});
test('U8-9 a missing parent higher up stops every role below it', () => {
  const w = world(p => { roleOf(p, 'mid').extends.id = 'gone'; });
  for (const id of ['leaf', 'mid']) gapIs(refusal(() => w.role(id)), {role: 'mid', parent: 'gone'}, /missing parent/);
  othersLoad(w);
});
test('U8-10 a parent without a context map stops the role, others load', () => {
  const w = world(p => { delete roleOf(p, 'mid').contextMap; });
  gapIs(refusal(() => w.role('leaf')), {role: 'mid'}, /missing context map/);
  othersLoad(w);
});
test('U8-11 a cycle of two parents stops both roles, others load', () => {
  const w = world(p => { roleOf(p, 'mid').extends = {id: 'leaf', revision: REV.mid}; });
  for (const id of ['leaf', 'mid']) assert.match(refusal(() => w.role(id)).message, /^Base Assistant gap: .*cycle/, id);
  othersLoad(w);
});
test('U8-12 a role that is its own parent is a cycle', () => {
  const w = world(p => { roleOf(p, 'mid').extends = {id: 'mid', revision: REV.mid}; });
  for (const id of ['leaf', 'mid']) assert.match(refusal(() => w.role(id)).message, /^Base Assistant gap: .*cycle/, id);
  othersLoad(w);
});
test('U8-13 a cycle that starts above the role is found', () => {
  const w = world(p => {
    p.team.manifest.roles.push({id: 'top', entry: 'agents/solo/core.md', context: [], delegation: [], extends: {id: 'mid', revision: REV.mid}});
    roleOf(p, 'mid').extends = {id: 'top', revision: REV.mid};
  });
  assert.match(refusal(() => w.role('leaf')).message, /^Base Assistant gap: .*cycle/);
  othersLoad(w);
});
test('U8-14 an unknown pin stops the role, others load', () => {
  const w = world(pin('leaf', REV.unknown));
  gapIs(refusal(() => w.role('leaf')), {role: 'leaf', parent: 'mid', declared: REV.unknown, current: REV.mid}, /revision/);
  same(paths(w.role('mid')), ['shared/core.md', ...ROOT, 'agents/mid/core.md', 'AGENTS.md']);
  othersLoad(w);
});
test('U8-15 an unknown pin of the parent stops the role below it, others load', () => {
  const w = world(pin('mid', REV.unknown));
  gapIs(refusal(() => w.role('leaf')), {role: 'mid', parent: 'root', declared: REV.unknown, current: REV.root}, /revision/);
  othersLoad(w);
});
test('U8-16 two different roles with one name are refused, never one of them chosen', () => {
  const w = world(p => {
    p.base.files.push('agents/other/core.md');
    p.base.manifest.roles.push({id: 'mid', entry: 'agents/other/core.md', context: [], delegation: []});
  });
  assert.match(refusal(() => w.role('leaf')).message, /^(?!NOT REFUSED).*\bmid\b/);
  // Each of the two would load alone; only their conflict can stop the call.
  const pins = world(p => { p.team.manifest.roles.push({...structuredClone(roleOf(p, 'mid')), extends: {id: 'root', revision: REV.rootOld}}); });
  assert.match(refusal(() => pins.role('leaf')).message, /^(?!NOT REFUSED).*\bmid\b/);
});
test('U8-17 modules that need each other are refused, others load', () => {
  for (const [index, needs] of [[2, 'root.helper'], [2, 'root.cost']]) {
    const w = world(p => { mapOf(p, 'root').modules[index].requires = [needs]; });
    gapIs(refusal(() => w.role('leaf')), {role: 'root', owner: BASE, path: 'agents/root/map.json'}, /Cyclic/);
    othersLoad(w, {sibling: false});
  }
});
test('U8-18 two modules with one common requirement are no cycle', () => {
  const w = world(p => { mapOf(p, 'root').modules[1].requires = ['root.cost']; });
  same(paths(w.role('leaf', {contexts: ['helper.prepare', 'question.send']})).slice(4, 7), [inRoot('cost'), inRoot('helper'), inRoot('cards')]);
});
test('U8-19 a missing required addition of the project stops the call, in another scope it does not', () => {
  const none = more => [{path: 'notes/none.md', required: true, ...more}];
  assert.match(refusal(() => clean.role('leaf', {projectAdditions: none({})})).message, /^Missing required project addition: notes\/none\.md$/);
  same(paths(clean.role('leaf', {projectAdditions: none({roleId: 'sibling'})})), LEAF);
  same(paths(clean.role('leaf', {projectAdditions: [{path: 'notes/none.md'}]})), LEAF);
});
test('U8-20 a file that is right again loads again', () => {
  const w = world(), file = w.place('team', 'agents/mid/core.md'), text = fs.readFileSync(file);
  w.spoil('team', 'agents/mid/core.md');
  const plant = w.open(), ask = () => plant.resolveRole({consumer: w.project, roleId: 'leaf'});
  assert.match(refusal(ask).message, /integrity/);
  fs.writeFileSync(file, text);
  same(paths(ask()), LEAF);
});
test('U8-21 a file that changes after the first call is noticed at the next', () => {
  const w = world(), plant = w.open(), ask = () => plant.resolveRole({consumer: w.project, roleId: 'leaf'});
  same(paths(ask()), LEAF);
  w.spoil('team', 'agents/leaf/core.md');
  assert.match(refusal(ask).message, /integrity/);
});
test('U8-22 the check of the packages names each changed, missing and additional file with its owner', () => {
  const w = world();
  w.spoil('base', 'agents/root/cost.md');
  w.remove('team', 'agents/mid/review.md');
  fs.writeFileSync(w.place('extra', 'house/more.md'), 'more');
  const got = w.open().verify();
  same(got.valid, false);
  same(got.problems.map(p => [p.owner, p.path, p.problem]).sort(), [
    [BASE, 'agents/root/cost.md', 'content changed'], [EXTRA, 'house/more.md', 'unexpected file'], [TEAM, 'agents/mid/review.md', 'missing file']]);
});

// ---------------------------------------------------------------- U9
test('U9 good: when nothing is missing, no gap is named', () => {
  for (const call of [() => clean.role('leaf'), () => clean.task('draft'), () => clean.conduct()]) same(refusal(call).gap, null);
  same(paths(clean.role('leaf')), LEAF);
});
test('U9-1 a missing parent: the role that names it, the parent and the reason', () => {
  const refused = refusal(() => world(p => { roleOf(p, 'leaf').extends.id = 'gone'; }).role('leaf'));
  same(refused.gap, {role: 'leaf', parent: 'gone', reason: 'missing parent'});
  assert.match(refused.message, /\bleaf\b.*\bgone\b/);
});
test('U9-2 a cycle: the role that closes it, the parent and the reason', () => {
  const refused = refusal(() => world(p => { roleOf(p, 'mid').extends = {id: 'leaf', revision: REV.mid}; }).role('mid'));
  same(refused.gap, {role: 'mid', parent: 'leaf', reason: 'cycle'}, refused.message);
});
test('U9-3 an unknown pin: role, parent, both revisions and the reason', () => {
  const refused = refusal(() => world(pin('leaf', REV.unknown)).role('leaf'));
  same(refused.gap, {role: 'leaf', parent: 'mid', declared: REV.unknown, current: REV.mid, reason: 'unavailable revision'});
  for (const word of ['leaf', 'mid', REV.unknown, REV.mid]) assert.ok(refused.message.includes(word), word);
});
test('U9-4 a changed file: role, owner, path and the reason', () => {
  for (const [key, file, role, owner] of [['team', 'agents/mid/core.md', 'mid', TEAM], ['team', 'agents/mid/map.json', 'mid', TEAM], ['base', 'agents/root/start.md', 'root', BASE]]) {
    const w = world();
    w.spoil(key, file);
    const refused = refusal(() => w.role('leaf'));
    gapIs(refused, {role, owner, path: file}, /integrity/);
    assert.ok(refused.message.includes(`${owner}:${file}`), refused.message);
  }
});
test('U9-5 a parent without a map: role and reason', () => {
  same(refusal(() => world(p => { delete roleOf(p, 'mid').contextMap; }).role('leaf')).gap, {role: 'mid', reason: 'missing context map'});
});
test('U9-6 nothing is written and nothing is handed over before the gap is closed', () => {
  const w = world(pin('leaf', REV.unknown));
  w.spoil('base', 'agents/root/cost.md');
  const before = snapshot(w.root);
  for (const call of [() => w.role('leaf'), () => w.task('draft'), () => w.role('sibling', {contexts: ['cost.resolve']})]) assert.match(refusal(call).message, /^Base Assistant gap: /);
  same(snapshot(w.root), before);
});
test('U9-7 an unknown role and an unknown task are refused by name', () => {
  assert.match(refusal(() => clean.role('laef')).message, /^Unknown role: laef$/);
  assert.match(refusal(() => clean.task('darft')).message, /^Unknown capability: darft$/);
});

// ---------------------------------------------------------------- the real package
const real = () => ({tools: require(path.join(SUBJECT, 'toolshed')), consumer: folder('context-real-')});
const REAL_CORE = 'agents/base-assistant/core.md';

test('U1 real: every tool role loads shared core, Base Assistant and its own core, in this order', () => {
  const {tools, consumer} = real();
  same(tools.roles().filter(r => !r.abstract).length, 5);
  for (const role of tools.roles().filter(r => !r.abstract)) {
    const got = paths(tools.resolveRole({consumer, roleId: role.id}));
    same(got.filter(p => ['instructions/assistant-core.md', REAL_CORE, role.entry].includes(p)), ['instructions/assistant-core.md', REAL_CORE, role.entry], role.id);
  }
});
test('U3 real: every loaded file of every tool role has the checksum of its bytes', () => {
  const {tools, consumer} = real();
  for (const role of tools.roles()) for (const r of tools.resolveRole({consumer, roleId: role.id}).resources)
    same([r.path, !!r.owner, r.revision], [r.path, true, sum(fs.readFileSync(r.absolute))]);
});
test('U4 real: every tool role pins a revision that the Base Assistant records, and the answer says which', () => {
  const {tools, consumer} = real();
  const {layer} = JSON.parse(fs.readFileSync(tools.resource('agents/base-assistant/context-map.json'), 'utf8'));
  for (const role of tools.roles().filter(r => !r.abstract)) {
    assert.match(String(role.extends?.revision), REVISION, role.id);
    const wanted = role.extends.revision === layer.definition.revision ? 'current' : layer.priorRevisions.some(p => p.revision === role.extends.revision) ? 'older' : 'unknown';
    same(pinOf(tools.resolveRole({consumer, roleId: role.id}), 'base-assistant'), {declared: role.extends.revision, current: layer.definition.revision, status: wanted}, role.id);
  }
});
test('U2 real: the tool roles load the Patterns pinned by the Base Assistant', () => {
  const {tools, consumer} = real();
  const {layer} = JSON.parse(fs.readFileSync(tools.resource('agents/base-assistant/context-map.json'), 'utf8'));
  const wanted = layer.patterns.flatMap(p => p.resources);
  assert.ok(wanted.length > 0);
  same(tools.resolveRole({consumer, roleId: 'publisher'}).resources.filter(r => r.layer === 'patterns').map(r => r.path), wanted);
});
test('C38 real: the Publisher gets the module of its operation and none of another role', () => {
  const {tools, consumer} = real();
  const got = paths(tools.resolveRole({consumer, roleId: 'publisher', contexts: ['publication-draft', 'compute.resolve']})).filter(p => p.includes('/modules/'));
  same(got.sort(), ['agents/base-assistant/modules/compute.md', 'agents/base-assistant/modules/startup-and-rollout.md', 'agents/publisher/modules/publication-draft.md']);
  same(paths(tools.resolveRole({consumer, roleId: 'publisher', contexts: ['source-read']})).filter(p => p.includes('source-reader')), []);
});
