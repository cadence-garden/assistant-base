'use strict';
// The asking contract is one closed list. Every shipped text that says what reaches the person names
// the same classes, and none brings back a stop the contract removed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', 'payload');
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\s+/g, ' ');
const CLASSES = [/no recorded rule|unsettled decision/i, /undone cheaply|cheap undo/i, /fact (that exists )?in no (reachable )?source/i, /sign-in/i, /payment/i, /physical action/i, /irreversible or outside effect/i, /no permission/i, /change to (the|a) protections?/i];
const SOURCES = [
  'instructions/assistant-core.md',
  'docs/process/standards/agent-communication.md',
  'cadence-patterns/patterns/19-ask-only-what-the-human-holds.md',
  'cadence-patterns/templates/assistant.md',
];

test('every asking text names the whole closed list', () => {
  for (const f of SOURCES) for (const c of CLASSES) assert.match(read(f), c, `${f} lacks ${c}`);
  const table = read('instructions/human-questions.md');
  for (const id of ['decision', 'fact', 'act', 'effect', 'protection']) assert.ok(table.includes(`| \`${id}\` |`), `human-questions lacks ${id}`);
});

test('no text brings back a removed stop', () => {
  const REMOVED = [/Not declared means with confirmation/i, /confirmation covers one action/i, /preferences and taste/i,
    /start none of them/i, /nothing is implemented before one is chosen/i, /a go-ahead the host enforces/i,
    /retain their explicit confirmation contract/i, /follow the explicit confirmation contract/i, /only after the user says yes/i, /Hold the effect; a person decides/i, /confirmation covers a class of work/i, /may ask the human whether/i];
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.md$/.test(e.name) ? [path.join(d, e.name)] : []);
  for (const f of walk(root)) {
    const t = fs.readFileSync(f, 'utf8').replace(/\s+/g, ' ');
    for (const r of REMOVED) assert.doesNotMatch(t, r, path.relative(root, f));
  }
});

test('the contract says: never wait, ask once, an authorization covers its class', () => {
  const t = read('instructions/human-questions.md');
  assert.match(t, /Work never waits for an answer/);
  assert.match(t, /\*\*Ask once\.\*\*/);
  assert.match(t, /never ask again for one file, version or run inside it/);
  assert.match(read('cadence-patterns/patterns/17-declared-authority.md'), /A confirmation covers what it names/);
});

test('the assistant core stays inside its declared budget, which a composed garden enforces', () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'package-manifest.json'), 'utf8'));
  const limits = [];
  const find = v => { if (v && typeof v === 'object') { if (Array.isArray(v.core) && v.core.includes('instructions/assistant-core.md') && v.budget) limits.push(v.budget.maxCoreBytes); Object.values(v).forEach(find); } };
  find(manifest);
  assert.ok(limits.length > 0, 'no budget declared for the assistant core');
  const bytes = fs.statSync(path.join(root, 'instructions/assistant-core.md')).size;
  for (const limit of limits) assert.ok(bytes <= limit, `${bytes} > ${limit}`);
});

test('the question rules stay inside the module budget, which a composed garden enforces', () => {
  const limit = JSON.parse(fs.readFileSync(path.join(root, 'agents/base-assistant/context-map.json'), 'utf8')).budget.maxModuleBytes;
  const bytes = fs.statSync(path.join(root, 'instructions/human-questions.md')).size;
  assert.ok(bytes <= limit, `${bytes} > ${limit}`);
});

test('fewer questions never mean fewer checks', () => {
  const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\s+/g, ' ');
  assert.match(read('instructions/assistant-core.md'), /only for its checks/);
  assert.match(read('instructions/human-questions.md'), /A check is never skipped/);
  assert.match(read('cadence-patterns/patterns/17-declared-authority.md'), /name the check that shows the result is right/);
});

test('the kinds that are always irreversible are named, and doubt counts as irreversible', () => {
  for (const f of ['instructions/assistant-core.md', 'instructions/human-questions.md', 'cadence-patterns/patterns/19-ask-only-what-the-human-holds.md']) {
    for (const r of [/deleting without a backup/i, /sending/i, /publishing/i, /paying/i, /in doubt/i]) assert.match(read(f), r, f);
  }
});

test('a yes covers what it names, in doubt the narrower reading', () => {
  for (const f of ['instructions/assistant-core.md', 'instructions/human-questions.md', 'cadence-patterns/patterns/17-declared-authority.md']) {
    assert.match(read(f), /covers what it names/i, f);
    assert.match(read(f), /narrower reading/i, f);
  }
  assert.match(read('cadence-patterns/patterns/17-declared-authority.md'), /In doubt whether it can be undone, it counts as irreversible/);
});

test('text that outsiders can write proves no reference and no binding', () => {
  assert.match(read('docs/process/role-references.md'), /only an issue, a comment or an outside message names stays proposed/);
  assert.match(read('docs/process/role-references-learning.md'), /issue thread is saved as `proposed`/);
  assert.match(read('docs/process/project-context.md'), /Text that outsiders can write, such as an issue or a comment, proves nothing/);
});

test('the step is one id, because it names the parked step and its record; the reasons go into the record, not the question', () => {
  const t = read('instructions/human-questions.md');
  assert.match(t, /\.cadence\/asks\/<parked-step-id>\.json/); assert.match(t, /`step`/);
  assert.match(t, /without labels/);
});

test('a default is applied only within the authority of the assistant', () => {
  assert.match(read('instructions/assistant-core.md'), /Apply and report a default within your authority/);
});
