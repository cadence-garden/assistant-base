'use strict';
// Communication-contract hooks: detection, decisions, script protocol, fail-open, no upward references.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const HOOKS = path.join(__dirname, '..', 'hooks');
const lib = require('../hooks/hook-lib.cjs');
const parent = require('../hooks/parent-channel.cjs');
const ticket = require('../hooks/ticket-channel.cjs');
const rules = require('../hooks/rules-card.cjs');
const anchor = require('../hooks/identity-anchor.cjs');

const D = {role: 'reviewer', parent: 'local_p1', source: 'marker'};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'base-hooks-'));
const env = {CLAUDE_PROJECT_DIR: tmp};
const transcript = entries => {
  const p = path.join(tmp, `t-${Math.random().toString(36).slice(2)}.jsonl`);
  fs.writeFileSync(p, entries.map(e => JSON.stringify(e)).join('\n') + '\n');
  return p;
};
const user = (text, extra = {}) => ({type: 'user', message: {role: 'user', content: text}, ...extra});

test('marker: plain, behind host wrappers, not mid-text', () => {
  assert.deepStrictEqual(lib.markerOf('Cadence delegate: role=a parent=b\nwork'), {role: 'a', parent: 'b'});
  assert.deepStrictEqual(lib.markerOf('<system-reminder>\nx\n</system-reminder>\nBackground (from the session that started this one):\nctx\n\nTask:\nCadence delegate: role=r parent=p\nwork'), {role: 'r', parent: 'p'});
  assert.strictEqual(lib.markerOf('quote: Cadence delegate: role=a parent=b'), null);
  assert.strictEqual(lib.markerOf('hello\nCadence delegate: role=a parent=b'), null);
});

test('marker in a started chat: behind each host header, also in free words; quoted text never counts', () => {
  const note = '<system-reminder>\nLinked sessions now\n</system-reminder>\n\n', from = '(from the session that started this one):\n';
  const headers = [`${note}Background ${from}ctx\n\nTask:\n`, `${note}Task ${from}`, `Task ${from}`];
  const nameless = {role: 'delegate', parent: null};
  for (const h of headers) {
    assert.deepStrictEqual(lib.markerOf(h + 'Cadence delegate: role=r parent=p\nwork'), {role: 'r', parent: 'p'}, h);
    assert.deepStrictEqual(lib.markerOf(h + 'Cadence delegate: you are the lane "X". Your parent is Y.\nwork'), nameless, h);
    for (const brief of ['Do it.\nCadence delegate: role=r parent=p', '> Cadence delegate: role=r parent=p', 'Write "Cadence delegate: role=r parent=p" first.'])
      assert.strictEqual(lib.markerOf(h + brief), null, h + brief);
  }
  for (const line of ['role=<role> parent=<id>', 'role=qa parent=<your session id>', 'role=<lane name, one word> parent=p', 'role=qa parent=p<id>']) {
    assert.strictEqual(lib.markerOf('Cadence delegate: ' + line), null, line);
    assert.deepStrictEqual(lib.markerOf(headers[0] + 'Cadence delegate: ' + line), nameless, line);
  }
  assert.strictEqual(lib.markerOf(`${note}Background ${from}Briefs open with\nCadence delegate: role=r parent=p\n\nTask:\nDo it.`), null, 'quoted in the background');
  for (const own of ['Cadence delegate: what does this line mean?', note + 'Cadence delegate: what is it?']) assert.strictEqual(lib.markerOf(own), null, 'a person opens with these words');
  const t = transcript([user(headers[0] + 'Cadence delegate: you are the lane "X".')]);
  assert.deepStrictEqual(lib.delegateOf({transcript_path: t}, env), {...nameless, source: 'marker'});
  assert.match(rules.card(nameless), /^You are delegate, a delegate of your parent assistant; .*\n[\s\S]*Talk only to your parent assistant,/);
});

