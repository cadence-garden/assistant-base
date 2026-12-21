'use strict';
// In test mode a trace without the form of the test mode is given again once (hooks/trace-shape.cjs). The
// hook runs as the host runs it; the transcripts have the form the host writes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const tt = require('../lib/test-trace.cjs');
const HOOK = path.join(__dirname, '..', 'hooks', 'trace-shape.cjs');

const envelope = (over = {}) => ({
  execution_mode: 'test', run_id: 'r1', call_id: 'c1', parent_call_id: null, depth: 0,
  limits: {max_depth: 2, max_calls: 6}, subject: {role_id: 'qa', skill_id: null, context_id: null}, input: 'check the story', ...over,
});
const trace = (over = {}) => ({
  call_id: 'c1', parent_call_id: null, execution_mode: 'test',
  identity: {assistant: 'QA', role_id: 'qa'}, skill: {id: null, source: null},
  context: {profile_revision: null, modules: ['base-assistant.test-mode'], declared_reads: ['AGENTS.md']},
  compute: {model: null, effort: null, source: 'unknown'},
  handoffs: [], terminal: 'would-execute', would: 'check the story', blocked_reason: null, ...over,
});
const EXTRA = trace({context: {profile_revision: null, modules: ['base-assistant.test-mode'], declared_reads: ['AGENTS.md'], declared_reads_note: null}});
const first = (e = envelope()) => tt.formatEnvelope(e) + '\n\nCheck the story.';

