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
// The labels a question needs; a wrap-up may carry them in its recap.
const full = (over = {}) => Object.entries({Case: 'decision', Step: 'parser-2', Looked: 'the plan and the decisions, no rule there', Recommend: 'the first option', 'Without an answer': 'I take the first option', ...over}).filter(([, v]) => v !== null).map(([k, v]) => `${k}: ${v}.`).join(' ');
const withCase = (input, over) => { const c = JSON.parse(JSON.stringify(input)); if (c.tool_input.recap) c.tool_input.recap += ' ' + full(over); else for (const q of c.tool_input.questions) q.question += ' ' + full(over); return c; };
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
  for (const [name, input] of DENY) assert.strictEqual(decision(withCase(input)), 'deny', `${name}: a case does not turn own work into a question`);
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
  assert.strictEqual(decision(withCase(offer), null, {ownerAskGate: {ownerHeld: [w8({pattern: '\u043c\u043e\u0441\u0442'})]}}), 'allow', 'a garden pattern marks an owner-held item');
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
  assert.strictEqual(decision({tool_name: 'mcp__ccd_turn__wrap_up', tool_input: {recap: '\u0413\u043e\u0442\u043e\u0432\u043e. \u0421\u043b\u0443\u0447\u0430\u0439: \u0444\u0430\u043a\u0442. \u0428\u0430\u0433: \u0434\u043e\u043c-1. \u0418\u0441\u043a\u0430\u043b: \u0434\u043e\u0433\u043e\u0432\u043e\u0440 \u0438 \u043f\u043e\u0447\u0442\u0430, \u0434\u0430\u0442\u044b \u043d\u0435\u0442. \u0421\u043e\u0432\u0435\u0442\u0443\u044e: \u0432\u0437\u044f\u0442\u044c \u043c\u0430\u0439. \u0411\u0435\u0437 \u043e\u0442\u0432\u0435\u0442\u0430: \u0431\u0435\u0440\u0443 \u043c\u0430\u0439.', ask: '\u041a\u043e\u0433\u0434\u0430 \u0432\u044b \u043f\u0435\u0440\u0435\u0435\u0445\u0430\u043b\u0438?'}}), 'allow', 'Russian labels');
  assert.strictEqual(decision(wrap('Which colour should the door get? ' + full())), 'allow', 'labels in the question itself');
  for (const q of ['Merge both changes now?', 'Run the suite?', 'Publish the next version?', 'Start the next part?', 'Which approach for the store?', 'Keep it whole or split it in two?', 'Delegate the review?']) {
    const d = gate.decide(wrap(q, ['Yes', 'No']), null, {});
    assert.strictEqual(d.decision, 'deny', q);
    assert.match(d.message, /^Decide this yourself, record the choice and how to undo it, and go on/);
    assert.ok(!d.message.includes('\n'), 'one line');
  }
  for (const k of ['Case', 'Step', 'Looked', 'Recommend', 'Without an answer']) {
    const d = gate.decide(withCase(wrap('Which colour?'), {[k]: null}), null, {});
    assert.strictEqual(d.decision, 'deny', k); assert.match(d.reason, new RegExp(k));
  }
  assert.strictEqual(decision(withCase(wrap('Which colour?'), {Case: 'urgent'})), 'deny', 'not one of the five');
  assert.strictEqual(decision(withCase(wrap('Which colour?'), {Looked: 'nowhere'})), 'deny', 'no search');
  const two = askq('Which colour? ' + full(), ['Red', 'Blue']); two.tool_input.questions.push({question: 'Which size?', options: []});
  assert.strictEqual(decision(two), 'deny', 'every question of a dialog');
  assert.strictEqual(decision({tool_name: 'AskUserQuestion', tool_input: {questions: null}}), 'allow', 'no questions');
});