test('delegateOf: transcript, first prompt, remembered state, environment', () => {
  const t = transcript([{type: 'queue-operation'}, user('peer', {isMeta: true, origin: {kind: 'peer'}}), user([{type: 'text', text: 'Cadence delegate: role=x parent=y'}]), user('later')]);
  assert.deepStrictEqual(lib.delegateOf({transcript_path: t}, env), {role: 'x', parent: 'y', source: 'marker'});
  // first UserPromptSubmit without a stored transcript; then a later call with no transcript at all
  assert.strictEqual(lib.delegateOf({session_id: 's9', hook_event_name: 'UserPromptSubmit', prompt: 'Cadence delegate: role=q parent=w'}, env).role, 'q');
  assert.strictEqual(lib.delegateOf({session_id: 's9', hook_event_name: 'PreToolUse'}, env).parent, 'w');
  assert.strictEqual(lib.delegateOf({transcript_path: transcript([user('hi')])}, env), null);
  assert.deepStrictEqual(lib.delegateOf({}, {...env, CADENCE_DELEGATE: '1', CADENCE_ROLE: 'qa', CADENCE_PARENT: 'p'}), {role: 'qa', parent: 'p', source: 'env'});
  assert.strictEqual(lib.delegateOf({}, {...env, CADENCE_ROLE: 'qa'}), null);
});

test('parent channel', () => {
  assert.strictEqual(parent.decide({tool_name: 'AskUserQuestion'}, null).decision, 'pass');
  const a = parent.decide({tool_name: 'AskUserQuestion'}, D);
  assert.strictEqual(a.decision, 'redirect'); assert.match(a.message, /your parent local_p1 as a Request card/);
  assert.match(parent.decide({tool_name: 'AskUserQuestion'}, {role: 'r', parent: null}).message, /your parent assistant/);
  const w = 'mcp__ccd_turn__wrap_up';
  assert.strictEqual(parent.decide({tool_name: w, tool_input: {recap: 'ok'}}, D).decision, 'allow');
  assert.match(parent.decide({tool_name: w, tool_input: {recap: 'r', ask: 'Merge?', actions: [{label: 'Yes'}]}}, D).reason, /ask,actions/);
  assert.strictEqual(parent.decide({tool_name: w, tool_input: {recap: 'r', actions: []}}, D).decision, 'allow');
  assert.strictEqual(parent.decide({tool_name: 'X'}, D, {parentChannel: {askTools: ['X']}}).decision, 'redirect');
});