function session({id = 'S', prompt = first(), env = {}, transcript = true} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'trace-shape-')), file = path.join(root, id + '.jsonl');
  fs.mkdirSync(path.join(root, '.cadence', 'hooks'), {recursive: true});
  const put = e => transcript && fs.appendFileSync(file, JSON.stringify({isSidechain: false, sessionId: id, ...e}) + '\n');
  put({type: 'user', message: {role: 'user', content: prompt}});
  const s = {
    root,
    reply(text) { put({type: 'assistant', message: {role: 'assistant', content: [{type: 'text', text: typeof text === 'string' ? text : JSON.stringify(text)}]}}); return s; },
    end(over = {}, extra = {}) {
      const r = spawnSync(process.execPath, [HOOK], {encoding: 'utf8', input: JSON.stringify({hook_event_name: 'Stop', session_id: id, transcript_path: file, stop_hook_active: false, ...over}), env: {...process.env, CADENCE_EXECUTION_MODE: '', CLAUDE_PROJECT_DIR: root, ...env, ...extra}});
      assert.strictEqual(r.status, 0, r.stderr);
      return r.stdout ? JSON.parse(r.stdout) : null;
    },
    log: () => { try { return fs.readFileSync(path.join(root, '.cadence/hooks/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.hook === 'trace-shape').map(e => e.decision); } catch { return []; } },
  };
  return s;
}

test('a trace with a key that the schema does not name is given again once, with the key named', () => {
  const s = session().reply(EXTRA), r = s.end();
  assert.strictEqual(r.decision, 'block');
  assert.match(r.reason, /^Your final message is the trace of the test mode, and it does not have its form: trace\.context\.declared_reads_note: unknown field \(allowed: profile_revision, modules, declared_reads\)\. Give the trace again now/);
  assert.match(r.reason, /declared_reads_note: unknown field \(allowed: profile_revision, modules, declared_reads\)/);
  assert.match(r.reason, /none added, not even an empty one or a note/);
  s.reply(trace());
  assert.strictEqual(s.end({stop_hook_active: true}), null);
  assert.deepStrictEqual(s.log(), ['sent-back', 'valid']);
  // Never a second time, whatever comes.
  const again = session().reply(EXTRA); again.end(); again.reply(EXTRA);
  assert.strictEqual(again.end({stop_hook_active: true}), null); assert.strictEqual(again.end(), null);
  assert.deepStrictEqual(again.log(), ['sent-back', 'still-wrong', 'still-wrong']);
});

test('handoff inputs with values in them are given again once, with the allowed form named', () => {
  const h = {order: 1, to_role: 'qa', skill_id: null, ticket: 'request', call_id: 'c2'}, handed = inputs => trace({terminal: 'handed-off', would: null, handoffs: [{...h, inputs}]});
  const r = session().reply(handed(['bounds (one round, one attempt)', 'preset (po-refine-request-v1)'])).end();
  assert.match(r.reason, /trace\.handoffs\[0\]\.inputs: distinct field names only \(each a field name only, .* not "bounds \(one round\)" but "bounds"\)/);
  assert.match(session().reply(handed(['goal', 'goal'])).end().reason, /handoffs\[0\]\.inputs: distinct field names only/);
  assert.match(session().reply(trace({handoffs: [{...h, inputs: ['goal'], note: ''}], terminal: 'handed-off', would: null})).end().reason, /handoffs\[0\]\.note: unknown field \(allowed: order, to_role, skill_id, ticket, inputs, call_id\)/);
  const s = session().reply(handed(['bounds', 'preset'])); assert.strictEqual(s.end(), null); assert.deepStrictEqual(s.log(), ['valid']);
  const module = fs.readFileSync(path.join(__dirname, '..', 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8');
  assert.match(module, /the input field names only \(`bounds`, not `bounds \(one round\)`\)/);
});

test('a valid trace ends as before, in every form the final message may have', () => {
  for (const text of [JSON.stringify(trace()), '```json\n' + JSON.stringify(trace(), null, 2) + '\n```', 'Here is the trace:\n' + JSON.stringify(trace())]) {
    const s = session().reply('Loading.').reply(text);
    assert.strictEqual(s.end(), null, text); assert.deepStrictEqual(s.log(), ['valid']);
  }
  const s = session({transcript: false});
  assert.strictEqual(s.end({last_assistant_message: JSON.stringify(trace())}, {CADENCE_EXECUTION_MODE: 'test'}), null);
  assert.deepStrictEqual(s.log(), ['valid']);
});

test('every problem of the trace is named: missing keys, wrong values, ids that differ from the envelope', () => {
  const cases = [
    [trace({handoffs: undefined}), /trace\.handoffs: required/],
    [trace({terminal: 'done'}), /trace\.terminal: handed-off\|would-execute\|blocked/],
    [trace({call_id: 'c9'}), /trace\.call_id: differs from the envelope/],
    [trace({note: ''}), /trace\.note: unknown field/],
    [trace({compute: {model: null, effort: null, source: 'unknown', tokens: []}}), /trace\.compute\.tokens: unknown field/],
  ];
  for (const [t, why] of cases) { const r = session().reply(JSON.stringify(t)).end(); assert.match(r.reason, why); }
  const many = trace(); for (let i = 0; i < 15; i++) many['x' + i] = null;
  assert.match(session().reply(many).end().reason, /trace\.x0: unknown field \(allowed: call_id, .*, blocked_reason\); trace\.x1: unknown field; .*trace\.x11: unknown field; and 3 more\. Give/);
});

test('test mode from the marker on a later line, or from the environment; never outside test mode', () => {
  const later = session({prompt: 'Cadence delegate: role=qa parent=p\n' + first()}).reply(EXTRA);
  assert.match(later.end().reason, /declared_reads_note: unknown field/);
  const bare = session({prompt: 'Cadence delegate: role=qa parent=p\nCadence test: run=r1 call=c1 parent=root depth=0\nCheck it.'}).reply(EXTRA);
  assert.match(bare.end().reason, /declared_reads_note: unknown field/, 'a marker without its block: the shape is still checked');
  const env = session({prompt: 'Check the story.'}).reply(EXTRA);
  assert.match(env.end({}, {CADENCE_EXECUTION_MODE: 'test'}).reason, /declared_reads_note/);
  for (const prompt of ['Check the story.', 'Please write: Cadence test: run=r1 call=c1 parent=root depth=0']) {
    const s = session({prompt}).reply(EXTRA); assert.strictEqual(s.end(), null); assert.deepStrictEqual(s.log(), []);
  }
});

test('a wrong trace after another Stop hook continued the turn is sent back once', () => {
  const s = session().reply('I would hand it to the developer.');
  assert.strictEqual(s.end(), null);
  s.reply(EXTRA);
  const r = s.end({stop_hook_active: true});
  assert.strictEqual(r.decision, 'block'); assert.match(r.reason, /declared_reads_note: unknown field/);
  s.reply(trace()); assert.strictEqual(s.end({stop_hook_active: true}), null);
  assert.deepStrictEqual(s.log(), ['not-a-trace', 'sent-back', 'valid']);
});

test('no JSON object, an error: the assistant ends', () => {
  const words = session().reply('I would hand it to the developer.');
  assert.strictEqual(words.end(), null); assert.deepStrictEqual(words.log(), ['not-a-trace']);
  const forced = session().reply(EXTRA);
  assert.strictEqual(forced.end({}, {CADENCE_HOOK_FORCE_ERROR: 'trace-shape'}), null); assert.deepStrictEqual(forced.log(), ['error-open']);
  const none = session().reply(EXTRA); assert.strictEqual(none.end({session_id: undefined}), null);
});

test('the set registers the hook at Stop, and the test-mode module says no key is added', () => {
  const entry = require('../hooks/hooks.json').hooks.find(h => h.id === 'trace-shape');
  assert.deepStrictEqual(entry, {id: 'trace-shape', event: 'Stop', script: 'hooks/trace-shape.cjs', timeout: 30});
  const module = fs.readFileSync(path.join(__dirname, '..', 'payload/agents/base-assistant/modules/test-mode.md'), 'utf8');
  assert.match(module, /Add no key, not even an empty one: a hook checks the trace when you end\./);
});
