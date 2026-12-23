'use strict';
// Whether a helper can start is shown only by one try to start it. A refused list of agents does not
// show it. A refused start ends the step, and the rule is no leave to go round a refusal.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const role = path.join(__dirname, '..', 'payload', 'agents', 'base-assistant');
const raw = p => fs.readFileSync(path.join(role, p), 'utf8');
const read = p => raw(p).replace(/\s+/g, ' ');
const map = JSON.parse(raw('context-map.json'));
const MODULE = 'modules/temporary-work.md';
const section = () => /## Can a helper start\? (.*?) ## /.exec(read(MODULE))?.[1] ?? '';

test('a refused list of agents is no refused start: the core and its module say to try the start once', () => {
  assert.match(read('core.md'), /Load `temporary\.prepare` before any helper\. .{0,120}A refused agent list is no refused start: try one start\./);
  assert.match(section(), /A list of agents, sessions or agent types is only a help\. When looking at it is refused, fails, or the list is empty or lacks the role, that does not show that no helper can start\./);
  assert.match(section(), /Nor does a missing agent type: a general helper that loads the role is a start too\./);
  assert.match(section(), /try the start itself once, within the authority of your task, by the way this host offers for it; only its result shows it\. Never report a way to start as missing untried\./);
  const module = map.modules.find(m => m.triggers.includes('temporary.prepare'));
  assert.deepStrictEqual(module.resources, ['agents/base-assistant/' + MODULE]);
  // It stands before the choice of the definition, where the question comes up.
  assert.ok(raw(MODULE).indexOf('## Can a helper start?') < raw(MODULE).indexOf('## Choose the definition'));
});

test('a refused start ends the step, and nothing here is leave to go round a refusal', () => {
  assert.match(section(), /If the start is refused, the refusal ends the step: do not start the helper by another way and do not do its work in its place\. Report the exact refusal and the work that is held\./);
  assert.match(section(), /A refused list stays refused too: do not get it by another way\./);
  assert.match(section(), /When a refusal names starting helpers itself, there is nothing left to try\./);
  assert.match(read('core.md'), /\*\*A refusal ends the step\.\*\* .{0,140}refuses the effect, not just that command\. Never try to reach it another way: no other tool, file, inline code, session or helper/);
  for (const file of ['core.md', MODULE]) assert.doesNotMatch(read(file), /try (the start )?(again|twice)[^.]*refus|another start way|keep trying/i, file);
});

test('both texts keep to their budget', () => {
  assert.ok(Buffer.byteLength(raw('core.md')) <= map.budget.maxCoreBytes);
  assert.ok(Buffer.byteLength(raw(MODULE)) <= map.budget.maxModuleBytes);
});
