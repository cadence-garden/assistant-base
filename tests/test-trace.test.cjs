'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const tt = require('../lib/test-trace.cjs');

const root = path.join(__dirname, '..');
const schema = JSON.parse(fs.readFileSync(path.join(root, 'payload/schemas/test-trace.schema.json'), 'utf8'));
const map = JSON.parse(fs.readFileSync(path.join(root, 'payload/agents/base-assistant/context-map.json'), 'utf8'));

const envelope = (over = {}) => ({
  execution_mode: 'test', run_id: 'r1', call_id: 'c1', parent_call_id: null, depth: 0,
  limits: {max_depth: 2, max_calls: 6},
  subject: {role_id: 'gardener', skill_id: null, context_id: null},
  input: 'plan the next sprint', ...over,
});
const trace = (over = {}) => ({
  call_id: 'c1', parent_call_id: null, execution_mode: 'test',
  identity: {assistant: 'Gardener', role_id: 'gardener'},
  skill: {id: 'plan-sprint', source: 'skills/plan-sprint/SKILL.md'},
  context: {profile_revision: null, modules: ['gardener.orientation'], declared_reads: ['AGENTS.md']},
  compute: {model: 'standard', effort: 'low', source: 'resolved'},
  handoffs: [{order: 1, to_role: 'product-owner', skill_id: 'plan-sprint', ticket: 'skill', inputs: ['goal', 'sprint'], call_id: 'c2'}],
  terminal: 'handed-off', blocked_reason: null, ...over,
});
const prompt = e => tt.formatEnvelope(e) + '\n\nThe request follows.';

test('a valid envelope and trace have no problems', () => {
  assert.deepStrictEqual(tt.envelopeProblems(envelope()), []);
  assert.deepStrictEqual(tt.traceProblems(trace(), envelope()), []);
});

test('the envelope is read from the marker line and its JSON block', () => {
  const r = tt.readEnvelope(prompt(envelope()));
  assert.strictEqual(r.source, 'marker');
  assert.deepStrictEqual(r.envelope, envelope());
});

test('a marker that disagrees with its JSON block, or has no block, blocks the call', () => {
  const bad = prompt(envelope()).replace('call=c1', 'call=c9');
  assert.match(tt.readEnvelope(bad).blocked, /disagree/);
  assert.match(tt.readEnvelope('Cadence test: run=r1 call=c1 parent=root depth=0\nno block').blocked, /without a JSON block/);
  assert.match(tt.readEnvelope('Cadence test: run=r1 call=c1 parent=root depth=0\n```json\n{oops\n```').blocked, /does not parse/);
});

test('the environment is a fallback; the marker wins and must agree with it', () => {
  assert.deepStrictEqual(tt.readEnvelope('hello', {CADENCE_EXECUTION_MODE: 'test', CADENCE_TEST_RUN: 'r1'}), {envelope: null, source: 'env', run_id: 'r1'});
  assert.match(tt.readEnvelope('hello', {CADENCE_EXECUTION_MODE: 'test'}).blocked, /without CADENCE_TEST_RUN/);
  assert.match(tt.readEnvelope(prompt(envelope()), {CADENCE_TEST_RUN: 'other'}).blocked, /CADENCE_TEST_RUN disagrees/);
  assert.deepStrictEqual(tt.readEnvelope('hello', {}), {envelope: null, source: null});
});

test('envelope shape: unknown fields, a root with a parent, depth over the limit', () => {
  assert.ok(tt.envelopeProblems(envelope({extra: 1})).includes('envelope.extra: unknown field'));
  assert.ok(tt.envelopeProblems(envelope({parent_call_id: 'c0'})).some(p => /null exactly at depth 0/.test(p)));
  assert.ok(tt.envelopeProblems(envelope({depth: 3, parent_call_id: 'c0'})).some(p => /exceeds limits.max_depth/.test(p)));
  assert.ok(tt.envelopeProblems(null).length > 0);
});

test('trace correlation: ids follow the envelope, handoff orders are consecutive, child ids are distinct', () => {
  assert.ok(tt.traceProblems(trace({call_id: 'c7'}), envelope()).some(p => /differs from the envelope/.test(p)));
  const two = trace({handoffs: [trace().handoffs[0], {...trace().handoffs[0], order: 3, call_id: 'c2'}]});
  const p = tt.traceProblems(two, envelope());
  assert.ok(p.some(x => /order: 2/.test(x)));
  assert.ok(p.some(x => /distinct from the call and its siblings/.test(x)));
});

test('trace terminal rules: blocked needs a reason and has no would, handed-off needs a handoff', () => {
  assert.ok(tt.traceProblems(trace({terminal: 'blocked', handoffs: []})).some(p => /set exactly when terminal is blocked/.test(p)));
  assert.deepStrictEqual(tt.traceProblems(trace({would: 'prepare the report'})), [], 'handed-off may say what it keeps');
  assert.ok(tt.traceProblems(trace({terminal: 'blocked', blocked_reason: 'budget', handoffs: [], would: 'x'})).some(p => /not with terminal blocked/.test(p)));
  assert.deepStrictEqual(tt.traceProblems(trace({terminal: 'would-execute', would: 'park', handoffs: []})), []);
  assert.ok(tt.traceProblems(trace({handoffs: []})).some(p => /needs at least one handoff/.test(p)));
});

