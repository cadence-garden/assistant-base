'use strict';
// The context of a role AFTER the repairs that were decided on 2026-12-26; on Assistant Base 0.1.23 many of these are red.
//   node --test context-next.test.cjs   tests the package this file lies in; SUBJECT=<folder of an Assistant Base> names another one
// They replace two "as today" tests of context-rules.test.cjs: C38 (own map of a parent role) and U8 (different parents).
// Written from the rules C38, U1, U4, U5, U8, U9 and the Gardener's answers; Y1 to Y6 follow cases of the Base line (N7 to N12).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const {SUBJECT, BASE, TEAM, REV, world, roleOf, mapOf, paths, refusal} = require('./context-world.cjs');
if (!fs.existsSync(path.join(SUBJECT, 'lib', 'resources.cjs')))
  throw Error(`THE PACKAGE UNDER TEST WAS NOT FOUND: "${SUBJECT}" has no lib/resources.cjs. Nothing was tested.`);

const same = assert.deepStrictEqual;
const ROOT = ['agents/root/core.md', 'agents/root/map.json', 'agents/root/start.md'];
const MID = ['shared/core.md', ...ROOT, 'agents/mid/core.md', 'AGENTS.md'];
const SOLO = ['shared/core.md', 'agents/solo/core.md', 'AGENTS.md'];
const PATTERNS = ['patterns/ask.md', 'house/house.md'];
const chain = answer => answer.inheritance?.chain.map(l => l.id);
const has = (answer, file) => paths(answer).filter(p => p === file).length;
const module_ = (id, trigger, requires = [], more = {}) => ({id, triggers: [trigger], resources: [`agents/${id.replace('.', '/')}.md`], requires, ...more});

// mid gets a second module that needs the first one, and one for senior roles. solo gets a map and has no parent.
const rich = (change = () => {}) => world(p => {
  p.team.files.push('agents/mid/close.md', 'agents/mid/judge.md', 'agents/solo/count.md');
  mapOf(p, 'mid').modules.push(module_('mid.close', 'review.close', ['mid.review']), module_('mid.judge', 'review.judge', [], {when: {roleTrait: 'mindset:senior'}}));
  p.team.maps['agents/solo/map.json'] = {version: 1, core: ['agents/solo/core.md'], modules: [module_('solo.count', 'count.now')], budget: {maxCoreBytes: 4096, maxCoreResources: 1}};
  roleOf(p, 'solo').contextMap = 'agents/solo/map.json';
  change(p);
});
const askPatterns = id => p => { roleOf(p, id).extends.patterns = 'installed'; };