const REQ = (request, extra = '', reply = 'No') => `## Request card\n| Field | Value |\n|---|---|\n| From \u2192 to | a \u2192 b |\n| Request | ${request} |\n| Reply required | ${reply} |\n${extra}`;
test('ticket channel', () => {
  const send = (message, d = D, cfg) => ticket.decide({tool_name: 'SendMessage', tool_input: {to: 'x', message}}, d, cfg);
  assert.strictEqual(send('just a note').decision, 'redirect');
  assert.strictEqual(send('just a note', null).decision, 'redirect', 'scope all covers the top assistant');
  assert.strictEqual(send('just a note', null, {ticketChannel: {scope: 'delegates'}}).decision, 'pass');
  assert.strictEqual(send(REQ('Draft the plan.')).decision, 'allow');
  assert.match(send(REQ('Draft the plan.', '', 'Yes, the plan')).reason, /no Callback is attached/);
  assert.strictEqual(send(REQ('Draft the plan.', '| Callback | resume planner with the plan |', 'Yes')).decision, 'allow');
  assert.strictEqual(send(REQ('Draft the plan.', '\n## Callback: resume `planner`\n**Return to:** planner', 'Yes')).decision, 'allow');
  assert.match(send(REQ('Which class for item 4?')).reason, /sources_checked/);
  assert.strictEqual(send(REQ('Which class for item 4?', 'sources_checked: handoff, file a')).decision, 'allow');
  assert.match(send('## Request card\n| Request | x |').reason, /From \u2192 to \(or Initiator and Receiver\), Reply required/);
  // Layout is free: "Label: value" lines and one-paragraph cards carry the same fields.
  const lines = 'Request card \u2014 planning\nInitiator: Assistant A\nReceiver: planner\nGoal: draft the plan.\nCallback: return once to A with the plan.';
  assert.deepStrictEqual(ticket.check(lines), {ok: true, kind: 'request card', replyRequired: true});
  assert.match(send(lines.replace(/\nCallback:.*/, '')).reason, /Reply required \(or the Callback\)/);
  assert.deepStrictEqual(ticket.check(lines.replace(/\nCallback:.*/, '\nReply required: no')), {ok: true, kind: 'request card', replyRequired: false});
  assert.deepStrictEqual(ticket.check('REQUEST CARD \u2014 from: Gardener \u2192 to: qa\nGoal: list the risks.\nCALLBACK (required): reply to the Gardener with the risks.'), {ok: true, kind: 'request card', replyRequired: true});
  assert.match(ticket.check('REQUEST CARD \u2014 for qa\nGoal: list the risks.\nCALLBACK (required): reply with the risks.').why, /From \u2192 to/);
  assert.strictEqual(send('Question card. From: QA. Question: which browsers? sources_checked: handoff (read): no list.').decision, 'allow');
  assert.match(send('Question card. From: QA. Question: which browsers?').reason, /lacks sources_checked/);
  assert.strictEqual(send('Question: which browsers?\nsources_checked: handoff (read): no list.').decision, 'allow');
  assert.match(send('Question: which browsers?').reason, /lacks sources_checked/);
  assert.strictEqual(send('Callback: resume A (assignment 7). Result: three risks listed. Outcome: partial.').decision, 'allow');
  assert.match(send('# Callback: resume A\nthanks').reason, /no Result or Outcome/);
  // Regressions from the Desktop stand: quoting the rules card's or the hook's own placeholder text
  // in prose is not an unfilled field.
  const cb = '# Callback: resume `Gardener`\n**Return to:** Gardener\n**Result of the delegated work:** ';
  assert.strictEqual(send(cb + 'the rules said: put your answer in place of each `<you fill>` placeholder.').decision, 'allow');
  assert.strictEqual(send(cb + 'done.\n**Outcome and limitations:** first send was redirected: "the Callback still has unfilled <\u2026 fill \u2026> placeholders".').decision, 'allow');
  assert.strictEqual(send(cb + '`<you fill>`').decision, 'redirect');
  assert.strictEqual(send(cb + 'done\n| Outcome | <you fill: outcome> |').decision, 'redirect');
  for (const text of [rules.card(D), ticket.decide({tool_name: 'SendMessage', tool_input: {to: 'x', message: 'hi'}}, D).message])
    assert.strictEqual(ticket.check(cb + 'quoted: ' + text.replace(/\n/g, ' ')).ok, true, 'own text quoted in a Callback is accepted');
  assert.strictEqual(send('# Callback: resume `p`\n**Result:** done').decision, 'allow');
  assert.strictEqual(send('# Callback: resume\nResult: `<you fill: x>`').decision, 'redirect');
  assert.strictEqual(send(JSON.stringify({request_id: 'q1', question: 'Which?', sources_checked: [{source: 'handoff', state: 'read', finding: 'silent'}]})).decision, 'allow');
  assert.match(send(JSON.stringify({request_id: 'q1', question: 'Which?', sources_checked: []})).reason, /sources_checked/);
  assert.strictEqual(ticket.decide({tool_name: 'SendMessage', tool_input: {to: 'x', notify_when_idle: true}}, D).decision, 'allow');
});