test('repeats: the same question is asked once, until it is answered; the list only on the typed request', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-once-'));
  const file = n => path.join(project, n + '.jsonl');
  const add = (chat, ...es) => fs.appendFileSync(file(chat), es.map(e => JSON.stringify({timestamp: new Date().toISOString(), ...e}) + '\n').join(''));
  const person = text => ({type: 'user', origin: {kind: 'human'}, turnOrigin: 'human', message: {content: text}});
  const peer = text => ({type: 'user', isMeta: true, origin: {kind: 'peer'}, turnOrigin: 'peer', message: {content: text}});
  const result = (id, over = {}) => ({type: 'user', message: {content: [{type: 'tool_result', tool_use_id: id, content: 'ok', ...over}]}});
  let n = 0;
  const call = (chat, input, id = 't' + ++n) => {
    if (!fs.existsSync(file(chat))) fs.writeFileSync(file(chat), '');
    const env = {...process.env, CLAUDE_PROJECT_DIR: project, CADENCE_DELEGATE: ''}; delete env.CLAUDE_CODE_HOST_SESSION_ID;
    const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'owner-ask-gate.cjs')], {input: JSON.stringify({session_id: chat, hook_event_name: 'PreToolUse', tool_use_id: id, transcript_path: file(chat), ...input}), encoding: 'utf8', env});
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : 'allow';
  };
  const region = (ask, over = {}) => withCase(wrap(ask, ['North', 'South']), {Case: 'fact', Step: 'region-1', ...over});
  const first = 'Which region does the second customer contract cover?';
  add('A', person('Go on with the contract.'));
  assert.strictEqual(call('A', region(first), 'q1'), 'allow');
  add('A', result('q1'), peer('What is waiting?'));
  assert.match(call('A', region(first)), /open already/, 'same words');
  assert.match(call('A', region('Can you tell me where it applies?')), /open already/, 'other words, same step');
  assert.match(call('A', region('The second customer contract covers which region?', {Step: 'contract-9'})), /open already/, 'reworded, other step');
  assert.match(call('B', region(first, {Step: 'other-4'})), /Another chat asked this question already, and it is open there/, 'another chat');
  assert.strictEqual(call('A', region('When did the lease start?', {Step: 'lease-1'}), 'q2'), 'allow', 'a different question');

  add('A', person('What is waiting for me?'));
  assert.strictEqual(call('A', region(first)), 'allow', 'the list, after the typed request');
  add('A', peer('What is waiting for the person?'));
  assert.match(call('A', region(first)), /open already/, 'a relayed request does not count');
  add('A', person('\u041a\u0430\u043a\u0438\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b \u043c\u0435\u043d\u044f \u0436\u0434\u0443\u0442?'));
  assert.strictEqual(call('A', region(first)), 'allow', 'the request in Russian');

  add('A', person('Also rename the folder.'));
  assert.match(call('A', region(first)), /The person replied after this question/, 'an unrelated reply does not ask for a repeat');
  assert.strictEqual(call('A', region('Is the northern office part of it too?'), 'q3'), 'allow', 'a follow-up of the replied step');
  add('A', person('North'));
  assert.strictEqual(call('A', region(first)), 'allow', 'answered by its label: a new question may come');

  const dialog = withCase(askq('Who signs the lease for the new office?', ['Me', 'A partner']), {Case: 'fact', Step: 'lease-2'});
  assert.strictEqual(call('A', dialog, 'q4'), 'allow');
  add('A', result('q4', {is_error: true, content: 'denied by another hook'}));
  assert.strictEqual(call('A', dialog, 'q5'), 'allow', 'a call that failed asked nothing');
  add('A', result('q5'));
  assert.strictEqual(call('A', dialog, 'q6'), 'allow', 'answered in the dialog');
  const lines = fs.readFileSync(path.join(project, '.cadence', 'hooks', 'asks.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(lines.every(l => l.case === 'fact' && l.step && l.text && !/Looked/.test(l.text)));
  const other = withCase(askq('How many seats does the meeting room have?', ['Six', 'Ten']), {Case: 'fact', Step: 'room-1'}).tool_input.questions[0];
  const twice = {tool_name: 'AskUserQuestion', tool_input: {questions: [other, other]}};
  assert.match(call('C', twice), /in this call/);
});

