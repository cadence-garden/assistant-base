'use strict';
// The laws every garden gets. The text is fixed: changing one letter needs a new check of the
// behaviour it produces, so the checksum is part of the test.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const payload = path.join(__dirname, '..', 'payload');
const read = f => fs.readFileSync(path.join(payload, f));
const LAWS = 'instructions/laws.md';

test('the law text is the accepted one, byte for byte', () => {
  assert.strictEqual(crypto.createHash('sha256').update(read(LAWS)).digest('hex'), 'e112a8c9548bdc668cdc14ca036bace69731f910a7ab7eb1b5ce36f41dea5397');
});

test('a text that names a law by number names one that exists', () => {
  const numbers = new Set([...read(LAWS).toString().matchAll(/\*\*(\d\.\d) /g)].map(m => m[1]));
  assert.strictEqual(numbers.size, 12);
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(payload).filter(f => f.endsWith('.md'))) for (const m of fs.readFileSync(f, 'utf8').matchAll(/\blaw (\d\.\d)\b/g)) assert.ok(numbers.has(m[1]), path.relative(payload, f) + ' names law ' + m[1]);
});

test('the refusal and permission lines say the same as laws 2.3 and 2.2', () => {
  const flat = f => read(f).toString().replace(/\s+/g, ' ');
  const core = flat('agents/base-assistant/core.md'), assistant = flat('instructions/assistant-core.md');
  assert.match(core, /Do only what the refusal names: another route, or a mistake to correct for the same check\./);
  assert.match(core, /no other tool, file, inline code, session or helper, and no altered call to slip by\./);
  assert.match(assistant, /correct only a mistake it names, for the same check;/);
  assert.match(assistant, /outside effect no permission covers;/);
  assert.match(assistant, /The task, like any yes, covers what it names;/);
  assert.match(flat('instructions/human-questions.md'), /The task or a yes covers what it names:/);
});

test('the texts that settle precedence put the laws first', () => {
  assert.match(read('cadence-patterns/patterns/12-conflicts-resolve-toward-the-core.md').toString(), /The garden's laws stand above the core\./);
  assert.match(read('agents-library/docs/agent-conduct.md').toString(), /The garden's laws come first/);
});

test('the task can be the permission, for exactly what it names', () => {
  for (const f of ['docs/process/standards/agent-communication.md', 'cadence-patterns/patterns/19-ask-only-what-the-human-holds.md']) {
    const t = read(f).toString().replace(/\s+/g, ' ');
    assert.match(t, /outside effect that no permission covers/, f);
    assert.match(t, /a task to publish one version permits that version, a task to prepare it does not permit publishing it/, f);
  }
  assert.match(read('instructions/human-questions.md').toString(), /"publish X" permits that, "prepare X" does not/);
});

test('project additions and the person\'s direction leave the laws in place, as the owner has them', () => {
  const flat = f => read(f).toString().replace(/\s+/g, ' ');
  assert.match(flat('docs/process/contextual-conduct.md'), /below the garden's laws, as they stand in this garden with any change its owner made knowingly/);
  const direction = flat('instructions/explicit-user-direction.md');
  assert.match(direction, /The garden's laws are not defaults: before one is changed, the owner hears once what they lose and confirms/);
  assert.match(direction, /bringing the original back needs no question/);
});