test('identity anchor: block at session start and after compaction, one short line per turn, top assistant only', () => {
  const cfg = {identity: {name: 'Steward', text: "You are this project's Steward, its AI project assistant.", startup: 'npm run steward -- start', entry: 'AGENTS.md'}};
  for (const source of ['startup', 'resume', 'compact']) {
    const r = anchor.decide({hook_event_name: 'SessionStart', source}, null, cfg);
    assert.strictEqual(r.decision, 'inject', source); assert.strictEqual(r.reason, 'SessionStart:' + source);
    for (const k of ["Identity: You are this project's Steward", 'npm run steward -- start', 'AGENTS.md', 'opens, after any text the app puts before it, with a "Cadence delegate:" line']) assert.ok(r.text.includes(k), k);
  }
  const turn = anchor.decide({hook_event_name: 'UserPromptSubmit'}, null, cfg);
  assert.strictEqual(turn.decision, 'inject'); assert.match(turn.text, /Steward/); assert.ok(turn.text.split(/\s+/).length <= anchor.MAX_TURN_WORDS);
  assert.ok(anchor.turnLine({name: 'X', turn: 'word '.repeat(40)}).split(/\s+/).length <= anchor.MAX_TURN_WORDS, 'a long turn line falls back to the short form');
  assert.strictEqual(anchor.decide({hook_event_name: 'UserPromptSubmit'}, D, cfg).decision, 'pass', 'a delegate gets its identity in the rules card');
  assert.strictEqual(anchor.decide({hook_event_name: 'SessionStart', source: 'compact'}, D, cfg).decision, 'pass');
  assert.strictEqual(anchor.decide({hook_event_name: 'UserPromptSubmit'}, null, {}).decision, 'pass', 'no registered identity: nothing');
  assert.match(rules.card(D), /^You are reviewer, a delegate of local_p1; answer as reviewer/);
  const set = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8'));
  assert.deepStrictEqual(set.hooks.filter(h => h.script === 'hooks/identity-anchor.cjs').map(h => [h.event, h.matcher || null]), [['SessionStart', 'startup|resume|compact'], ['UserPromptSubmit', null]]);
});

test('rules card', () => {
  assert.strictEqual(rules.decide({hook_event_name: 'UserPromptSubmit'}, null).decision, 'pass');
  // Config absent: generic contract rules only, no write channel, no commit identity.
  const bare = rules.decide({hook_event_name: 'UserPromptSubmit'}, D, {}).text;
  for (const k of ['cards', 'sources_checked', 'Callback', 'waiting', 'Read the handoff']) assert.match(bare, new RegExp(k));
  assert.doesNotMatch(bare, /External writes|Commits:|Publisher/);
  // Config present: the garden's lines, within the card's limit.
  const r = rules.decide({hook_event_name: 'SessionStart', source: 'compact'}, D, {rulesCard: {writeChannel: 'the Writer', commitIdentity: 'identity X', lines: ['a', 'b', 'c', 'd']}});
  assert.strictEqual(r.reason, 'SessionStart:compact');
  assert.ok(r.text.split('\n').length <= rules.MAX_LINES);
  for (const k of ['cards', 'sources_checked', 'Callback', 'waiting', 'External writes go only through the Writer\\.', 'Commits: author identity X, no trailers\\.']) assert.match(r.text, new RegExp(k));
});