// ---------------------------------------------------------------- the operations of the own map
test('O0 good: a role with a map of its own loads with its core', () => {
  same(has(rich().role('mid'), 'agents/mid/core.md'), 1);
});
test('O1 a role asked for by itself loads exactly as today when no operation is asked', () => {
  const got = rich().role('mid');
  same([paths(got), chain(got), got.resources.map(r => r.layer)], [MID, ['root'], ['baseline', 'base', 'base', 'base', 'role', 'project']]);
});
test('O2 an operation of the own map loads its module, and everything of the plain call stays', () => {
  const got = paths(rich().role('mid', {contexts: ['review.ask']}));
  same(got.filter(p => p === 'agents/mid/review.md').length, 1);
  same(MID.filter(p => !got.includes(p)), []);
  same(got.filter(p => ['agents/mid/close.md', 'agents/mid/judge.md'].includes(p)), []);
});
test('O3 the module needed by the operation loads first', () => {
  const got = paths(rich().role('mid', {contexts: ['review.close']}));
  same(got.filter(p => p.startsWith('agents/mid/') && !p.endsWith('core.md') && !p.endsWith('map.json')), ['agents/mid/review.md', 'agents/mid/close.md']);
});
test('O4 the ID of the module selects it like its operation', () => {
  same(has(rich().role('mid', {contexts: ['mid.review']}), 'agents/mid/review.md'), 1);
});
test('O5 an operation of the parent and one of the own map load both modules', () => {
  const got = paths(rich().role('mid', {contexts: ['helper.prepare', 'review.ask']}));
  same(['agents/root/cost.md', 'agents/root/helper.md', 'agents/mid/review.md'].map(f => got.filter(p => p === f).length), [1, 1, 1]);
});
test('O6 an operation of the parent alone answers as today', () => {
  same(paths(rich().role('mid', {contexts: ['cost.resolve']})), ['shared/core.md', ...ROOT, 'agents/root/cost.md', 'agents/mid/core.md', 'AGENTS.md']);
});
test('O7 a role with a map and without a parent loads its module, and as today without an operation', () => {
  const w = rich(), plain = w.role('solo');
  same([paths(plain), plain.inheritance], [SOLO, undefined]);
  same(has(w.role('solo', {contexts: ['count.now']}), 'agents/solo/count.md'), 1);
});
test('O8 with `patterns: installed` the plain call loads as today, Patterns included', () => {
  same(paths(rich(askPatterns('mid')).role('mid')), ['shared/core.md', ...ROOT, ...PATTERNS, 'agents/mid/core.md', 'AGENTS.md']);
});
test('O9 with `patterns: installed` the operation of the own map does not cost the Patterns', () => {
  const got = paths(rich(askPatterns('mid')).role('mid', {contexts: ['review.ask']}));
  same([...PATTERNS, 'agents/mid/review.md'].filter(p => !got.includes(p)), []);
});
test('O10 with `patterns: installed` a wrong version is still refused, with and without the operation', () => {
  const w = rich(p => { askPatterns('mid')(p); p.patterns.public.version = '1.0.1'; });
  for (const contexts of [[], ['review.ask']]) {
    const refused = refusal(() => w.role('mid', {contexts}));
    same([refused.gap?.role, refused.gap?.owner, refused.gap?.installed], ['mid', BASE, '1.0.1'], refused.message);
  }
});
test('O11 another role, the conduct and an unknown operation stay refused', () => {
  const w = rich();
  for (const call of [() => w.role('sibling', {contexts: ['review.ask']}), () => w.role('solo', {contexts: ['review.ask']}), () => w.conduct({contexts: ['review.ask']}), () => w.role('mid', {contexts: ['count.now']}), () => w.role('mid', {contexts: ['review.as']})])
    assert.match(refusal(call).message, /^Unknown contextual operation: /);
});
test('O12 a changed module of the own map stops its operation with owner and path, the plain call loads', () => {
  const w = rich();
  w.spoil('team', 'agents/mid/review.md');
  const refused = refusal(() => w.role('mid', {contexts: ['review.ask']}));
  same([refused.gap?.owner, refused.gap?.path], [TEAM, 'agents/mid/review.md'], refused.message);
  same(paths(w.role('mid')), MID);
});
test('O13 a module for senior roles in the own map: refused to another role, loaded for a senior one', () => {
  same(refusal(() => rich().role('mid', {contexts: ['review.judge']})).code, 'unknown-module');
  same(has(rich(p => { roleOf(p, 'mid').mindset = 'senior'; }).role('mid', {contexts: ['review.judge']}), 'agents/mid/judge.md'), 1);
});
test('O14 a cycle is still named for the plain call as today', () => {
  const refused = refusal(() => rich(p => { roleOf(p, 'mid').extends = {id: 'leaf', revision: REV.mid}; }).role('mid'));
  same(refused.gap, {role: 'mid', parent: 'leaf', reason: 'cycle'}, refused.message);
});

