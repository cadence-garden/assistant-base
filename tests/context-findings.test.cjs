'use strict';
// Findings on Assistant Base 0.1.23, repaired since: these tests state what the rules demand.
// Above each test stands where the demand is written.
const test = require('node:test');
const assert = require('node:assert');
const {TEAM, BASE, REV, world, roleOf, mapOf, paths, refusal, pinOf} = require('./context-world.cjs');

const same = assert.deepStrictEqual;
const SOLO = ['shared/core.md', 'agents/solo/core.md', 'AGENTS.md'];
const CONDUCT = ['shared/core.md', 'AGENTS.md'];
// The answer, or the refusal as one line, so that a wrong refusal is shown and does not crash the test.
const got = call => { try { return paths(call()); } catch (error) { return 'REFUSED: ' + error.message.replace(/'.*[\\/]payload[\\/]/, "'"); } };

// startup-and-rollout.md 5: a missing required source "stops only the dependent action".
test('F1-1 a missing core of one role does not stop another role', () => {
  const w = world();
  w.remove('team', 'agents/leaf/core.md');
  same([got(() => w.role('solo')), got(() => w.conduct())], [SOLO, CONDUCT]);
});
test('F1-2 a missing module of one role does not stop another role', () => {
  const w = world();
  w.remove('team', 'agents/leaf/send.md');
  same([got(() => w.role('solo')), got(() => w.conduct())], [SOLO, CONDUCT]);
});
test('F1-3 a missing core of the parent is named with owner and path, like a changed one', () => {
  const w = world();
  w.remove('team', 'agents/mid/core.md');
  const refused = refusal(() => w.role('leaf'));
  same([refused.gap?.owner, refused.gap?.path], [TEAM, 'agents/mid/core.md'], refused.message);
});
test('F1-4 a missing module that the operation does not need does not stop the role', () => {
  const w = world();
  w.remove('base', 'agents/root/cost.md');
  assert.ok(got(() => w.role('leaf')).includes('agents/leaf/core.md'), String(got(() => w.role('leaf'))));
});

// The same rule: a conflicting parent, and a role without a valid pin (4: every derived role pins).
test('F2-1 two different roles with one name do not stop a third role', () => {
  const w = world(p => {
    p.base.files.push('agents/other/core.md');
    p.base.manifest.roles.push({id: 'mid', entry: 'agents/other/core.md', context: [], delegation: []});
  });
  same([got(() => w.role('solo')), got(() => w.conduct())], [SOLO, CONDUCT]);
});
test('F2-2 a role without a pin does not stop another role', () => {
  const w = world(p => { delete roleOf(p, 'leaf').extends.revision; });
  same([got(() => w.role('solo')), got(() => w.conduct())], [SOLO, CONDUCT]);
});

// startup-and-rollout.md 4 and contextual-conduct.md: `current`, `older` or an exact gap; "an unknown pin is unavailable".
test('F3 a pin on a parent that records no revision cannot be known, so it is a gap', () => {
  const w = world(p => { delete mapOf(p, 'mid').layer; });
  assert.match(refusal(() => w.role('leaf')).message, /^Base Assistant gap: .*\bmid\b/);
});

// contextual-conduct.md: "A role or capability built on an inheritable layer declares extends"; 4: an unknown pin stops.
test('F4 an unknown pin of a task is refused, also when its actor has a parent', () => {
  const w = world(p => { p.team.manifest.capabilities[0].extends = {id: 'mid', revision: REV.unknown}; });
  assert.match(refusal(() => w.task('draft')).message, /^Base Assistant gap: draft pins mid /);
});

// startup-and-rollout.md 5: "Name the exact gap (owner, path or role, reason)".
test('F5 a changed own file of the role is named with its owner', () => {
  const w = world();
  w.spoil('team', 'agents/leaf/core.md');
  const refused = refusal(() => w.role('leaf'));
  same([refused.gap?.owner, refused.gap?.path], [TEAM, 'agents/leaf/core.md'], refused.message);
});
test('F5-2 a changed shared core is named with its owner', () => {
  const w = world();
  w.spoil('base', 'shared/core.md');
  const refused = refusal(() => w.role('leaf'));
  same([refused.gap?.owner, refused.gap?.path], [BASE, 'shared/core.md'], refused.message);
});

// U3: "owner and exact revision of every source"; startup-and-rollout.md 1 counts the project additions as part of the context.
test('F6 an addition of the project carries an exact revision', () => {
  assert.match(String(world().role('leaf').resources.find(r => r.path === 'AGENTS.md')?.revision), /^sha256:[0-9a-f]{64}$/);
});
