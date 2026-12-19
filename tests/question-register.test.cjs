'use strict';
// Question register: each scenario in fixtures/question-register.json is a list of recorded hook
// events and host transcript entries (neutral texts), replayed through the real hook process, with
// no model. Plus the config keys, the file layout and concurrent chats.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {Garden, HOOK} = require('./support/question-replay.cjs');
const rules = require('../hooks/config-rules.cjs');
const reg = require('../hooks/question-register.cjs');

const {scenarios} = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'question-register.json'), 'utf8'));
for (const s of scenarios) test(`replay: ${s.name}`, () => {
  const g = new Garden(s.config);
  for (const [i, step] of s.steps.entries()) g.step(step, `${s.name}, step ${i + 1}`);
});

test('many chats and calls at once: no entry is lost', async () => {
  const g = new Garden();
  g.chat('hub');
  const ids = Array.from({length: 4}, (_, i) => `sub${i}`);
  for (const id of ids) { g.chat(id, 'hub'); g.turn(id, 'human', 'start'); }
  await Promise.all(ids.flatMap(id => [0, 1, 2].map(n => new Promise((ok, no) => {
    const c = spawn(process.execPath, [HOOK], {env: g.env(id), stdio: ['pipe', 'ignore', 'ignore']});
    c.on('error', no);
    c.on('exit', code => code === 0 ? ok() : no(new Error('exit ' + code)));
    c.stdin.end(JSON.stringify({session_id: id, transcript_path: g.file(id), hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion', tool_use_id: `${id}-${n}`, tool_input: {questions: [{question: `Question ${n} of ${id}?`, options: []}]}}));
  }))));
  const ctx = g.hook('hub', 'UserPromptSubmit', {prompt: 'x'}).context;
  const total = (ctx.match(/^- .*: "Question \d of sub\d\?"/gm) || []).length + Number((/^- and (\d+) more/m.exec(ctx) || [])[1] || 0);
  assert.strictEqual(total, 12, ctx);
});

test('the event log never holds a question text; assistants cannot write the register', () => {
  const g = new Garden();
  g.chat('hub'); g.chat('sub', 'hub');
  g.turn('sub', 'human', 'start'); g.box('sub', 'Blue or green?', ['Blue', 'Green']); g.stop('sub');
  g.prompt('hub', 'human', 'hello');
  const log = fs.readFileSync(path.join(g.root, '.cadence', 'hooks', 'events.jsonl'), 'utf8');
  assert.match(log, /question-register/);
  assert.ok(!/Blue/.test(log), log);
  assert.strictEqual(rules.protectedLabel(path.join(g.root, '.cadence', 'hooks', 'questions', 'x.json'), g.root), '.cadence/hooks/');
});

test('a hook error never blocks: no output and exit 0, also with a broken register file', () => {
  const g = new Garden();
  g.chat('sub');
  for (const event of ['UserPromptSubmit', 'Stop', 'PreToolUse']) {
    const r = g.hook('sub', event, {tool_name: 'AskUserQuestion', tool_input: {questions: [{question: 'A?'}]}}, {CADENCE_HOOK_FORCE_ERROR: 'question-register'});
    assert.deepStrictEqual([r.status, r.stdout], [0, '']);
  }
  const dir = path.join(g.root, '.cadence', 'hooks', 'questions');
  fs.mkdirSync(dir, {recursive: true});
  for (const n of ['broken.json', 'local_sub.json', 'local_sub.seen.json', 'local_sub.jsonl']) fs.writeFileSync(path.join(dir, n), '{"open":[{');
  for (const event of ['UserPromptSubmit', 'PreToolUse', 'Stop']) {
    const r = g.hook('sub', event, {tool_name: 'AskUserQuestion', tool_input: {questions: 'none'}});
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], event);
  }
});

test('config: on and days are settable and checked; a wrong value leaves the register off', () => {
  assert.strictEqual(rules.setKey({}, 'questionRegister.on', true).questionRegister.on, true);
  assert.strictEqual(rules.setKey({}, 'questionRegister.days', 3).questionRegister.days, 3);
  assert.throws(() => rules.setKey({}, 'questionRegister.on', 'yes'), /true or false/);
  assert.throws(() => rules.setKey({}, 'questionRegister.days', 0), /1 to 30/);
  assert.throws(() => rules.setKey({}, 'questionRegister', {on: true}), /not a plain setting/);
  assert.strictEqual(rules.configProblems({questionRegister: {on: 'yes', days: 99}}).length, 2);
  assert.strictEqual(rules.questionRegisterDays({questionRegister: {days: 99}}), 7);
  const g = new Garden({questionRegister: {on: 'yes'}});
  g.chat('sub'); g.turn('sub', 'human', 'start'); g.box('sub', 'A or B?', ['A', 'B']); g.stop('sub');
  assert.ok(!fs.existsSync(path.join(g.root, '.cadence', 'hooks', 'questions')));
});

test('plain text: only a question that ends the last message counts', () => {
  assert.strictEqual(reg.trailingQuestion('Done.\n\nThe file is ready. Shall I use the short form?'), 'Shall I use the short form?');
  assert.strictEqual(reg.trailingQuestion('Use v1.2 or v1.3?'), 'Use v1.2 or v1.3?');
  assert.strictEqual(reg.trailingQuestion('Which one? I used the first.'), null);
  assert.strictEqual(reg.trailingQuestion('See:\n```\nwhy?\n```'), null);
  assert.strictEqual(reg.trailingQuestion(''), null);
  assert.strictEqual(reg.asksBack('What is the difference?'), true);
  assert.strictEqual(reg.asksBack('Yes, but can you rename it?'), false);
  assert.strictEqual(reg.asksBack('Blue'), false);
  assert.strictEqual(reg.asksBack('Which shade? And what does it cost?'), true);
  assert.strictEqual(reg.asksBack('I live in the north. Can you check the date?'), false);
});