test('handoff inputs are field names only, never values', () => {
  const h = {...trace().handoffs[0], inputs: ['goal: ship the release']};
  assert.ok(tt.traceProblems(trace({handoffs: [h]})).some(p => /field names only/.test(p)));
});

test('at max depth a call ends blocked for budget instead of handing off', () => {
  const deep = envelope({depth: 2, parent_call_id: 'c0'});
  assert.ok(tt.traceProblems(trace({parent_call_id: 'c0'}), deep).some(p => /ends blocked \(budget\)/.test(p)));
  assert.deepStrictEqual(tt.traceProblems(trace({parent_call_id: 'c0', terminal: 'blocked', blocked_reason: 'budget'}), deep), []);
});

test('a child inherits run and mode, takes the parent id and depth + 1, within the budget', () => {
  const h = trace().handoffs[0];
  const {envelope: child} = tt.childEnvelope(envelope(), h, {callsUsed: 1, input: 'the skill card'});
  assert.deepStrictEqual(child, {
    execution_mode: 'test', run_id: 'r1', call_id: 'c2', parent_call_id: 'c1', depth: 1,
    limits: {max_depth: 2, max_calls: 6},
    subject: {role_id: 'product-owner', skill_id: 'plan-sprint', context_id: null},
    input: 'the skill card',
  });
  assert.deepStrictEqual(tt.envelopeProblems(child), []);
  assert.deepStrictEqual(tt.childEnvelope(envelope({depth: 2, parent_call_id: 'c0'}), h, {callsUsed: 1}), {blocked: 'budget'});
  assert.deepStrictEqual(tt.childEnvelope(envelope(), h, {callsUsed: 6}), {blocked: 'budget'});
});

test('the schema names the same fields and values as the validator', () => {
  const d = schema.$defs;
  assert.deepStrictEqual(d.envelope.required, Object.keys(envelope()));
  assert.deepStrictEqual(d.trace.required, Object.keys(trace()));
  assert.deepStrictEqual(d.handoff.properties.ticket.enum, tt.TICKETS);
  assert.deepStrictEqual(d.trace.properties.terminal.enum, tt.TERMINALS);
  assert.ok('would' in d.trace.properties && !d.trace.required.includes('would'));
});

test('the context map loads the test-mode module on execution.test, and the core names it', () => {
  const m = map.modules.find(x => x.id === 'base-assistant.test-mode');
  assert.deepStrictEqual(m.triggers, ['execution.test']);
  assert.deepStrictEqual(m.resources, ['agents/base-assistant/modules/test-mode.md']);
  assert.ok(map.layer.sections.some(s => s.module === 'base-assistant.test-mode'));
  const core = fs.readFileSync(path.join(root, 'payload/agents/base-assistant/core.md'), 'utf8');
  assert.match(core, /test mode first when the envelope says `execution_mode: test`, then only load texts/);
  assert.ok(Buffer.byteLength(core) <= map.budget.maxCoreBytes);
  const module = fs.readFileSync(path.join(root, 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8');
  assert.ok(Buffer.byteLength(module) <= map.budget.maxModuleBytes);
  assert.match(module, /1\. \*\*Execute nothing\.\*\*/);
  const said = module.replace(/\s+/g, ' ');
  // The meaning first, as a duty, then the closed list.
  assert.ok(said.indexOf('Load every instruction as for the real work, and do none of the work') < said.indexOf('## The envelope') && said.includes('Load every instruction as for the real work'));
  assert.match(said, /\*\*Load all instructions:\*\* your role, the module and Skill of the task, the person's own rules, and what the first answer names for reading the rest\. Only these commands run, and the list is closed: `role`, `conduct` with `--contexts execution\.test`, and the same two as their own answers name them\. They only print text\. Run each alone, with nothing joined to it but a `cd` to the folder that your card names\. If an instruction cannot be loaded, name it: in `blocked_reason`, or in `would` when your role goes on without it\./);
});

test('the test-mode module says which Skill the trace names: the one for the whole task, not the Flow that led to it or a step in it', () => {
  const said = fs.readFileSync(path.join(root, 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(said, /`skill\.id` is the Skill for your whole task, a handoff's `skill_id` its receiver's: not the Flow that led to it or a step in it; the variant, if any; without a Skill, `null`\./);
  // It stands with the other fields, after the form of the trace.
  assert.ok(said.indexOf('`skill.id` is the Skill') > said.indexOf('"blocked_reason": null}'));
});

test('the test-mode module says how handoffs are numbered, as the check wants it', () => {
  const said = fs.readFileSync(path.join(root, 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(said, /Each handoff names its order \(1, 2, 3 \.\.\., no number twice\), target role, Skill, ticket kind,/);
  assert.match(said, /A child keeps the `run_id`, takes your `call_id` as its parent and `depth \+ 1`\. You launch no child yourself; the launcher may\./);
});

test('the test-mode module says context.modules holds the loaded module IDs, not the requested context IDs', () => {
  const module = fs.readFileSync(path.join(root, 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8');
  assert.match(module, /`context\.modules` holds module IDs: the ones your context receipt reports as loaded/);
});