// ---------------------------------------------------------------- a task and its actor with different parents
// up:   the task extends root, its actor leaf extends mid (and mid extends root)
// down: the task extends mid, its actor sibling extends root
const WAYS = {up: ['leaf', 'root'], down: ['sibling', 'mid']};
const RIGHT = {root: REV.root, mid: REV.mid}, OLDER = {root: REV.rootOld, mid: REV.midOld};
const joined = (way, {task, actor, change = () => {}} = {}) => world(p => {
  const [who, parent] = WAYS[way];
  p.team.manifest.capabilities.push({id: 'read', actor: who, status: 'active', entry: 'skills/count.md', context: [], extends: {id: parent, revision: task ?? RIGHT[parent]}});
  if (actor) roleOf(p, who).extends.revision = actor;
  change(p);
});
const side = p => {
  p.team.files.push('agents/side/core.md');
  p.team.maps['agents/side/map.json'] = {...structuredClone(mapOf(p, 'mid')), core: ['agents/side/core.md'], modules: [], layer: {id: 'side', definition: {source: 'made/team', revision: REV.mid}}};
  p.team.manifest.roles.push({...structuredClone(roleOf(p, 'mid')), id: 'side', entry: 'agents/side/core.md', contextMap: 'agents/side/map.json'});
  p.team.manifest.capabilities.push({id: 'read', actor: 'leaf', status: 'active', entry: 'skills/count.md', context: [], extends: {id: 'side', revision: REV.mid}});
};

test('T1 good: a task and its actor with the same parent load one chain', () => {
  const got = world(p => { p.team.manifest.capabilities[0].extends = {id: 'mid', revision: REV.mid}; }).task('draft');
  same([chain(got), has(got, 'agents/mid/core.md'), has(got, 'skills/draft.md')], [['root', 'mid'], 1, 1]);
});
for (const way of ['up', 'down']) {
  const [actor, parent] = WAYS[way], actorParent = way === 'up' ? 'mid' : 'root';
  test(`T2 ${way}: one parent lies in the chain of the other: the longer chain loads, from the root, each core once`, () => {
    const got = joined(way).task('read');
    same(chain(got), ['root', 'mid']);
    same(paths(got).filter(p => p.endsWith('core.md')), ['shared/core.md', 'agents/root/core.md', 'agents/mid/core.md', `agents/${actor}/core.md`].sort((a, b) => paths(got).indexOf(a) - paths(got).indexOf(b)));
    assert.ok(paths(got).indexOf('agents/root/core.md') < paths(got).indexOf('agents/mid/core.md'));
    same(has(got, 'skills/count.md'), 1);
  });
  test(`T3 ${way}: an unknown pin of the task is a gap that names the task`, () => {
    const refused = refusal(() => joined(way, {task: REV.unknown}).task('read'));
    same([refused.gap?.role, refused.gap?.parent, refused.gap?.declared], ['read', parent, REV.unknown], refused.message);
  });
  test(`T4 ${way}: an unknown pin of the actor is a gap that names the actor`, () => {
    const refused = refusal(() => joined(way, {actor: REV.unknown}).task('read'));
    same([refused.gap?.role, refused.gap?.parent, refused.gap?.declared], [actor, actorParent, REV.unknown], refused.message);
  });
  // U5: loads and is reported older. Where it stands in the answer is open, so the test looks through the whole of `inheritance`.
  for (const [who, name, older] of [['task', 'T5', OLDER[parent]], ['actor', 'T6', OLDER[actorParent]]])
    test(`${name} ${way}: an older pin of the ${who} loads the same files and is reported as older`, () => {
      const got = joined(way, {[who]: older}).task('read'), told = [];
      JSON.stringify(got.inheritance, (_, value) => { if (value?.status === 'older') told.push(value.declared); return value; });
      same(paths(got), paths(joined(way).task('read')));
      same(told, [older]);
    });
  test(`T7 ${way}: the Patterns load when only one of the two asks for them`, () => {
    for (const change of [p => { roleOf(p, actor).extends.patterns = 'installed'; }, p => { p.team.manifest.capabilities.at(-1).extends.patterns = 'installed'; }])
      same(PATTERNS.map(f => has(joined(way, {change}).task('read'), f)), [1, 1]);
  });
}
test('T8 no parent lies in the chain of the other: a gap that names task, actor and both parents', () => {
  const w = world(side), refused = refusal(() => w.task('read'));
  assert.match(refused.message, /^Base Assistant gap: /);
  for (const word of ['read', 'leaf', 'side', 'mid']) assert.match(refused.message, new RegExp(`\\b${word}\\b`));
  assert.ok(refused.gap?.reason);
});
test('T9 the conflict stops only this task', () => {
  const w = world(side);
  for (const [call, file] of [[() => w.role('leaf'), 'agents/leaf/core.md'], [() => w.role('side'), 'agents/side/core.md'], [() => w.task('draft'), 'skills/draft.md'], [() => w.task('count'), 'skills/count.md']]) same(has(call(), file), 1);
});
test('T10 a task that extends its own actor: the actor stands in the chain, its core loads once', () => {
  const got = world(p => { p.team.manifest.capabilities.push({id: 'read', actor: 'mid', status: 'active', entry: 'skills/count.md', context: [], extends: {id: 'mid', revision: REV.mid}}); }).task('read');
  same([chain(got), has(got, 'agents/mid/core.md')], [['root', 'mid'], 1]);
});