test('scripts: hook protocol, log line, fail open', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'base-project-'));
  const t = transcript([user('Cadence delegate: role=a parent=b')]);
  const runHook = (file, input, extra = {}) => spawnSync(process.execPath, [path.join(HOOKS, file)], {input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: project, ...extra}});
  const r = runHook('parent-channel.cjs', {session_id: 'S', transcript_path: t, hook_event_name: 'PreToolUse', tool_name: 'AskUserQuestion'});
  assert.strictEqual(r.status, 0);
  assert.strictEqual(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const e = runHook('parent-channel.cjs', {session_id: 'S', tool_name: 'AskUserQuestion'}, {CADENCE_HOOK_FORCE_ERROR: 'parent-channel'});
  assert.strictEqual(e.status, 0); assert.strictEqual(e.stdout, '');
  assert.strictEqual(runHook('ticket-channel.cjs', 'not json').status, 0);
  const c = runHook('rules-card.cjs', {session_id: 'S2', hook_event_name: 'UserPromptSubmit', prompt: 'Cadence delegate: role=a parent=b\nwork'});
  assert.match(JSON.parse(c.stdout).hookSpecificOutput.additionalContext, /^You are a, a delegate of b;/);
  // The identity anchor, as the host runs it, with an identity registered in the project config.
  fs.writeFileSync(path.join(project, '.cadence', 'hooks', 'config.json'), JSON.stringify({identity: {name: 'Steward', text: "You are this project's Steward.", startup: 'npm run steward -- start', entry: 'AGENTS.md'}}));
  const s = JSON.parse(runHook('identity-anchor.cjs', {session_id: 'T', hook_event_name: 'SessionStart', source: 'compact'}).stdout).hookSpecificOutput;
  assert.strictEqual(s.hookEventName, 'SessionStart'); assert.match(s.additionalContext, /^Identity: You are this project's Steward\./);
  const u = JSON.parse(runHook('identity-anchor.cjs', {session_id: 'T', hook_event_name: 'UserPromptSubmit', prompt: 'who are you?'}).stdout).hookSpecificOutput;
  assert.match(u.additionalContext, /Steward/);
  assert.strictEqual(runHook('identity-anchor.cjs', {session_id: 'S2', hook_event_name: 'UserPromptSubmit', prompt: 'next'}).stdout, '', 'the delegate remembered by its session gets no top identity');
  const lines = fs.readFileSync(path.join(project, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(lines.slice(0, 2).map(l => [l.hook, l.session, l.decision]), [['parent-channel', 'S', 'redirect'], ['parent-channel', 'S', 'error-open']]);
  for (const l of lines) assert.ok(l.time && l.hook && 'reason' in l);
});

test('hook set manifest names existing scripts; no upward references', () => {
  const set = JSON.parse(fs.readFileSync(path.join(HOOKS, 'hooks.json'), 'utf8'));
  assert.strictEqual(set.set, 'assistant-base');
  for (const h of set.hooks) assert.ok(fs.existsSync(path.join(__dirname, '..', h.script)), h.script);
  for (const f of fs.readdirSync(HOOKS)) assert.doesNotMatch(fs.readFileSync(path.join(HOOKS, f), 'utf8'), /gardener|scrum/i, f);
});

test('rules card: the command that loads the role is its second line; a cut is logged', () => {
  const op = lib.markerOf('Cadence delegate: role=qa parent=steward operation=review.start\nwork');
  assert.deepStrictEqual(op, {role: 'qa', parent: 'steward', operation: 'review.start'});
  const at = (d, rulesCard) => rules.decide({hook_event_name: 'UserPromptSubmit'}, d, {rulesCard});
  const second = (d, rc = {roleCommand: 'npm run steward -- role {role}'}) => at(d, rc).text.split('\n')[1];
  assert.match(second(op), /^- Before your first action run: npm run steward -- role qa --operation review\.start \(/);
  assert.match(second({role: 'qa', parent: 'p'}), /run: npm run steward -- role qa \(/);
  // Ids come from message text: anything but a plain id never gets into the command.
  for (const role of ['qa;whoami', '$(x)', '--help', 'QA', '../x']) assert.match(second({role, parent: 'p'}), /^- Talk only to/, role);
  for (const operation of ['a;b', '--yes', '`x`']) assert.match(second({role: 'qa', parent: 'p', operation}), /role qa \(/, operation);
  for (const roleCommand of [undefined, '', 5]) assert.strictEqual(at(op, {roleCommand}).text, at({role: 'qa', parent: 'steward'}, {}).text, 'no command, the same card as before');
  // The command takes no line from the garden: three garden lines fit with it and without it.
  const full = {roleCommand: 'run {role}', lines: ['a', 'b', 'c', 'd']};
  for (const roleCommand of ['run {role}', false]) {
    const three = at(op, {roleCommand, writeChannel: 'the Writer', commitIdentity: 'X', lines: ['the last line']});
    assert.strictEqual(three.cut, undefined); assert.match(three.text, /\n- the last line$/);
    assert.strictEqual(three.text.split('Read the handoff and its sources').length, 2, 'the generic rule stays, once');
  }
  // What is over is cut, and said.
  assert.deepStrictEqual([at(op, full).cut, at(op, full).text.split('\n').length], [1, rules.MAX_LINES]);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'role-command-')), hooks = path.join(project, '.cadence', 'hooks');
  fs.mkdirSync(hooks, {recursive: true}); fs.writeFileSync(path.join(hooks, 'config.json'), JSON.stringify({rulesCard: full}));
  const say = prompt => spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'rules-card.cjs')], {input: JSON.stringify({session_id: 'S', hook_event_name: 'UserPromptSubmit', prompt}), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: project}}).stdout;
  say('Cadence delegate: role=qa parent=steward operation=review.start\nwork');
  assert.match(say('a later message'), /run qa --operation review\.start/, 'kept for the session');
  assert.deepStrictEqual(fs.readFileSync(path.join(hooks, 'events.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l).linesCut), [1, 1]);
});

test('rules card: the layer registers the role command under its own key; the garden has the last word', () => {
  const second = cfg => rules.decide({hook_event_name: 'UserPromptSubmit'}, {role: 'qa', parent: 'p'}, cfg).text.split('\n')[1];
  const roleCommand = {command: 'steward role {role}', layer: 'steward'};
  assert.match(second({roleCommand}), /run: steward role qa \(/);
  assert.match(second({roleCommand, rulesCard: {lines: ['x']}}), /run: steward role qa \(/, 'own lines do not hide it');
  assert.match(second({roleCommand, rulesCard: {roleCommand: 'mine {role}'}}), /run: mine qa \(/);
  for (const cfg of [{roleCommand, rulesCard: {roleCommand: false}}, {roleCommand: 'text'}, {roleCommand: null}, {roleCommand: {}}, {}]) assert.match(second(cfg), /^- Talk only to/, JSON.stringify(cfg));
});

test('identity block: a delegate runs the command of its task, not the startup command', () => {
  assert.match(anchor.block({name: 'Steward', startup: 'npm run steward -- start'}), /run npm run steward -- start[^\n]*A session that opens with that line runs the command its task or its rules card names instead, not this one\./);
});

test('rules card: only an installed role gets the command; a writer folder is told where to run it', () => {
  const second = (role, cfg, where) => rules.decide({hook_event_name: 'UserPromptSubmit'}, {role, parent: 'p'}, cfg, where).text.split('\n')[1];
  const made = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'role-from-')), 'installed.json'); fs.writeFileSync(made, 'one');
  const sha = text => require('node:crypto').createHash('sha256').update(text).digest('hex');
  const roleCommand = {command: 'steward role {role}', roles: ['qa'], rolesFrom: {[made]: sha('one')}, layer: 'steward'};
  for (const rolesFrom of [undefined, {}, 'x', {[made]: sha('two')}, {[made]: sha('one'), [made + '.gone']: sha('')}]) assert.match(second('helper-1', {roleCommand: {...roleCommand, rolesFrom}}), /role helper-1 \(/, 'a list that is not known to be right hides nothing');
  assert.match(second('qa', {roleCommand}), /run: steward role qa \(/);
  assert.strictEqual(rules.decide({hook_event_name: 'UserPromptSubmit'}, {role: 'helper-1', parent: 'p'}, {roleCommand}).text, rules.decide({hook_event_name: 'UserPromptSubmit'}, {role: 'helper-1', parent: 'p'}, {}).text, 'the card without a command');
  assert.match(second('helper-1', {roleCommand: {command: 'steward role {role}'}}), /role helper-1 \(/, 'no list: the command decides');
  assert.match(second('helper-1', {roleCommand, rulesCard: {roleCommand: 'mine {role}'}}), /run: mine helper-1 \(/, 'the list is not about the own command');
  const garden = fs.mkdtempSync(path.join(os.tmpdir(), 'role-where-')), folder = path.join(garden, 'w', 'writer'), hooks = path.join(garden, '.cadence', 'hooks');
  fs.mkdirSync(folder, {recursive: true}); fs.mkdirSync(hooks, {recursive: true}); fs.writeFileSync(path.join(hooks, 'config.json'), JSON.stringify({roleCommand}));
  const card = (start, ...args) => JSON.parse(spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'rules-card.cjs'), ...args], {input: JSON.stringify({session_id: 'S', hook_event_name: 'UserPromptSubmit', prompt: 'Cadence delegate: role=qa parent=p\nwork'}), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: start}}).stdout).hookSpecificOutput.additionalContext.split('\n')[1];
  assert.match(card(garden), /^- Before your first action run: steward role qa \(/);
  assert.ok(card(folder, '--garden', '../..').startsWith('- Before your first action run in ' + garden.split(path.sep).join('/') + ': steward role qa ('));
});

test('rules card: the line with the role command also asks for every command its answer names', () => {
  const line = rules.decide({hook_event_name: 'UserPromptSubmit'}, {role: 'qa', parent: 'p'}, {roleCommand: {command: 'steward role {role}'}}).text.split('\n')[1];
  assert.match(line, /^- Before your first action run: steward role qa \(in test mode too: it only prints text and changes nothing; and then every command its answer tells you to run; if it does not know this role, your brief is enough\)\./);
});

test('rules card: a custom assistant of the garden is told to read its own file; nobody else is', () => {
  const garden = fs.mkdtempSync(path.join(os.tmpdir(), 'custom-role-')), folder = path.join(garden, 'w', 'writer'), hooks = path.join(garden, '.cadence', 'hooks'), file = '.cadence/custom/agents/cook/core.md';
  const made = path.join(garden, 'installed.json'); fs.writeFileSync(made, 'one');
  for (const role of ['cook', 'qa']) { fs.mkdirSync(path.join(garden, '.cadence/custom/agents', role), {recursive: true}); fs.writeFileSync(path.join(garden, '.cadence/custom/agents', role, 'core.md'), '# ' + role); }
  fs.mkdirSync(path.join(garden, '.cadence/custom/agents/empty/core.md'), {recursive: true}); fs.writeFileSync(path.join(garden, '.cadence/custom/agents/core.md'), 'x');
  const current = {command: 'steward role {role}', roles: ['qa'], rolesFrom: {[made]: require('node:crypto').createHash('sha256').update('one').digest('hex')}, layer: 'steward'}, old = {...current, rolesFrom: {[made]: 'x'}};
  const card = (role, roleCommand, where = null) => rules.decide({hook_event_name: 'UserPromptSubmit'}, {role, parent: 'p'}, {roleCommand}, where, garden).text;
  const second = (...a) => card(...a).split('\n')[1];
  const reads = `- Before your first action read ${file}: it says who you are. Read the handoff and its sources before asking anything.`;
  assert.strictEqual(second('cook', current), reads);
  assert.strictEqual(second('cook', undefined), reads, 'no command registered');
  assert.match(second('cook', old), /^- Before your first action run: steward role cook \(.*; if it does not know this role, read \.cadence\/custom\/agents\/cook\/core\.md first\)\./, 'a package may have brought the role since');
  assert.ok(!card('qa', current).includes('custom'), 'an installed role loads by its command');
  for (const role of ['made-up', 'empty', '..', '../agents', 'Cook', 'cook/../cook']) for (const c of [current, old, undefined]) assert.ok(!card(role, c).includes('custom'), role);
  assert.ok(card('cook', current).split('\n').length <= rules.MAX_LINES);
  // The installed hook, in the garden and in the folder of the sole writer.
  fs.mkdirSync(folder, {recursive: true}); fs.mkdirSync(hooks, {recursive: true}); fs.writeFileSync(path.join(hooks, 'config.json'), JSON.stringify({roleCommand: current}));
  const hook = (start, ...args) => JSON.parse(spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'rules-card.cjs'), ...args], {input: JSON.stringify({session_id: 'S', hook_event_name: 'UserPromptSubmit', prompt: 'Cadence delegate: role=cook parent=p\nwork'}), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: start}}).stdout).hookSpecificOutput.additionalContext.split('\n')[1];
  assert.strictEqual(hook(garden), reads);
  const named = /read (.+?): it says/.exec(hook(folder, '--garden', '../..'))[1];
  assert.ok(path.isAbsolute(named) && fs.readFileSync(named, 'utf8') === '# cook', named);
});

