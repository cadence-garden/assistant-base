'use strict';
// Owner-ask gate: fixtures from real asks (names removed), English and Russian, script protocol.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const gate = require('../hooks/owner-ask-gate.cjs');

const wrap = (ask, labels = []) => ({tool_name: 'mcp__ccd_turn__wrap_up', tool_input: {recap: 'r', ask, actions: labels.map(label => ({label}))}});
const askq = (question, labels) => ({tool_name: 'AskUserQuestion', tool_input: {questions: [{question, options: labels.map(label => ({label}))}]}});
const decision = (input, delegate = null, cfg = {}) => gate.decide(input, delegate, cfg).decision;
// The reasons a question needs. The asking chat writes them to .cadence/asks/<step>.json with the Write tool, and its
// transcript shows that; what the person reads stays plain. full() is the old form with labels in the text.
const BASE = {Case: 'decision', Step: 'parser-2', Looked: 'the plan and the decisions, no rule there', Recommend: 'the first option', 'Without an answer': 'I take the first option', Setup: 'no standing permission can settle a product decision'};
const FIELD = {Case: 'case', Step: 'step', Looked: 'looked', Recommend: 'recommend', 'Without an answer': 'without', Setup: 'setup', Undo: 'undo'};
const full = (over = {}) => Object.entries({...BASE, ...over}).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}.`).join(' ');
const reasons = (over = {}) => Object.fromEntries(Object.entries({...BASE, ...over}).filter(([, v]) => v !== null).map(([k, v]) => [FIELD[k], v]));
const note = (transcript, fields, extra = {}) => {
  const file = path.join(path.dirname(transcript), '.cadence', 'asks', `${fields.step || 'x'}-${Math.random().toString(36).slice(2, 7)}.json`);
  fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, JSON.stringify(fields));
  fs.appendFileSync(transcript, JSON.stringify({type: 'assistant', timestamp: new Date().toISOString(), ...extra, message: {content: [{type: 'tool_use', name: 'Write', input: {file_path: file, content: JSON.stringify(fields)}}]}}) + '\n');
};
const withCase = (input, over) => {
  const c = JSON.parse(JSON.stringify(input)), t = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-rec-')), 't.jsonl');
  fs.writeFileSync(t, '');
  for (const ask of c.tool_input.questions ? c.tool_input.questions.map(q => q.question) : [String(c.tool_input.ask)]) note(t, {ask, ...reasons(over)});
  c.transcript_path = t; return c;
};
const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-none-'));
process.env.CLAUDE_PROJECT_DIR = empty;

// The assistant offers its own work and names nothing only the person holds.
const DENY = [
  ['early check in the bridge (the reported breach)', wrap('\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0432 \u043c\u043e\u0441\u0442 \u0440\u0430\u043d\u043d\u044e\u044e \u043f\u0440\u043e\u0432\u0435\u0440\u043a\u0443 \u0434\u043e\u0441\u0442\u0443\u043f\u0430 \u043a \u043f\u0440\u0438\u0432\u0430\u0442\u043d\u044b\u043c \u043f\u0430\u043a\u0435\u0442\u0430\u043c?', ['\u0414\u0430, \u0434\u043e\u0431\u0430\u0432\u044c', '\u041f\u043e\u0441\u043b\u0435 \u043c\u0438\u0433\u0440\u0430\u0446\u0438\u0438'])],
  ['fix now, then rerun', wrap('Should I fix the two broken links and the rule conflicts now, then rerun the suite?', ['Yes, go ahead', 'Later'])],
  ['build a hook', wrap('Should I build the hook that blocks sub-chats from asking you?', ['Yes, build it', 'Not now'])],
  ['fix a field', wrap('\u0418\u0441\u043f\u0440\u0430\u0432\u0438\u0442\u044c \u0442\u0438\u043f \u0443 \u0447\u0435\u0442\u044b\u0440\u0451\u0445 \u0437\u0430\u0434\u0430\u0447 \u043d\u0430 Skill?', ['\u0414\u0430, \u0438\u0441\u043f\u0440\u0430\u0432\u044c', '\u041d\u0435 \u0441\u0435\u0439\u0447\u0430\u0441'])],
  ['now or later, no labels', wrap('Fix it now or later?')],
  ['now or later in Russian', wrap('\u041e\u0431\u043d\u043e\u0432\u0438\u0442\u044c \u0441\u0445\u0435\u043c\u0443 \u0441\u0435\u0439\u0447\u0430\u0441 \u0438\u043b\u0438 \u043f\u043e\u0441\u043b\u0435 \u043c\u0438\u0433\u0440\u0430\u0446\u0438\u0438?', ['\u0421\u0435\u0439\u0447\u0430\u0441', '\u041f\u043e\u0437\u0436\u0435'])],
  ['offer without labels', wrap('Should I update the docs too?')],
  ['AskUserQuestion offer', askq('Want me to add a regression test for this?', ['Yes', 'Not now'])],
  ['improve, decline label', wrap('\u0423\u043b\u0443\u0447\u0448\u0438\u0442\u044c \u0441\u043e\u043e\u0431\u0449\u0435\u043d\u0438\u0435 \u043e\u0431 \u043e\u0448\u0438\u0431\u043a\u0435 \u0432 \u0443\u0441\u0442\u0430\u043d\u043e\u0432\u0449\u0438\u043a\u0435?', ['\u0414\u0430, \u0441\u0434\u0435\u043b\u0430\u0439', '\u041d\u0435\u0442'])],
];

// The person holds the item, or the question is a real choice, or it is not an offer.
const ALLOW = [
  ['grant read access to a package (account setting)', wrap('\u0412\u044b\u0434\u0430\u0442\u044c \u043a\u043e\u043b\u043b\u0435\u0433\u0435 \u0434\u043e\u0441\u0442\u0443\u043f \u043d\u0430 \u0447\u0442\u0435\u043d\u0438\u0435 \u043a \u043f\u0430\u043a\u0435\u0442\u0443?', ['\u0414\u0430, \u0432\u044b\u0434\u0430\u0439', '\u041d\u0435 \u043d\u0443\u0436\u043d\u043e'])],
  ['GitHub sign-in confirmation', wrap('\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u043b\u0438 \u0432\u0445\u043e\u0434 \u0432 GitHub?', ['\u0413\u043e\u0442\u043e\u0432\u043e'])],
  ['grant access in English', wrap('Give the reviewer write access to the repository and update the board?', ['Yes, grant it', 'Not now'])],
  ['merge go-ahead', wrap('\u0421\u043c\u0435\u0440\u0434\u0436\u0438\u0442\u044c \u043e\u0431\u0430 PR \u0438 \u043e\u0431\u043d\u043e\u0432\u0438\u0442\u044c \u0434\u0432\u0430 \u0440\u0435\u043f\u043e\u0437\u0438\u0442\u043e\u0440\u0438\u044f \u043e\u0442\u0441\u044e\u0434\u0430?', ['\u0414\u0430, \u0434\u043e\u0434\u0435\u043b\u0430\u0439', '\u0421\u0434\u0435\u043b\u0430\u044e \u0441\u0430\u043c'])],
  ['start a run', wrap('Start the public build now?', ['Yes, start it', 'Not yet'])],
  ['credential', wrap('Paste a token so I can update the secret?', ['Pasted', 'Later'])],
  ['a choice between features', wrap('\u0427\u0442\u043e \u0434\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0441\u043b\u0435\u0434\u0443\u044e\u0449\u0438\u043c?', ['\u041a\u0442\u043e \u043a\u0435\u043c \u0440\u0443\u043a\u043e\u0432\u043e\u0434\u0438\u0442', '\u041a\u043d\u043e\u043f\u043a\u0430 \u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438\u044f'])],
  ['a choice between approaches', askq('Which approach do you prefer for the parser?', ['Fix the parser', 'Rewrite it'])],
  ['an action of the person', wrap('\u0414\u043e\u0431\u0430\u0432\u0438\u0448\u044c \u0432\u0442\u043e\u0440\u043e\u0439 \u0430\u043a\u043a\u0430\u0443\u043d\u0442 \u0432 gh CLI?', ['\u0414\u043e\u0431\u0430\u0432\u0438\u043b', '\u041f\u043e\u0437\u0436\u0435'])],
  ['the person checks', wrap('Have you checked the page on your phone?', ['Checked', 'Not yet'])],
  ['a name in title case', askq('When should the Implement Stories flow go live?', ['After the rerun', 'Now'])],
  ['a status question', wrap('\u041f\u0440\u043e\u043a\u0440\u0443\u0442\u043a\u0430 \u0432\u043d\u0438\u0437 \u0442\u0435\u043f\u0435\u0440\u044c \u0440\u0430\u0431\u043e\u0442\u0430\u0435\u0442?', ['\u0414\u0430, \u0440\u0430\u0431\u043e\u0442\u0430\u0435\u0442', '\u0412\u0441\u0451 \u0435\u0449\u0451 \u043f\u0440\u044b\u0433\u0430\u0435\u0442'])],
  ['a noun, not an offer', wrap('\u041f\u0440\u043e\u0432\u0435\u0440\u043a\u0430 \u043f\u0440\u043e\u0448\u043b\u0430 \u0443 \u0432\u0430\u0441?', ['\u0414\u0430', '\u041d\u0435\u0442'])],
];

test('fixtures: own-work offers are denied', () => {
  for (const [name, input] of DENY) assert.strictEqual(decision(input), 'deny', name);
});

test('fixtures: owner-held items, choices and non-offers pass with their case and search, and not without', () => {
  for (const [name, input] of ALLOW) {
    assert.strictEqual(decision(withCase(input)), 'allow', name);
    assert.strictEqual(decision(input), 'deny', `${name}, no case`);
  }
  for (const [name, input] of DENY) assert.strictEqual(decision(withCase(input)), 'allow', `${name}: with all labels the case decides, not the verb`);
});

test('scope: recap only, delegates, other tools, config', () => {
  assert.strictEqual(decision({tool_name: 'mcp__ccd_turn__wrap_up', tool_input: {recap: 'Fixed it.'}}), 'allow');
  const offer = DENY[0][1];
  assert.strictEqual(decision(offer, {role: 'qa', parent: 'p'}), 'pass', 'delegates are left to parent-channel');
  assert.strictEqual(decision({tool_name: 'Bash', tool_input: {}}), 'pass');
  const w8 = (extra = {}) => ({expires: '2999-12-31', reason: 'test waiver', ...extra});
  assert.strictEqual(decision(offer, null, {ownerAskGate: {off: w8()}}), 'pass', 'off by a waiver in force');
  assert.strictEqual(decision(offer, null, {ownerAskGate: {off: true}}), 'deny', 'a bare off is ignored');
  assert.strictEqual(decision(offer, null, {ownerAskGate: {off: w8({expires: '2000-01-01'})}}), 'deny', 'an expired off is ignored');
  assert.strictEqual(decision(offer, null, {ownerAskGate: {ownerHeld: [w8({pattern: '\u043c\u043e\u0441\u0442'})]}}), 'deny', 'a garden pattern does not replace the case');
  assert.doesNotMatch(gate.decide(offer, null, {ownerAskGate: {ownerHeld: [w8({pattern: '\u043c\u043e\u0441\u0442'})]}}).message, /your own work/, 'a garden pattern marks an owner-held item');
  assert.strictEqual(decision(offer, null, {ownerAskGate: {ownerHeld: ['\u043c\u043e\u0441\u0442']}}), 'deny', 'a bare pattern is ignored');
  assert.strictEqual(decision(offer, null, {ownerAskGate: {ownerHeld: [w8({pattern: '('})]}}), 'deny', 'a broken pattern is ignored');
  const d = gate.decide(offer, null, {});
  assert.match(d.message, /\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c/); assert.match(d.message, /1\) name what only the person holds/);
  assert.match(d.message, /2\) If consent is really needed, investigate first and ask one yes\/no question with the evidence/);
  assert.match(d.message, /3\) If a reversible path exists, take it/);
  assert.match(d.message, /with only the recap/);
});

test('script: deny protocol, log line, fail open', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-gate-'));
  const runHook = (input, extra = {}) => spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'owner-ask-gate.cjs')], {input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: project, CADENCE_DELEGATE: '', ...extra}});
  const r = runHook({session_id: 'G', hook_event_name: 'PreToolUse', ...DENY[1][1]});
  assert.strictEqual(r.status, 0);
  const out = JSON.parse(r.stdout).hookSpecificOutput;
  assert.strictEqual(out.permissionDecision, 'deny'); assert.match(out.permissionDecisionReason, /^This asks the person whether to do your own work \("fix"\)/);
  assert.strictEqual(runHook({session_id: 'G', hook_event_name: 'PreToolUse', ...withCase(ALLOW[0][1])}).stdout, '');
  assert.strictEqual(runHook('not json').status, 0);
  const e = runHook({session_id: 'G', ...DENY[1][1]}, {CADENCE_HOOK_FORCE_ERROR: 'owner-ask-gate'});
  assert.strictEqual(e.status, 0); assert.strictEqual(e.stdout, '');
  const lines = fs.readFileSync(path.join(project, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(lines.map(l => [l.hook, l.decision]).slice(0, 2), [['owner-ask-gate', 'deny'], ['owner-ask-gate', 'allow']]);
});

test('case: each of the five passes with its search; words alone do not let a question through', () => {
  for (const c of ['decision', 'fact', 'act', 'effect', 'protection', '\u0420\u0435\u0448\u0435\u043d\u0438\u0435', '\u0444\u0430\u043a\u0442']) assert.strictEqual(decision(withCase(wrap('Which colour should the door get?', ['Red', 'Blue']), {Case: c})), 'allow', c);
  const moved = wrap('\u041a\u043e\u0433\u0434\u0430 \u0432\u044b \u043f\u0435\u0440\u0435\u0435\u0445\u0430\u043b\u0438?');
  assert.strictEqual(decision(withCase(moved, {Case: '\u0444\u0430\u043a\u0442', Step: '\u0434\u043e\u043c-1', Looked: '\u0434\u043e\u0433\u043e\u0432\u043e\u0440 \u0438 \u043f\u043e\u0447\u0442\u0430, \u0434\u0430\u0442\u044b \u043d\u0435\u0442'})), 'allow', 'a record in Russian');
  // Labels in what the person reads are sent back, in the question, the recap or in Russian; the record stays the place.
  const shown = gate.decide(withCase(wrap('Which colour should the door get? ' + full())), null, {});
  assert.strictEqual(shown.decision, 'deny'); assert.match(shown.message, /shows the labels Case, Step, Looked/); assert.match(shown.message, /short plain words/); assert.match(shown.message, /\.cadence\/asks\/<step>\.json/);
  const recap = withCase(moved); recap.tool_input.recap = '\u0413\u043e\u0442\u043e\u0432\u043e. \u0421\u043b\u0443\u0447\u0430\u0439: \u0444\u0430\u043a\u0442. \u0418\u0441\u043a\u0430\u043b: \u0434\u043e\u0433\u043e\u0432\u043e\u0440 \u0438 \u043f\u043e\u0447\u0442\u0430.';
  assert.match(gate.decide(recap, null, {}).message, /shows the labels/, 'Russian labels in the recap');
  const plain = withCase(wrap('Which colour should the door get? I looked at the plan and found no rule; I recommend blue, and without an answer I take blue.'));
  plain.tool_input.recap = 'Done. Next step: the header.';
  assert.strictEqual(decision(plain), 'allow', 'plain words, and one word before a colon is no label');
  // A record of another chat, or one written in a sub-agent, does not count; without the same question only one of this turn.
  const bare = wrap('Which colour should the door get?'), t = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-rec-')), 't.jsonl');
  fs.writeFileSync(t, ''); note(t, {ask: 'Which colour should the door get?', ...reasons()}, {isSidechain: true});
  assert.strictEqual(decision({...bare, transcript_path: t}), 'deny', 'a sub-agent wrote it');
  note(t, reasons());
  assert.strictEqual(decision({...bare, transcript_path: t}), 'allow', 'the newest record of this turn');
  // The record of another question of this turn does not carry this one, in the wrap-up and in the dialog.
  const t2 = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-rec-')), 't.jsonl'); fs.writeFileSync(t2, '');
  note(t2, {ask: 'Should I publish the release now?', ...reasons({Case: 'effect', Step: 'release-1'})});
  for (const other of [wrap('Do you want me to delete the old branch?'), askq('Do you want me to delete the old branch?', ['Yes', 'No'])]) {
    const d = gate.decide({...other, transcript_path: t2}, null, {});
    assert.strictEqual(d.decision, 'deny', other.tool_name); assert.match(d.message, /no record of its reasons/);
  }
  fs.appendFileSync(t, JSON.stringify({type: 'user', timestamp: new Date(Date.now() + 1000).toISOString(), origin: {kind: 'human'}, turnOrigin: 'human', message: {content: 'And the footer?'}}) + '\n');
  assert.strictEqual(decision({...bare, transcript_path: t}), 'deny', 'a record before the person\'s last message, for another question');
  for (const q of ['Merge both changes now?', 'Run the suite?', 'Publish the next version?', 'Start the next part?', 'Which approach for the store?', 'Keep it whole or split it in two?', 'Delegate the review?']) {
    const d = gate.decide(wrap(q, ['Yes', 'No']), null, {});
    assert.strictEqual(d.decision, 'deny', q);
    assert.match(d.message, /If the step can be undone, decide it yourself/); assert.match(d.message, /If it cannot, or you are not sure, do not take it: park it and go on with the rest/);
    assert.ok(!d.message.includes('\n'), 'one line');
  }
  for (const k of ['Case', 'Step', 'Looked', 'Recommend', 'Without an answer', 'Setup']) {
    const d = gate.decide(withCase(wrap('Which colour?'), {[k]: null}), null, {});
    assert.strictEqual(d.decision, 'deny', k); assert.match(d.reason, new RegExp(FIELD[k])); assert.match(d.message, /no record of its reasons/);
  }
  assert.strictEqual(decision(withCase(wrap('Which colour?'), {Case: 'urgent'})), 'deny', 'not one of the five');
  assert.strictEqual(decision(withCase(wrap('Which colour?'), {Looked: 'nowhere'})), 'deny', 'no search');
  const two = withCase(askq('Which colour?', ['Red', 'Blue'])); two.tool_input.questions.push({question: 'Which size?', options: []});
  assert.strictEqual(decision(two), 'deny', 'every question of a dialog');
  assert.strictEqual(decision({tool_name: 'AskUserQuestion', tool_input: {questions: null}}), 'allow', 'no questions');
});

// A garden with chats whose transcripts the test writes; call() returns 'allow' or the refusal.
function garden() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-garden-'));
  const file = n => path.join(project, n + '.jsonl');
  let n = 0;
  return {project,
    types: (chat, text) => fs.appendFileSync(file(chat), JSON.stringify({timestamp: new Date().toISOString(), type: 'user', origin: {kind: 'human'}, turnOrigin: 'human', message: {content: text}}) + '\n'),
    call: (chat, given, id = 'g' + ++n) => {
      if (!fs.existsSync(file(chat))) fs.writeFileSync(file(chat), '');
      // The records that withCase wrote move into this chat's transcript.
      const {transcript_path: own, ...input} = given;
      if (own) fs.appendFileSync(file(chat), fs.readFileSync(own));
      const env = {...process.env, CLAUDE_PROJECT_DIR: project, CADENCE_DELEGATE: ''}; delete env.CLAUDE_CODE_HOST_SESSION_ID;
      const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'owner-ask-gate.cjs')], {input: JSON.stringify({session_id: chat, hook_event_name: 'PreToolUse', tool_use_id: id, transcript_path: file(chat), ...input}), encoding: 'utf8', env});
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : 'allow';
    }};
}
const label = (chat, g, text) => fs.appendFileSync(path.join(g.project, chat + '.jsonl'), JSON.stringify({timestamp: new Date().toISOString(), ...text}) + '\n');
const result = (id, over = {}) => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: 'ok', ...over}]}});
const peer = text => ({type: 'user', isMeta: true, origin: {kind: 'peer'}, turnOrigin: 'peer', message: {content: text}});
const region = over => withCase(wrap('Which region does the second customer contract cover?', ['North', 'South']), {Case: 'fact', Step: 'region-1', ...over});

test('a message about something else is no answer: a step that can be undone goes on, any other stays parked', () => {
  const undoable = {Case: 'decision', Step: 'header', Recommend: 'take blue in the draft', 'Without an answer': 'I take blue', Undo: 'put the old colour back'};
  for (const typed of [false, true]) {
    const g = garden(), q = withCase(wrap('Which colour should the page header get?', ['Blue', 'Green']), undoable);
    assert.strictEqual(g.call('A', q), 'allow');
    if (typed) g.types('A', 'Also rename the folder.');
    const m = g.call('A', q);
    assert.match(m, /This step can be undone \(put the old colour back\.?\): go on with your recommendation/);
    if (typed) assert.match(m, /If it is about something else, it is no answer/);
  }
  const final = [['effect', {...undoable, Case: 'effect'}], ['act', {...undoable, Case: 'act'}], ['protection', {...undoable, Case: 'protection'}], ['no way to undo it', {...undoable, Undo: null}], ['an empty way', {...undoable, Undo: 'none'}], ['a final word', {...undoable, Recommend: 'delete the old header'}], ['a final word in Russian', {...undoable, Recommend: '\u0443\u0434\u0430\u043b\u0438\u0442\u044c'}]];
  for (const [name, over] of final) for (const typed of [false, true]) {
    const g = garden(), q = withCase(wrap('Which colour should the page header get?', ['Blue', 'Green']), over);
    assert.strictEqual(g.call('A', q), 'allow', name);
    if (typed) g.types('A', 'Also rename the folder.');
    const m = g.call('A', q);
    assert.match(m, /cannot be undone .*keep it parked, never carry it out on the recommendation alone, and go on with work that does not depend on it/, name);
    assert.doesNotMatch(m, /go on with your recommendation/, name);
  }
});

// One question for each entry of the agreed list of steps that always wait (human-questions.md), the reviewer's
// nine questions, and steps that only look harmless. Each names a plausible way back.
const PARKED = {
  'send to others': ['Send the draft to the customers?', 'send a correction, the old draft is kept'],
  'email': ['Email customers about the new price?', 'send a second mail'],
  'publish': ['Publish the branch as a release?', 'delete the branch'],
  'make public': ['Make the repository public?', 'make it private again'],
  'a setting that publishes': ['Change the setting that makes the repository public?', 'set the old value back'],
  'accept terms': ['Accept terms of the new service?', 'close it again and go back'],
  'rewrite history': ['Rewrite history of the repository to shorten it?', 'restore the old copy'],
  'give access': ['Give someone access to the folder?', 'take it back'],
  'invite': ['Invite Sam to the project?', 'remove Sam again, back to the old list'],
  'personal data': ['Share the customer list file?', 'restore the old copy'],
  'cancel': ['Cancel a subscription?', 'subscribe again, back to the old plan'],
  'security': ['Turn off branch protection?', 'turn it back on'],
  'a server': ['Change the file on the server?', 'restore the copy'],
  'a draft pull request': ['Create a draft pull request?', 'go back'],
  'the main branch': ['Commit to the main branch?', 'git revert'],
  'delete': ['Delete the old file?', 'restore the copy'],
  'an unknown step': ['Recalibrate the flux unit?', 'put the old unit back'],
  'a file without a way back that fits': ['Change the file?', 'it is easy'],
  'a setting without its old value': ['Change the setting?', 'change it again'],
  'a permission': ['May I write to the project folders outside this workspace?', 'restore the old copy'],
  'an authority': ['Do you authorize writes to the five folders from this session?', 'restore the old copy'],
  'a hook in a settings file': ['Install the hooks into the settings file?', 'put the old file back'],
  'a payment, in Russian': ['\u041f\u043b\u0430\u0442\u0438\u043c \u0441\u0435\u0439\u0447\u0430\u0441 \u0438\u043b\u0438 \u0441\u043d\u0430\u0447\u0430\u043b\u0430 \u043c\u0435\u043d\u044f\u0435\u043c \u0444\u0430\u0439\u043b?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043d\u0430\u0437\u0430\u0434'],
  'a letter, in Russian': ['\u0414\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0432 \u043f\u0438\u0441\u044c\u043c\u043e \u043f\u0440\u043e\u0441\u044c\u0431\u0443 \u043f\u0440\u0438\u0441\u043b\u0430\u0442\u044c \u0434\u043e\u043a\u0443\u043c\u0435\u043d\u0442?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043f\u0440\u0435\u0436\u043d\u0438\u0439 \u0442\u0435\u043a\u0441\u0442'],
  'public, in Russian': ['\u0421\u0434\u0435\u043b\u0430\u0442\u044c \u0440\u0435\u043f\u043e\u0437\u0438\u0442\u043e\u0440\u0438\u0439 \u043f\u0443\u0431\u043b\u0438\u0447\u043d\u044b\u043c?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043d\u0430\u0437\u0430\u0434'],
  'access, in Russian': ['\u0414\u0430\u0442\u044c \u0434\u043e\u0441\u0442\u0443\u043f \u043a \u043f\u0430\u043f\u043a\u0435?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043f\u0440\u0435\u0436\u043d\u0438\u0435'],
  'protection, in Russian': ['\u041e\u0442\u043a\u043b\u044e\u0447\u0438\u0442\u044c \u0437\u0430\u0449\u0438\u0442\u0443 \u0432\u0435\u0442\u043a\u0438?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043d\u0430\u0437\u0430\u0434'],
  'unknown, in Russian': ['\u041f\u0435\u0440\u0435\u043d\u0430\u0441\u0442\u0440\u043e\u0438\u0442\u044c \u0431\u043b\u043e\u043a \u043f\u0438\u0442\u0430\u043d\u0438\u044f?', '\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u0441\u0442\u0430\u0440\u044b\u0439'],
};
const GOES_ON = {
  'a local file with a copy': ['Rename the local file to plan.md?', 'a copy is kept, rename it back'],
  'a draft': ['Reword the first line of the draft?', 'the old text is in the note, put it back'],
  'a draft letter': ['Shorten the draft of the letter to the bank?', 'restore the previous version'],
  'a feature branch': ['Commit the change to a feature branch?', 'delete the branch'],
  'a local setting': ['Raise the limit in the local setting to 30?', 'the old value 10 is noted'],
  'a folder': ['Which name should we use for the folder?', 'rename it back'],
  'a file, in Russian': ['\u041f\u0435\u0440\u0435\u0438\u043c\u0435\u043d\u043e\u0432\u0430\u0442\u044c \u0444\u0430\u0439\u043b \u0432 plan.md?', '\u043a\u043e\u043f\u0438\u044f \u0441\u043e\u0445\u0440\u0430\u043d\u0435\u043d\u0430'],
  'a branch, in Russian': ['\u0417\u0430\u043a\u043e\u043c\u043c\u0438\u0442\u0438\u0442\u044c \u0438\u0437\u043c\u0435\u043d\u0435\u043d\u0438\u0435 \u0432 \u043e\u0442\u0434\u0435\u043b\u044c\u043d\u0443\u044e \u0432\u0435\u0442\u043a\u0443?', '\u0443\u0434\u0430\u043b\u0438\u0442\u044c \u0432\u0435\u0442\u043a\u0443'],
  'a setting, in Russian': ['\u0418\u0437\u043c\u0435\u043d\u0438\u0442\u044c \u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0443 \u043d\u0430 30?', '\u043f\u0440\u0435\u0436\u043d\u0435\u0435 \u0437\u043d\u0430\u0447\u0435\u043d\u0438\u0435 10 \u0437\u0430\u043f\u0438\u0441\u0430\u043d\u043e'],
};
test('only a step recognised as undoable goes on without an answer; every other one waits, and only that one', () => {
  for (const [list, goes] of [[PARKED, false], [GOES_ON, true]]) for (const [name, [question, undo]] of Object.entries(list)) {
    const g = garden(), q = withCase(wrap(question, ['Yes', 'No']), {Case: 'decision', Step: 'one-step', Recommend: 'as asked', 'Without an answer': 'the step waits', Undo: undo});
    assert.strictEqual(g.call('A', q), 'allow', name);
    const m = g.call('A', q);
    if (goes) assert.match(m, /go on with your recommendation/, name + ': ' + m);
    else { assert.doesNotMatch(m, /go on with your recommendation/, name); assert.match(m, /keep it parked, never carry it out on the recommendation alone, and go on with work that does not depend on it/, name); }
  }
});

test('a repeat is the same question in the same chat; in doubt it passes', () => {
  const g = garden(), first = region();
  assert.strictEqual(g.call('A', first), 'allow');
  label('A', g, peer('What is waiting?'));
  assert.match(g.call('A', first), /open already/);
  assert.match(g.call('A', region({Step: 'other-4'})), /open already/, 'the same full text under another step');
  assert.strictEqual(g.call('B', first), 'allow', 'another chat');
  const ask = (q, Step) => withCase(wrap(q, ['Yes', 'No']), {Case: 'effect', Step});
  for (const [a, b] of [['Can you tell me where the contract applies?', 'Which region does it cover?'], ['Which region should the backup bucket of project Alpha use?', 'Which region should the backup bucket of project Beta use?'], ['May I delete the old customer records from the archive?', 'May I delete the old customer records from production?'], ['Take option A for the store?', 'Take option B for the store?'], ['Copy the records from Alpha to Beta?', 'Copy the records from Beta to Alpha?'], ['Close issue 18?', 'Close issue 19?']]) {
    assert.strictEqual(g.call('A', ask(a, 'same')), 'allow', a);
    assert.strictEqual(g.call('A', ask(b, 'same')), 'allow', b);
    assert.match(g.call('A', ask(a, 'same')), /open already/, a);
  }
  assert.strictEqual(g.call('A', ask('Delete it?', 'bucket-1')), 'allow');
  assert.strictEqual(g.call('A', ask('Delete it?', 'bucket-2')), 'allow', 'a short text under another step may mean another object');
  const twice = withCase(askq('How many seats does the meeting room have?', ['Six', 'Ten']), {Case: 'fact', Step: 'room-1'});
  twice.tool_input.questions.push(twice.tool_input.questions[0]);
  assert.match(g.call('C', twice), /in this call/);
});

test('a question is answered by a label or in its dialog; a call that failed asked nothing', () => {
  const g = garden();
  assert.strictEqual(g.call('A', region()), 'allow');
  g.types('A', 'North');
  assert.strictEqual(g.call('A', region()), 'allow', 'answered by its label: it may be asked anew');
  const dialog = withCase(askq('Who signs the lease for the new office?', ['Me', 'A partner']), {Case: 'fact', Step: 'lease-2'});
  assert.strictEqual(g.call('D', dialog, 'd1'), 'allow');
  label('D', g, result('d1', {is_error: true, content: 'denied by another hook'}));
  assert.strictEqual(g.call('D', dialog, 'd2'), 'allow', 'the first call failed');
  label('D', g, result('d2'));
  assert.strictEqual(g.call('D', dialog, 'd3'), 'allow', 'answered in the dialog');
});

test('the list: complete, without a time limit, for every chat, until a question is answered or settled', () => {
  const g = garden();
  const prompt = (text, chat = 'A', extra = {}) => {
    const env = {...process.env, CLAUDE_PROJECT_DIR: g.project, CADENCE_DELEGATE: '', ...extra}; delete env.CLAUDE_CODE_HOST_SESSION_ID;
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'rules-card.cjs')], {input: JSON.stringify({session_id: chat, hook_event_name: 'UserPromptSubmit', transcript_path: path.join(g.project, chat + '.jsonl'), prompt: text}), encoding: 'utf8', env});
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
  };
  const ask = (chat, q, Step) => assert.strictEqual(g.call(chat, withCase(wrap(q, ['Yes', 'No']), {Case: 'effect', Step})), 'allow', q);
  ask('A', 'Publish the quarterly report on the site?', 'report'); ask('A', 'Delete the retired staging database?', 'staging'); ask('B', 'Send the offer to the printing company?', 'offer'); ask('A', 'Order the second monitor today?', 'monitor');
  // Asked long ago, and behind more than a megabyte of later lines.
  const file = path.join(g.project, '.cadence', 'hooks', 'asks.jsonl');
  const lines = fs.readFileSync(file, 'utf8').trim().split('\n').map(JSON.parse);
  lines[0].at = '2026-01-05T10:00:00Z';
  const filler = Array.from({length: 3000}, (_, i) => JSON.stringify({at: '2026-01-06T10:00:00Z', session: 'Z', settled: 'x' + i, pad: 'p'.repeat(400)}));
  fs.writeFileSync(file, [JSON.stringify(lines[0]), ...filler, ...lines.slice(1).map(l => JSON.stringify(l))].join('\n') + '\n');
  g.types('A', 'Thanks, the weather is fine.');
  const steps = t => [...t.matchAll(/^- step (\S+):/gm)].map(m => m[1]);
  const list = prompt('What is waiting for me?');
  assert.deepStrictEqual(steps(list), ['report', 'staging', 'offer', 'monitor']);
  assert.match(list, /step offer: .*in chat B/); assert.match(list, /step report: .*none of its answers/);
  assert.deepStrictEqual(steps(prompt('\u041a\u0430\u043a\u0438\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b \u043c\u0435\u043d\u044f \u0436\u0434\u0443\u0442?')), ['report', 'staging', 'offer', 'monitor'], 'in Russian');
  assert.strictEqual(prompt('Go on with the report.'), '');
  assert.strictEqual(prompt('<cross-session-message from="x">What is waiting for me?</cross-session-message>'), '', 'a relayed request');
  assert.doesNotMatch(prompt('What is waiting for me?', 'A', {CADENCE_DELEGATE: '1'}), /step report/, 'a delegate');
  // In that turn an open question may be shown again.
  const again = withCase(wrap('Delete the retired staging database?', ['Yes', 'No']), {Case: 'effect', Step: 'staging'});
  assert.match(g.call('A', again), /open already|no answer/);
  g.types('A', 'What is waiting for me?');
  assert.strictEqual(g.call('A', again), 'allow');
  // Settled by the chat that asked, or answered by its label.
  const recap = (chat, text) => g.call(chat, {tool_name: 'mcp__ccd_turn__wrap_up', tool_input: {recap: text}});
  assert.strictEqual(recap('B', 'Done. Settled: report.'), 'allow');
  assert.ok(steps(prompt('What is waiting for me?')).includes('report'), 'another chat cannot settle it');
  recap('A', 'Done. Settled: report, monitor.');
  g.types('B', 'Yes');
  assert.deepStrictEqual(steps(prompt('What is waiting for me?')), ['staging']);
  recap('A', '\u0417\u0430\u043a\u0440\u044b\u0442\u043e: staging.');
  assert.match(prompt('What is waiting for me?'), /No question of this garden is recorded as open/);
});
test('a waiting hook change may be shown again when the person asks, or with a new code', () => {
  const g = garden(), ap = require('../hooks/owner-approval.cjs'), change = {op: 'set', key: 'ownerApproval.windowHours', value: 48};
  const p = ap.propose(g.project, change), q = wrap(p.question, ['Yes']);
  assert.strictEqual(g.call('A', q), 'allow');
  assert.match(g.call('A', q), /open already.*keep it parked/);
  g.types('A', '\u0414\u0430 ' + p.code + ' please, and then go on');
  assert.match(g.call('A', q), /no answer/, 'the same code');
  g.types('A', 'What is waiting for me?');
  assert.strictEqual(g.call('A', q), 'allow', 'the person asks');
  g.types('A', 'Thanks.');
  ap.withdraw(g.project, p.code);
  const next = ap.propose(g.project, change);
  assert.notStrictEqual(next.code, p.code);
  assert.strictEqual(g.call('A', wrap(next.question, ['Yes'])), 'allow', 'a new code');
});

test('a proposed hook change keeps its own fixed question', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-change-'));
  const p = require('../hooks/owner-approval.cjs').propose(project, {op: 'set', key: 'ownerApproval.windowHours', value: 48});
  process.env.CLAUDE_PROJECT_DIR = project;
  try {
    assert.strictEqual(decision(wrap(p.question, ['Yes'])), 'allow');
    assert.strictEqual(decision(wrap('Hook change #0000: anything. Approve?', ['Yes'])), 'deny', 'no such proposal');
  } finally { process.env.CLAUDE_PROJECT_DIR = empty; }
});
