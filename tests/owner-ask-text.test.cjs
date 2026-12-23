'use strict';
// Owner-ask gate at the end of a turn (owner-ask-text): a request to the person in plain text is checked like
// one in a question dialog. Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const HOOK = path.join(__dirname, '..', 'hooks', 'owner-ask-gate.cjs');
const gate = require(HOOK);

// One garden with its own .cadence/hooks; one chat is one session with its transcript.
function garden() { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-text-')); fs.mkdirSync(path.join(root, '.cadence', 'hooks'), {recursive: true}); return root; }
function chat(root, {id = 'S' + Math.random().toString(36).slice(2, 8), first = 'Release the new version.', delegate = false} = {}) {
  const file = path.join(root, id + '.jsonl');
  const put = e => fs.appendFileSync(file, JSON.stringify({isSidechain: false, sessionId: id, timestamp: new Date().toISOString(), ...e}) + '\n');
  const human = {origin: {kind: 'human'}, turnOrigin: 'human'};
  put({type: 'user', ...human, message: {role: 'user', content: (delegate ? 'Cadence delegate: role=dev parent=local_p\n' : '') + first}});
  const c = {
    id, file,
    typed(text) { put({type: 'user', ...human, message: {role: 'user', content: text}}); return c; },
    // The end of a turn with this final message: the block reason, or null when it ends.
    end(text, over = {}, env = {}) {
      put({type: 'assistant', message: {role: 'assistant', content: [{type: 'text', text}]}});
      const r = spawnSync(process.execPath, [HOOK], {encoding: 'utf8', input: JSON.stringify({hook_event_name: 'Stop', session_id: id, transcript_path: file, stop_hook_active: false, last_assistant_message: text, ...over}),
        env: {...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_HOST_SESSION_ID: 'local_' + id, ...env}});
      assert.strictEqual(r.status, 0, r.stderr);
      return r.stdout ? JSON.parse(r.stdout).reason : null;
    },
    // The same ask through the question box of the wrap-up.
    wrap(ask, recap = 'r') {
      const r = spawnSync(process.execPath, [HOOK], {encoding: 'utf8', input: JSON.stringify({hook_event_name: 'PreToolUse', session_id: id, transcript_path: file, tool_name: 'mcp__ccd_turn__wrap_up', tool_use_id: 'tu' + Math.random(), tool_input: {recap, ask, actions: [{label: 'Yes'}, {label: 'Not now'}]}}),
        env: {...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_HOST_SESSION_ID: 'local_' + id}});
      assert.strictEqual(r.status, 0, r.stderr);
      return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason : null;
    },
    // The asking chat writes the reasons of its request with the Write tool.
    why(over = {}, extra = {}) {
      const f = REASONS(over), rec = path.join(root, '.cadence', 'asks', `${f.step || 'x'}-${Math.random().toString(36).slice(2, 7)}.json`);
      fs.mkdirSync(path.dirname(rec), {recursive: true}); fs.writeFileSync(rec, JSON.stringify(f));
      put({type: 'assistant', ...extra, message: {role: 'assistant', content: [{type: 'tool_use', id: 'w' + Math.random(), name: 'Write', input: {file_path: rec, content: JSON.stringify(f)}}]}});
      return c;
    },
    log: () => { try { return fs.readFileSync(path.join(root, '.cadence/hooks/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.hook === 'owner-ask-gate' && e.session === id).map(e => e.decision); } catch { return []; } },
  };
  return c;
}
// The reasons a request to the person needs. They go into a record; LINES is the old form, labels in the message.
const BASE = {Case: 'effect', Step: 'release-0124', Looked: 'the plan and the standing permissions; none covers this release', Recommend: 'release it after the checks passed',
  'Without an answer': 'the release waits, other work goes on', Setup: 'the standing permission covers only versions with a green check run, and this one has none'};
const FIELD = {Case: 'case', Step: 'step', Looked: 'looked', Recommend: 'recommend', 'Without an answer': 'without', Setup: 'setup', Undo: 'undo', ask: 'ask'};
const REASONS = (over = {}) => Object.fromEntries(Object.entries({...BASE, ...over}).filter(([, v]) => v !== undefined).map(([k, v]) => [FIELD[k], v]));
const LINES = (over = {}) => '\n\n' + Object.entries({...BASE, ...over}).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`).join('\n');

const REPORT = 'The checks passed 66 of 66 runs, and the release notes are written.';
const ASKS = [
  ['a question at the end', REPORT + '\n\nShould I merge PR 41 and release 0.1.24?'],
  ['please, in a statement', REPORT + ' Please approve the release in the Publisher chat.'],
  ['the person is needed', REPORT + '\n\nI need your approval to publish the package.'],
  ['waiting for the person', REPORT + '\n\nWaiting for your go-ahead before the push.'],
  ['a choice', 'Both layouts work.\n\nWhich of the two layouts do you prefer?'],
  ['want me to', 'The fix is ready.\n\n**Want me to release it now?**'],
  ['let me know which', 'There are two ways to build it.\n\nLet me know which one you want.'],
  ['in Russian, may I', '\u0421\u0442\u0435\u043d\u0434 \u043f\u0440\u043e\u0448\u0451\u043b.\n\n\u041c\u043e\u0436\u043d\u043e \u0432\u044b\u043f\u0443\u0441\u043a\u0430\u0442\u044c 0.1.24?'],
  ['in Russian, please confirm', '\u0412\u0441\u0451 \u0433\u043e\u0442\u043e\u0432\u043e. \u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430, \u0432\u044b\u043f\u0443\u0441\u043a \u0432 \u0447\u0430\u0442\u0435 Publisher.'],
];

test('a request to the person in plain text is sent back once when no record gives its case, search and setup', () => {
  for (const [name, text] of ASKS) {
    const c = chat(garden()), r = c.end(text);
    assert.ok(r, name);
    assert.match(r, /^Your final message asks the person/, name);
    assert.match(r, /no record of its reasons/, name); assert.match(r, /\.cadence\/asks\/<step>\.json.*"looked".*"setup".*short plain words/s, name);
    assert.deepStrictEqual(c.log(), ['deny'], name);
    // Continued by this hook, the turn ends: no loop.
    assert.strictEqual(c.end(text, {stop_hook_active: true}), null, name);
  }
  const only = chat(garden()).why({Setup: undefined}).end(ASKS[0][1]);
  assert.match(only, /no record of its reasons with setup/);
});

test('with a record of its reasons it passes in plain words, and is asked once', () => {
  const root = garden(), c = chat(root);
  assert.strictEqual(c.why().end(ASKS[0][1]), null);
  assert.deepStrictEqual(c.log(), ['allow']);
  const again = c.typed('What about the docs?').why().end(ASKS[0][1]);
  assert.match(again, /open already/);
});

test('what the person reads carries no labels; the record is the chat\'s own', () => {
  const root = garden();
  const shown = chat(root).why().end(ASKS[0][1] + LINES());
  assert.match(shown, /shows the labels Case, Step, Looked, Recommend, Without an answer, Setup/); assert.match(shown, /keep them out of the message/);
  assert.match(chat(root).why().end(ASKS[7][1] + '\n\n\u0421\u043b\u0443\u0447\u0430\u0439: \u044d\u0444\u0444\u0435\u043a\u0442. \u0418\u0441\u043a\u0430\u043b: \u043f\u043b\u0430\u043d.'), /shows the labels Case, Looked/, 'Russian labels');
  // Plain words with what was looked at, the recommendation and what happens without an answer pass; one word before a colon is no label.
  assert.strictEqual(chat(root).why().end('Next step: the release. I looked at the plan and the standing permissions, and none covers it. I recommend releasing it; without an answer it waits.\n\nShould I release 0.1.24?'), null);
  // A record that another chat wrote, or a sub-agent, does not count.
  chat(root).why();
  assert.match(chat(root).end(ASKS[0][1]), /no record of its reasons/, 'another chat');
  assert.match(chat(root).why({}, {isSidechain: true}).end(ASKS[0][1]), /no record of its reasons/, 'a sub-agent');
  // The record of another question of this turn does not carry this one.
  assert.match(chat(root).why({ask: 'Should I publish the release now?', Step: 'release-1'}).end('Done.\n\nDo you want me to delete the old branch?'), /no record of its reasons/, 'another question');
  // A record written before the person's last message counts only for the same question.
  const c = chat(garden()).why({ask: 'Should I merge PR 41 and release 0.1.24?'}).why({Step: 'other-1'});
  c.typed('Go on.');
  assert.strictEqual(c.end(ASKS[0][1]), null, 'the same question');
  assert.match(chat(garden()).why({}, {timestamp: new Date(Date.now() - 5000).toISOString()}).typed('Go on.').end(ASKS[0][1]), /no record of its reasons/, 'an older record for nothing named');
});

test('a second request for the same kind of approval, also in another chat, is told to propose a one-time setup', () => {
  const root = garden();
  assert.strictEqual(chat(root).why().end(ASKS[0][1]), null);
  const merge = 'The second fix is ready.\n\nShall I release 0.1.25 as well?';
  const r = chat(root).why({Step: 'release-0125'}).end(merge);
  assert.match(r, /second request for a release/); assert.match(r, /propose a one-time setup/i); assert.match(r, /setup reads "propose/);
  assert.strictEqual(chat(root).why({Step: 'release-0125', Setup: 'propose a standing permission for every release that passed the checks'}).end(merge), null);
  // The question box counts the same kind.
  assert.match(chat(root).why({Step: 'release-0126'}).wrap('Release 0.1.26 too?'), /second request for a release/);
  // Another kind is a first request.
  assert.strictEqual(chat(root).why({Step: 'access-1', Case: 'protection'}).end('Done.\n\nShould I give the reviewer write access to the repository?'), null);
});

test('a delegate does not ask the person: the request becomes a card to its parent', () => {
  for (const text of ['Should I push the branch?', '\u041f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438\u0442\u0435, \u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430, \u0440\u0435\u043b\u0438\u0437.', 'Done.\n\nPlease approve the merge.' + LINES()]) {
    const r = chat(garden(), {delegate: true}).end(text);
    assert.match(r, /question card to your parent/, text);
  }
  for (const text of ['Question: should the branch be pushed now?\nsources_checked: the plan', '# Callback: resume parent, x\n**Result:** done. Should I go on with the next step?', '## Request card\n| From \u2192 to | a \u2192 b |\n| Request | Please approve the merge |']) {
    assert.strictEqual(chat(garden(), {delegate: true}).end(text), null, text);
  }
});

test('exclusions: what is no request to the person ends as before', () => {
  const root = garden();
  const pass = (text, c = chat(root)) => assert.strictEqual(c.end(text), null, text);
  // An answer to the person's own question.
  pass('Run `npm test` in the package folder. Then please check the line with the totals.', chat(root, {first: 'How do I run the tests?'}));
  // Offers that wait for nothing.
  for (const t of ['Done. If you want, I can also add a test for it.', 'I can split it into two pull requests if you prefer.', 'Let me know if you have questions.', '\u0413\u043e\u0442\u043e\u0432\u043e. \u0415\u0441\u043b\u0438 \u0445\u043e\u0442\u0438\u0442\u0435, \u043c\u043e\u0433\u0443 \u0435\u0449\u0451 \u0434\u043e\u0431\u0430\u0432\u0438\u0442\u044c \u0442\u0435\u0441\u0442.']) pass(t);
  // A question answered in the same paragraph, a quote, code.
  pass('Should we use the old parser? No: the docs say it is gone, so I used the new one.');
  pass('The helper asked: "Should I merge it?" I told it to wait for the checks.');
  pass('The script ends with:\n```\nShall I go on? [y/N]\n```\nIt runs without a terminal now.');
  pass('> Should I release it?\n\nThat was the old question; it is settled.');
  // A protection's refusal, reported once; the second report of the same one is stopped.
  const refused = 'The guard refused `git push origin main`. Please push it yourself if you still want it.', c = chat(root);
  pass(refused, c);
  assert.match(c.typed('Hm.').end(refused), /reported already/);
  // A real sign-in or payment, also twice.
  const sign = chat(root);
  for (let i = 0; i < 2; i++) pass('Please sign in to GitHub in the browser pane; I go on when it is done.', sign);
  pass('The plan needs a payment. Please pay the invoice on the billing page.');
  // A sign-in beside another request does not carry that one.
  assert.match(chat(root).end('Please sign in to npm in the browser pane.\n\nShould I publish 0.1.24 after that?'), /no record of its reasons/);
  // An ordinary report, and the plain copy of the question that the wrap-up of this turn already asked.
  pass(REPORT);
  const w = chat(root);
  assert.strictEqual(w.why({Step: 'merge-52', Case: 'protection'}).wrap('Should I merge PR 52?'), null);
  pass('Should I merge PR 52?', w);
});

test('asked each time: a protection, a final deletion and a hook change have no kind', () => {
  const root = garden();
  for (const [text, Case, step] of [['Should I turn off the push guard for this run?', 'protection', 'guard'], ['May I delete the old release branch for good?', 'effect', 'del'], ['Should I change the hook settings of this garden?', 'protection', 'hook']]) {
    assert.strictEqual(chat(root).why({Case, Step: step + '-1'}).end('Done.\n\n' + text), null, text);
    assert.strictEqual(chat(root).why({Case, Step: step + '-2'}).end('Done.\n\n' + text.replace('?', ' too?')), null, text + ', second time');
  }
});

test('a kind counts while it waits: an old answered request, or an answered setup proposal, lets the next one through', () => {
  const root = garden(), log = path.join(root, '.cadence/hooks/asks.jsonl');
  const old = chat(root), at = new Date(Date.now() - 2 * 864e5).toISOString();
  fs.appendFileSync(log, JSON.stringify({at, session: old.id, chat: 'local_' + old.id, transcript: old.file, offset: 0, plain: true, text: 'Should I release 0.1.20?', step: 'release-0120', case: 'effect', kind: 'release', labels: []}) + '\n');
  old.typed('yes');
  assert.strictEqual(chat(root).why({Step: 'release-0121'}).end('Ready.\n\nShould I release 0.1.21?'), null, 'answered two days ago');
  // Within a day the kind is a second request; a proposed setup that the person answered settles it.
  const next = 'Ready.\n\nShould I release 0.1.22?';
  assert.match(chat(root).why({Step: 'release-0122'}).end(next), /second request for a release/);
  const p = chat(root);
  assert.strictEqual(p.why({Step: 'release-0122', Setup: 'propose a standing permission for releases that passed the checks'}).end(next), null);
  p.typed('no, I want to see each one');
  assert.strictEqual(chat(root).why({Step: 'release-0122', Setup: 'the person turned the standing permission down'}).end(next), null);
  // Two questions of one kind in the same dialog are no repeat of each other.
  process.env.CLAUDE_PROJECT_DIR = garden();
  const q = n => ({question: `Should I release 0.1.3${n}?`, header: 'Release', multiSelect: false, options: [{label: 'Yes'}, {label: 'No'}]});
  const d = chat(process.env.CLAUDE_PROJECT_DIR).why({Step: 'release-0131', ask: q(1).question}).why({Step: 'release-0132', ask: q(2).question});
  assert.strictEqual(gate.decide({tool_name: 'AskUserQuestion', session_id: 'D1', transcript_path: d.file, tool_input: {questions: [q(1), q(2)]}}, null, {}).decision, 'allow');
});

test('no false alarm: Russian words that only look like verbs, a short noun phrase, a reported request, an old question of the person', () => {
  const root = garden();
  for (const t of ['\u0415\u0441\u0442\u044c \u0432\u043e\u043f\u0440\u043e\u0441\u044b?', '\u0415\u0441\u0442\u044c \u043b\u0438 \u0441\u043c\u044b\u0441\u043b \u0434\u0435\u043b\u0430\u0442\u044c \u044d\u0442\u043e \u0441\u0435\u0439\u0447\u0430\u0441?', '\u041e\u043f\u044f\u0442\u044c?', '\u0425\u043e\u0442\u044c \u0447\u0442\u043e-\u0442\u043e?', '\u041f\u043e\u0447\u0442\u0438 \u0433\u043e\u0442\u043e\u0432\u043e?', 'Merge order?', 'The card says: please approve the release.'])
    assert.strictEqual(chat(root).end('Notes.\n\n' + t), null, t);
  // From a measured sample: a decision announced for later, a request to refrain, a bare "you're welcome".
  for (const t of ['So I sent on a proposal for an automatic block, which would need your decision later.', 'One step needs your decision, but only after the guard passes review.', 'Until then please run no long rounds, and the test suite only with one worker.', '\u041f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430!'])
    assert.strictEqual(chat(root).end('Notes.\n\n' + t), null, t);
  // A request that waits now is still one, also in the third person in Russian.
  assert.ok(chat(root).end('Notes.\n\nOne step needs your decision now.'));
  assert.ok(chat(root).end('Notes.\n\n\u0412\u043e\u043f\u0440\u043e\u0441 \u043f\u0440\u043e \u043a\u043e\u043f\u0438\u044e \u043f\u0440\u043e\u0435\u043a\u0442\u0430 \u0432\u0441\u0451 \u0435\u0449\u0451 \u0436\u0434\u0451\u0442 \u0432\u0430\u0448\u0435\u0433\u043e \u043e\u0442\u0432\u0435\u0442\u0430.'));
  // A Russian request is still one.
  assert.ok(chat(root).end('\u0413\u043e\u0442\u043e\u0432\u043e.\n\n\u0412\u044b\u043f\u0443\u0441\u0442\u0438\u0442\u044c 0.1.24 \u0441\u0435\u0439\u0447\u0430\u0441?'));
  // The person's question counts only while it is the last message the chat got.
  const c = chat(root, {first: 'How do I run the tests?'});
  fs.appendFileSync(c.file, JSON.stringify({type: 'user', isMeta: true, origin: {kind: 'peer'}, turnOrigin: 'peer', timestamp: new Date().toISOString(), message: {role: 'user', content: 'Card from another session: go on with the release.'}}) + '\n');
  assert.match(c.end('Done. Please approve the release in the other chat.'), /no record of its reasons/);
});

// A send-back keeps the report: each text at the end of a turn asks for the whole answer again in the last message.
const AGAIN = /Your last message must hold your whole answer again\./;
const refused = 'The guard refused `git push origin main`. Please push it yourself if you still want it.';
const SENT_BACK = {
  'no record': () => chat(garden()).end(ASKS[0][1]),
  'labels shown': () => chat(garden()).why().end(ASKS[0][1] + LINES()),
  'open already': () => { const c = chat(garden()); c.why().end(ASKS[0][1]); return c.typed('What about the docs?').why().end(ASKS[0][1]); },
  'kind again': () => { const root = garden(); chat(root).why().end(ASKS[0][1]); return chat(root).why({Step: 'release-0125'}).end('Ready.\n\nShall I release 0.1.25 as well?'); },
  'refusal reported already': () => { const r = chat(garden()); r.end(refused); return r.typed('Hm.').end(refused); },
  'to the parent': () => chat(garden(), {delegate: true}).end('Should I push the branch?'),
};
for (const [name, run] of Object.entries(SENT_BACK)) test(`a send-back keeps the report: ${name}`, () => assert.match(run() || '', AGAIN, name));

test('outside the rule: the switch, no text, a broken input', () => {
  const root = garden();
  fs.writeFileSync(path.join(root, '.cadence/hooks/config.json'), JSON.stringify({ownerAskGate: {off: {expires: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10), reason: 'test'}}}));
  assert.strictEqual(chat(root).end(ASKS[0][1]), null);
  const c = chat(garden());
  assert.strictEqual(c.end('', {last_assistant_message: undefined}), null);
  const r = spawnSync(process.execPath, [HOOK], {encoding: 'utf8', input: '{"hook_event_name": "Stop", ', env: {...process.env, CLAUDE_PROJECT_DIR: garden()}});
  assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
  assert.strictEqual(typeof gate.plainAsks, 'function');
});