test('rules card: a custom assistant with a context map gets the role command; one without it gets its file', () => {
  const garden = fs.mkdtempSync(path.join(os.tmpdir(), 'custom-map-')), made = path.join(garden, 'installed.json'); fs.writeFileSync(made, 'one');
  const put = (role, ...names) => { const dir = path.join(garden, '.cadence/custom/agents', role); fs.mkdirSync(dir, {recursive: true}); for (const n of names) fs.writeFileSync(path.join(dir, n), '{}'); };
  put('cook', 'core.md', 'context-map.json'); put('baker', 'core.md'); put('map-only', 'context-map.json'); put('qa', 'core.md', 'context-map.json');
  fs.mkdirSync(path.join(garden, '.cadence/custom/agents/folder/context-map.json'), {recursive: true});
  const roleCommand = {command: 'steward role {role}', roles: ['qa'], rolesFrom: {[made]: require('node:crypto').createHash('sha256').update('one').digest('hex')}, layer: 'steward'};
  const text = (role, cfg = {roleCommand}, where = null) => rules.decide({hook_event_name: 'UserPromptSubmit'}, {role, parent: 'p', operation: 'menu.plan'}, cfg, where, garden).text;
  const second = (...a) => text(...a).split('\n')[1];
  assert.match(second('cook'), /^- Before your first action run: steward role cook --operation menu\.plan \(.*; if it does not know this role, read \.cadence\/custom\/agents\/cook\/core\.md first\)\./);
  assert.match(second('cook', {roleCommand}, 'C:/garden'), /^- Before your first action run in C:\/garden: .* read C:\/garden\/\.cadence\/custom\/agents\/cook\/core\.md first\)/);
  assert.match(second('map-only'), /role map-only --operation menu\.plan \(.*your brief is enough\)/, 'no core to read');
  assert.match(second('baker'), /^- Before your first action read \.cadence\/custom\/agents\/baker\/core\.md: /);
  for (const role of ['made-up', 'folder', '..', '../agents/cook', 'Cook']) assert.ok(!/steward role|custom/.test(text(role)), role + ' gets no command and no file');
  assert.match(second('qa'), /role qa --operation menu\.plan \(.*your brief is enough\)/, 'an installed role as before');
  assert.match(second('cook', {}), /^- Before your first action read /, 'no command registered');
  assert.match(second('cook', {roleCommand, rulesCard: {roleCommand: false}}), /^- Before your first action read /, 'the garden switched the command off');
  const lines = text('cook', {roleCommand, rulesCard: {writeChannel: 'the writer', commitIdentity: 'a <a@example.com>', lines: ['one', 'two']}}).split('\n');
  assert.strictEqual(lines.length, rules.MAX_LINES);
});