// ---------------------------------------------------------------- what the repairs must not let through
const twoMids = p => {
  p.base.files.push('agents/other/core.md');
  p.base.manifest.roles.push({id: 'mid', entry: 'agents/other/core.md', context: [], delegation: []});
};
const face = (w, roleId) => w.open().resolveInterface({consumer: w.project, roleId});

test('Y0 good: undamaged packages verify, the interface and the tasks load', () => {
  const w = world(), got = w.open().verify();
  same([got.valid, got.problems, has(face(w, 'leaf'), 'agents/leaf/interface.md'), has(w.task('count'), 'skills/count.md')], [true, [], 1, 1]);
});
test('Y1 a task without a valid pin stops only itself', () => {
  const w = world(p => { p.team.manifest.capabilities[1].extends = {id: 'mid'}; });
  same(has(w.task('draft'), 'skills/draft.md'), 1);
  assert.match(refusal(() => w.task('count')).message, /^Invalid extends declaration: count$/);
});
test('Y2 a task whose actor has a double name is refused, not loaded without its role', () => {
  const w = world(p => { twoMids(p); p.team.manifest.capabilities[1].actor = 'mid'; });
  assert.match(refusal(() => w.task('count')).message, /^(?!NOT REFUSED).*\bmid\b/);
});
test('Y3 the interface of a role with a double name, or without a pin, is refused', () => {
  const twice = world(p => { roleOf(p, 'mid').interface = ['agents/leaf/interface.md']; twoMids(p); });
  assert.match(refusal(() => face(twice, 'mid')).message, /Ambiguous role identity: mid/);
  const free = world(p => { delete roleOf(p, 'leaf').extends.revision; });
  assert.match(refusal(() => face(free, 'leaf')).message, /Invalid extends declaration: leaf/);
  same(has(face(free, 'sibling'), 'agents/sibling/interface.md'), 1);
});
test('Y4 `extends` without content does not count as "no parent", for a role and for a task', () => {
  for (const wrong of [null, '', false, 0]) {
    assert.match(refusal(() => world(p => { roleOf(p, 'leaf').extends = wrong; }).role('leaf')).message, /Invalid extends declaration: leaf/, String(wrong));
    assert.match(refusal(() => world(p => { p.team.manifest.capabilities[1].extends = wrong; }).task('count')).message, /Invalid extends declaration: count/, String(wrong));
  }
});
test('Y5 the check of the packages still names a double name, and a role and a task without a pin', () => {
  for (const [change, name] of [[twoMids, 'mid'], [p => { delete roleOf(p, 'leaf').extends.revision; }, 'leaf'], [p => { p.team.manifest.capabilities[1].extends = {id: 'mid'}; }, 'count']]) {
    let got;
    try { got = world(change).open().verify(); } catch (error) { got = {valid: 'verify() stopped: ' + error.message, problems: []}; }
    same(got.valid, false);
    assert.match(got.problems.map(x => x.problem).join('; '), new RegExp(`\\b${name}\\b`));
  }
});
test('Y6 a missing file is named with owner and path, without the folders of this computer', () => {
  for (const [file, id] of [['agents/leaf/core.md', 'leaf'], ['agents/mid/core.md', 'leaf']]) {
    const w = world();
    w.remove('team', file);
    const refused = refusal(() => w.role(id));
    same([refused.gap?.owner, refused.gap?.path], [TEAM, file], refused.message);
    assert.ok(!JSON.stringify([refused.message, refused.gap]).includes(path.basename(w.root)), refused.message);
  }
});