// A garden with chats whose transcripts the test writes; call() returns 'allow' or the refusal.
function garden() {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-garden-'));
  const file = n => path.join(project, n + '.jsonl');
  let n = 0;
  return {project,
    types: (chat, text) => fs.appendFileSync(file(chat), JSON.stringify({timestamp: new Date().toISOString(), type: 'user', origin: {kind: 'human'}, turnOrigin: 'human', message: {content: text}}) + '\n'),
    call: (chat, input) => {
      if (!fs.existsSync(file(chat))) fs.writeFileSync(file(chat), '');
      const env = {...process.env, CLAUDE_PROJECT_DIR: project, CADENCE_DELEGATE: ''}; delete env.CLAUDE_CODE_HOST_SESSION_ID;
      const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'owner-ask-gate.cjs')], {input: JSON.stringify({session_id: chat, hook_event_name: 'PreToolUse', tool_use_id: 'g' + ++n, transcript_path: file(chat), ...input}), encoding: 'utf8', env});
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : 'allow';
    }};
}
test('an unanswered effect, act, fact or protection question is never a reason to act', () => {
  for (const c of ['effect', 'act', 'fact', 'protection', 'decision']) {
    const g = garden(), q = withCase(wrap('Delete the old production bucket for good?', ['Delete', 'Keep']), {Case: c, Step: 'bucket', Recommend: 'delete it'});
    assert.strictEqual(g.call('A', q), 'allow', c);
    const open = g.call('A', q), other = g.call('B', q);
    g.types('A', 'Also, the header colour looks wrong.');
    const replied = g.call('A', q);
    for (const m of [open, other]) { assert.match(m, /Do not act on it and do not ask it again: keep that step parked/, c); assert.doesNotMatch(m, /your recommendation|the person has it/, c); }
    if (c === 'decision') assert.match(replied, /if not, use your recommendation/);
    else { assert.match(replied, /still unanswered\. Do not act on it.*parked/, c); assert.doesNotMatch(replied, /recommendation/, c); }
    assert.strictEqual(g.call('A', withCase(wrap('Is the 2023 copy of that bucket still in use?'), {Case: c, Step: 'bucket'})), 'allow', c + ': a different question about the step');
    g.types('A', 'What is waiting for me?');
    assert.strictEqual(g.call('A', q), 'allow', c + ': listed on request');
  }
});
test('different questions are not repeats: a step id of another chat, or similar words with another target', () => {
  const g = garden(), ask = (q, Step) => withCase(wrap(q, ['Yes', 'No']), {Case: 'effect', Step});
  assert.strictEqual(g.call('A', ask('Publish the release notes today?', 'release')), 'allow');
  assert.strictEqual(g.call('B', ask('Delete the old staging database?', 'release')), 'allow', 'the same generic step id in another chat');
  assert.match(g.call('C', ask('Publish the release notes today, please?', 'release')), /Another chat asked/, 'the same step and wording');
  for (const [a, b] of [['Which region should the backup bucket of project Alpha use?', 'Which region should the backup bucket of project Beta use?'], ['May I delete the old customer records from the archive?', 'May I delete the old customer records from production?'], ['Take option A for the store?', 'Take option B for the store?']]) {
    assert.strictEqual(g.call('A', ask(a, 'x-' + a.length)), 'allow', a);
    assert.strictEqual(g.call('A', ask(b, 'y-' + b.length)), 'allow', b);
    assert.match(g.call('A', ask(a, 'z-' + a.length)), /open already/, 'the same text under another step: ' + a);
  }
});
test('the own-work check applies without labels or to a decision, not to the other cases', () => {
  const q = wrap('Add the session as writer?', ['Yes', 'No']);
  for (const c of ['protection', 'effect', 'act', 'fact']) assert.strictEqual(decision(withCase(q, {Case: c})), 'allow', c);
  for (const input of [q, withCase(q, {Case: 'decision'})]) assert.match(gate.decide(input, null, {}).message, /^This asks the person whether to do your own work/);
});
test('a question without labels: an irreversible step is parked, not decided', () => {
  assert.match(gate.decide(wrap('Delete the production database?', ['Delete', 'Keep']), null, {}).message, /If the step cannot be undone, do not take it: park it and go on with the rest/);
});
test('a waiting hook change may be shown again in its own chat when the reply had its code but did not count', () => {
  const g = garden(), p = require('../hooks/owner-approval.cjs').propose(g.project, {op: 'set', key: 'ownerApproval.windowHours', value: 48});
  const q = wrap(p.question, ['Yes']);
  assert.strictEqual(g.call('A', q), 'allow');
  assert.match(g.call('A', q), /open already/);
  g.types('A', 'Yes, go on with the rest');
  assert.notStrictEqual(g.call('A', q), 'allow', 'a message without the code');
  g.types('A', '\u0414\u0430 ' + p.code + ' please, and then go on');
  assert.notStrictEqual(g.call('B', q), 'allow', 'a second chat');
  assert.strictEqual(g.call('A', q), 'allow', 'the code was typed, the change still waits');
  g.types('A', 'thanks');
  assert.notStrictEqual(g.call('A', q), 'allow', 'only the latest message counts');
  g.types('A', 'What is waiting for me?'); g.types('B', 'What is waiting for me?');
  assert.strictEqual(g.call('A', q), 'allow', 'the list');
  assert.notStrictEqual(g.call('B', q), 'allow', 'the list in a second chat');
});

test('similar: reordered and partly replaced words match; other numbers or other words do not', () => {
  const yes = [['Should the old model leave the package in #22?', 'Should the old model leave the package (option A)?'], ['Start both runs, 10 and 11, today?', 'Start the runs 10 and 11 today?']];
  const no = [['Give the split in #18 to the process team?', 'Give the split in #19 to the process team?'], ['Take version 0.1.10 into our own garden?', 'Take version 0.1.11 into our own garden?'], ['Which region?', 'Which size?']];
  for (const [a, b] of yes) assert.ok(gate.similar(a, b), b);
  for (const [a, b] of no) assert.ok(!gate.similar(a, b), b);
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
