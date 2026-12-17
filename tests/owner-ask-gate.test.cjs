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

test('fixtures: owner-held items, choices and non-offers pass', () => {
  for (const [name, input] of ALLOW) assert.strictEqual(decision(input), 'allow', name);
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
  assert.strictEqual(decision(offer, null, {ownerAskGate: {ownerHeld: [w8({pattern: '\u043c\u043e\u0441\u0442'})]}}), 'allow', 'a garden pattern marks an owner-held item');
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
  assert.strictEqual(runHook({session_id: 'G', hook_event_name: 'PreToolUse', ...ALLOW[0][1]}).stdout, '');
  assert.strictEqual(runHook('not json').status, 0);
  const e = runHook({session_id: 'G', ...DENY[1][1]}, {CADENCE_HOOK_FORCE_ERROR: 'owner-ask-gate'});
  assert.strictEqual(e.status, 0); assert.strictEqual(e.stdout, '');
  const lines = fs.readFileSync(path.join(project, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(lines.map(l => [l.hook, l.decision]).slice(0, 2), [['owner-ask-gate', 'deny'], ['owner-ask-gate', 'allow']]);
});
