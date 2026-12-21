'use strict';
// Owner approval: a proposed hook change applies only after the person's own word in chat, bound to
// the change shown right before it; the writer folder; claude launches; input tools while waiting.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {spawnSync} = require('node:child_process');

const approval = require('../hooks/owner-approval.cjs');
const guard = require('../hooks/config-guard.cjs');
const sw = require('../hooks/sole-writer.cjs');
const rules = require('../hooks/config-rules.cjs');

const YES = '\u0434\u0430';
const T0 = new Date('2026-12-18T10:00:00Z');
const at = min => new Date(T0.getTime() + min * 60000);

function garden() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-approval-'));
  fs.mkdirSync(path.join(root, '.cadence', 'hooks'), {recursive: true});
  fs.writeFileSync(path.join(root, '.cadence', 'hooks', 'config.json'), JSON.stringify({soleWriter: {writerSessions: ['local_old']}}));
  return root;
}
const cfgOf = root => JSON.parse(fs.readFileSync(path.join(root, '.cadence', 'hooks', 'config.json'), 'utf8'));

// A transcript as the host writes it: assistant text of a turn, then the prompt with its origin.
function transcript(root, name, turns) {
  const file = path.join(root, `${name}.jsonl`);
  const lines = [];
  for (const t of turns) {
    if (t.say) lines.push({type: 'assistant', message: {role: 'assistant', content: [{type: 'text', text: t.say}]}});
    if (t.box) lines.push({type: 'assistant', message: {role: 'assistant', content: [{type: 'tool_use', name: 'mcp__ccd_turn__wrap_up', input: {ask: t.box, recap: 'r'}}]}});
    if (t.askq) lines.push({type: 'assistant', message: {role: 'assistant', content: [{type: 'tool_use', name: 'AskUserQuestion', input: {questions: [{question: t.askq, header: 'h', options: [{label: 'Yes'}, {label: 'No'}]}]}}]}});
    if (t.tool) lines.push({type: 'user', message: {role: 'user', content: [{type: 'tool_result', content: 'ok'}]}});
    if (t.prompt !== undefined) {
      // The desktop app adds a reminder block to the person's message (t.reminder).
      const content = t.reminder ? [{type: 'text', text: `<system-reminder>\n${t.reminder}\n</system-reminder>`}, {type: 'text', text: t.prompt}] : t.prompt;
      const e = {type: 'user', ...(t.id ? {promptId: t.id} : {}), timestamp: (t.when || at(5)).toISOString(), message: {role: 'user', content}};
      if (t.origin === 'human') Object.assign(e, {origin: {kind: 'human'}, turnOrigin: 'human', clientPlatform: 'android'});
      if (t.origin === 'peer') Object.assign(e, {isMeta: true, origin: {kind: 'peer', from: 'local_x', hostInjected: true}, turnOrigin: 'peer', promptSource: 'system'});
      if (t.origin === 'task') Object.assign(e, {origin: {kind: 'task-notification'}, turnOrigin: 'task_notification'});
      if (t.origin === 'compaction') Object.assign(e, {turnOrigin: 'human'});
      if (t.origin === 'sdk') Object.assign(e, {turnOrigin: 'sdk', promptSource: 'sdk', entrypointInherited: true});
      lines.push(e);
    }
  }
  fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  return file;
}
// One prompt through the hook (UserPromptSubmit), then settlement at the turn's end (Stop).
function say(root, {session = 'S1', id, prompt, file, now = at(5)}) {
  const r = approval.onPrompt({session_id: session, prompt_id: id, prompt, transcript_path: file, hook_event_name: 'UserPromptSubmit'}, root, now);
  const s = approval.settle({session_id: session, transcript_path: file, hook_event_name: 'Stop'}, root, {now, env: {}});
  // The first outcome: settled at Stop, or rejected at once when the prompt hook could tell.
  return {candidate: r.candidate, settled: s, notice: r.notice, first: s[0] || (r.notice ? {kind: 'rejected', reason: r.notice.reason} : undefined)};
}

test('an approval word typed by the person, right after the question, applies the change once', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  assert.match(p.code, /^[0-9a-f]{4}$/);
  assert.match(p.question, /^Hook change #[0-9a-f]{4}: set writer folder workspaces\/publisher-sole\. Approve\?/);
  assert.strictEqual(approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0}).code, p.code, 'same change, same code');
  const file = transcript(root, 'S1', [{say: `Please approve: **${p.question}**`, prompt: `${YES}.`, id: 'P1', origin: 'human'}]);
  const r = say(root, {id: 'P1', prompt: `${YES}.`, file});
  assert.ok(r.candidate);
  assert.deepStrictEqual(r.settled.map(x => x.kind), ['approved']);
  assert.deepStrictEqual(cfgOf(root).soleWriter, {writerSessions: ['local_old'], writerDirs: ['workspaces/publisher-sole']});
  assert.strictEqual(approval.readPending(root, at(6)).length, 0, 'settled change is gone');
  // The same prompt id again: no new candidate, nothing applied.
  const again = say(root, {id: 'P1', prompt: YES, file});
  assert.strictEqual(again.candidate, null);
  assert.deepStrictEqual(again.settled, []);
  // A later word with nothing pending is not even recorded.
  assert.strictEqual(say(root, {id: 'P2', prompt: YES, file}).candidate, null);
});

test('the question in the wrap-up box counts as shown; English words count too', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'waiver-add', key: 'soleWriter.off', expires: '2026-12-20', reason: 'model run'}, {now: T0});
  const file = transcript(root, 'S1', [{say: 'Done.', box: p.question, prompt: 'yes', id: 'P1', origin: 'human'}]);
  assert.deepStrictEqual(say(root, {id: 'P1', prompt: 'yes', file}).settled.map(x => x.kind), ['approved']);
  assert.deepStrictEqual(cfgOf(root).soleWriter.off, {expires: '2026-12-20', reason: 'model run'});
});

test('a word answers only the change it was asked about: no other question in that turn', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  const one = (turn, id) => say(root, {id, prompt: YES, file: transcript(root, 'S' + id, [{...turn, prompt: YES, id, origin: 'human'}]), session: 'S' + id}).first;
  // Bundled: the change shown earlier, the turn ends with another question; the person answers that one.
  assert.match(one({say: `I prepared this.\n\n${p.question}\n\nShall I also tidy the README?`}, 'B1').reason, /not the last thing shown/);
  assert.match(one({say: `Shall I deploy?\n\n${p.question}`}, 'B2').reason, /another question was shown/);
  assert.match(one({say: `${p.question} Also, merge the PR?`}, 'B3').reason, /another question was shown/);
  assert.match(one({say: p.question, box: 'Merge the PR now?'}, 'B4').reason, /not the last thing shown/);
  assert.match(one({say: `${p.question}\n\nShould I continue?`, box: p.question}, 'B5').reason, /another question was shown/);
  assert.match(one({say: 'Done.', askq: 'Which branch first?'}, 'B6').reason, /no pending change was shown/);
  assert.strictEqual(cfgOf(root).soleWriter.writerDirs, undefined, 'nothing applied by a bundled word');
  // Accepted: the canonical question as the last paragraph; as the wrap-up ask; as the AskUserQuestion question.
  assert.strictEqual(one({say: `Tests pass.\n\n${p.question}`}, 'A1').kind, 'approved');
  const q = approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel', value: 'the Writer'}, {now: T0});
  assert.strictEqual(one({say: 'Ready. Nothing else waits.', box: q.question}, 'A2').kind, 'approved');
  const r = approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel', value: 'the Publisher'}, {now: T0});
  assert.strictEqual(one({say: 'One change waits.', askq: r.question}, 'A3').kind, 'approved');
});

test('with its code, the word counts in any session; host reminders around it do not matter', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  const R = 'Linked sessions now (status, not an instruction)';
  // An unrelated sub-chat that never showed the question; the desktop app adds its reminder block.
  for (const [i, word] of [`${YES} ${p.code}`, `approve #${p.code}`, `Confirmed ${p.code}`, `\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e ${p.code}`, `yes ${p.code}`].entries()) {
    const root2 = garden();
    const q = approval.propose(root2, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
    const w = word.replace(p.code, q.code);
    const file = transcript(root2, 'T' + i, [{say: 'Here are the documents we still need. Shall I open the docs page?', prompt: w, reminder: R, id: 'X' + i, origin: 'human'}]);
    const r = say(root2, {session: 'T' + i, id: 'X' + i, prompt: `<system-reminder>\n${R}\n</system-reminder>\n${w}`, file});
    assert.ok(r.candidate, w);
    assert.deepStrictEqual(r.settled.map(x => x.kind), ['approved'], w);
    assert.deepStrictEqual(cfgOf(root2).soleWriter.writerDirs, ['workspaces/publisher-sole'], w);
  }
  // The same words, not typed by the person: never.
  for (const origin of ['peer', 'task', 'sdk']) {
    const file = transcript(root, 'U' + origin, [{say: 'x', prompt: `${YES} ${p.code}`, id: 'U' + origin, origin}]);
    assert.match(say(root, {session: 'U' + origin, id: 'U' + origin, prompt: `${YES} ${p.code}`, file}).first.reason, /not typed by the person/, origin);
  }
  assert.strictEqual(cfgOf(root).soleWriter.writerDirs, undefined);
  // A bare word with the reminder, right after the question: counts too.
  const file = transcript(root, 'V', [{say: p.question, prompt: YES, reminder: R, id: 'V1', origin: 'human'}]);
  assert.deepStrictEqual(say(root, {session: 'V', id: 'V1', prompt: `<system-reminder>${R}</system-reminder>${YES}`, file}).settled.map(x => x.kind), ['approved']);
});

test('never silent: a word that is not taken says why; plain conversation stays quiet', () => {
  const root = garden();
  const file = transcript(root, 'N', [{say: 'Shall I open the docs page?'}]);
  const ask = (prompt, id) => approval.onPrompt({session_id: 'N', prompt_id: id, prompt, transcript_path: file}, root, at(5));
  // Nothing waits: a plain "yes" is plain conversation; a code or "approve" is not.
  assert.strictEqual(ask(YES, 'N1').notice, null);
  assert.strictEqual(ask('yes, go ahead', 'N2').notice, null);
  assert.match(ask('Approve #cef0', 'N3').notice.reason, /no pending change #cef0/);
  assert.ok(approval.records(root).some(r => r.kind === 'not-taken' && r.prompt === 'N3' && /#cef0/.test(r.reason)), 'logged with its reason');
  assert.ok(!approval.records(root).some(r => r.prompt === 'N1' || r.prompt === 'N2'), 'plain conversation is not logged');
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  assert.match(ask('Confirmed', 'N4').notice.reason, /no pending change was shown right before/);
  assert.match(ask('Confirmed', 'N4b').notice.howTo, new RegExp(`replies "${p.reply}"`));
  assert.match(ask(YES, 'N5').notice.reason, /no pending change was shown/);
  assert.match(ask('approve #ffff', 'N6').notice.reason, /no pending change #ffff/);
  assert.match(ask(`please approve #${p.code} now`, 'N7').notice.reason, new RegExp(`names #${p.code} but has other words too; the reply must be sent alone \\("${p.reply}"\\)`));
  assert.match(ask('please approve this', 'N8').notice.reason, /not just an approval word/);
  // A rejection found at settlement reaches the person at Stop, once.
  const f2 = transcript(root, 'M', [{say: 'x', prompt: `${YES} ${p.code}`, id: 'M1', origin: 'peer'}]);
  approval.onPrompt({session_id: 'M', prompt_id: 'M1', prompt: `${YES} ${p.code}`, transcript_path: f2}, root, at(5));
  const stop = approval.onStop({session_id: 'M', transcript_path: f2}, root, at(6));
  assert.match(stop.tell, /Not applied: not typed by the person.*replies "/);
  assert.strictEqual(approval.onStop({session_id: 'M', transcript_path: f2}, root, at(7)).tell, null);
  assert.strictEqual(approval.onStop({session_id: 'M', transcript_path: f2, stop_hook_active: true}, root, at(7)).tell, null);
});

test('a change waits 24 hours by default, or the window the person set; invalid windows are refused', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  assert.strictEqual(p.expires, at(24 * 60).toISOString());
  // The person answers 23 hours later, from another session: it counts.
  const late = at(23 * 60);
  const file = transcript(root, 'L', [{say: 'Good morning', prompt: `${YES} ${p.code}`, id: 'L1', origin: 'human', when: late}]);
  assert.deepStrictEqual(say(root, {session: 'L', id: 'L1', prompt: `${YES} ${p.code}`, file, now: late}).settled.map(x => x.kind), ['approved']);
  for (const bad of [0, 169, 1.5, '24']) assert.throws(() => rules.setKey({}, 'ownerApproval.windowHours', bad), /whole number of hours from 1 to 168/, String(bad));
  const cfg = rules.setKey(cfgOf(root), 'ownerApproval.windowHours', 2);
  fs.writeFileSync(path.join(root, '.cadence', 'hooks', 'config.json'), JSON.stringify(cfg));
  assert.strictEqual(rules.approvalWindowHours(cfg), 2);
  const q = approval.propose(root, {op: 'writer', sessions: ['local_new'], add: true}, {now: T0});
  assert.strictEqual(q.expires, at(120).toISOString());
  assert.deepStrictEqual(rules.configProblems({ownerApproval: {windowHours: 500}}).map(x => x.key), ['ownerApproval.windowHours']);
  assert.strictEqual(rules.approvalWindowHours({ownerApproval: {windowHours: 500}}), 24);
});

test('an approval of an expired, withdrawn or applied change says which and when; expired asks to propose again', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  const late = at(24 * 60 + 36);
  const ask = (prompt, id, now = late) => approval.onPrompt({session_id: 'E', prompt_id: id, prompt, transcript_path: path.join(root, 'none.jsonl')}, root, now);
  const r = ask(`${YES} ${p.code}`, 'E1');
  assert.strictEqual(r.notice.why, 'expired');
  assert.match(r.notice.reason, new RegExp(`#${p.code} expired at ${at(24 * 60).toISOString().replace(/\./g, '\\.')}`));
  assert.match(r.notice.howTo, /Propose the same change again now; it gets a new code .* in this same turn, tell the person it expired and ask again/);
  assert.ok(approval.records(root).some(x => x.kind === 'expired' && x.code === p.code), 'the expiry is recorded');
  // Withdrawn and applied changes name what happened.
  const w = approval.propose(root, {op: 'writer', sessions: ['local_w'], add: true}, {now: late});
  approval.withdraw(root, w.code, at(24 * 60 + 40));
  assert.match(ask(`${YES} ${w.code}`, 'E3', at(24 * 60 + 41)).notice.reason, new RegExp(`#${w.code} was withdrawn at `));
  const a = approval.propose(root, {op: 'writer', sessions: ['local_a'], add: true}, {now: late});
  const fa = transcript(root, 'E4', [{say: 'x', prompt: `${YES} ${a.code}`, id: 'E4', origin: 'human', when: at(24 * 60 + 42)}]);
  assert.deepStrictEqual(say(root, {session: 'E4', id: 'E4', prompt: `${YES} ${a.code}`, file: fa, now: at(24 * 60 + 42)}).settled.map(x => x.kind), ['approved']);
  assert.match(ask(`${YES} ${a.code}`, 'E5', at(24 * 60 + 43)).notice.reason, new RegExp(`#${a.code} was already approved and applied at `));
});

// The person typed the word while the change waited; the turn ran on and ended after the change expired.
test('a word typed in time counts when its turn ends after the change expired', () => {
  for (const [name, bare] of [['with the code', false], ['a bare word', true]]) {
    const root = garden(), p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0}), word = bare ? YES : `${YES} ${p.code}`;
    const edge = at(24 * 60 - 1), end = at(24 * 60 + 90);
    // The host writes the prompt after this hook, so its time there can be a little later.
    assert.strictEqual(say(root, {session: 'L', id: 'L1', prompt: word, file: transcript(root, 'L', [{say: p.question}]), now: edge}).candidate.prompt, 'L1', name);
    const file = transcript(root, 'L', [{say: p.question, prompt: word, id: 'L1', origin: 'human', when: at(24 * 60 + 1)}]);
    // Meanwhile other sessions look at what waits: the change is no longer offered, but it stays for the word.
    assert.deepStrictEqual(approval.readPending(root, at(24 * 60 + 30)), [], name);
    assert.match(approval.onPrompt({session_id: 'M', prompt_id: 'M1', prompt: `${YES} ${p.code}`, transcript_path: path.join(root, 'none.jsonl')}, root, at(24 * 60 + 31)).notice.reason, new RegExp(`#${p.code} expired at `), name);
    const stop = approval.onStop({session_id: 'L', transcript_path: file}, root, end);
    assert.match(stop.tell, new RegExp(`^Hook config approval: Applied: `), name);
    assert.deepStrictEqual(cfgOf(root).soleWriter.writerDirs, ['workspaces/publisher-sole'], name);
    assert.strictEqual(approval.readPending(root, end).length, 0, name);
    assert.ok(!approval.records(root).some(r => r.kind === 'expired' && r.code === p.code), name + ': it was applied, not expired');
  }
  // Meanwhile another session is told that the change expired and proposes it again: once the word
  // applies the first, the second is withdrawn, so nobody is asked again about a change in force.
  {
  const twin = garden(), change = {op: 'writer', sessions: ['local_t'], add: true}, p = approval.propose(twin, change, {now: T0});
  say(twin, {session: 'K', id: 'K1', prompt: `${YES} ${p.code}`, file: transcript(twin, 'K', [{say: p.question}]), now: at(24 * 60 - 1)});
  const q = approval.propose(twin, change, {now: at(24 * 60 + 5)});
  assert.notStrictEqual(q.code, p.code);
  const tell = approval.onStop({session_id: 'K', transcript_path: transcript(twin, 'K', [{say: p.question, prompt: `${YES} ${p.code}`, id: 'K1', origin: 'human', when: at(24 * 60)}])}, twin, at(24 * 60 + 10)).tell;
  assert.match(tell, new RegExp(`^Hook config approval: Applied: Hook change #${p.code}: .* The same change, proposed again as #${q.code}, is withdrawn: do not ask about it again\\.`));
  assert.deepStrictEqual(approval.readPending(twin, at(24 * 60 + 11)), []);
  assert.deepStrictEqual(cfgOf(twin).soleWriter.writerSessions, ['local_old', 'local_t']);
  const late = approval.onPrompt({session_id: 'M', prompt_id: 'M2', prompt: `${YES} ${q.code}`, transcript_path: path.join(twin, 'none.jsonl')}, twin, at(24 * 60 + 12));
  assert.match(late.notice.reason, new RegExp(`#${q.code} was withdrawn at .* \\(the same change was applied as #${p.code}\\)`));
  }
  // A word that is not taken lets the change expire then; a word for another change does not keep it.
  const root = garden(), p = approval.propose(root, {op: 'writer', sessions: ['local_p'], add: true}, {now: T0}), o = approval.propose(root, {op: 'writer', sessions: ['local_o'], add: true}, {now: T0});
  const file = transcript(root, 'N', [{say: p.question, prompt: `${YES} ${p.code}`, id: 'N1', origin: 'peer'}]);
  approval.onPrompt({session_id: 'N', prompt_id: 'N1', prompt: `${YES} ${p.code}`, transcript_path: file}, root, at(24 * 60 - 1));
  assert.deepStrictEqual(approval.readPending(root, at(24 * 60 + 2)), []);
  assert.deepStrictEqual(fs.readdirSync(path.join(root, '.cadence/hooks/pending')), [p.code + '.json'], 'only the change that the word names stays');
  assert.match(approval.onStop({session_id: 'N', transcript_path: file}, root, at(24 * 60 + 5)).tell, /Not applied: not typed by the person/);
  assert.strictEqual(fs.readdirSync(path.join(root, '.cadence/hooks/pending')).length, 0);
  assert.deepStrictEqual(approval.records(root).filter(r => r.kind === 'expired').map(r => r.code).sort(), [p.code, o.code].sort());
  assert.deepStrictEqual(cfgOf(root).soleWriter.writerSessions, ['local_old']);
});

test('each proposal gets a fresh code: an old reply never approves a later proposal of the same change', () => {
  const root = garden();
  const change = {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']};
  const seen = new Set();
  let prev = null;
  for (let i = 0; i < 25; i++) {
    const p = approval.propose(root, change, {now: at(i)});
    assert.strictEqual(approval.propose(root, change, {now: at(i)}).code, p.code, 'while it waits, the same change keeps its code');
    assert.ok(!seen.has(p.code), `code ${p.code} was used before`);
    seen.add(p.code);
    if (prev) assert.match(approval.onPrompt({session_id: 'F', prompt_id: 'F' + i, prompt: `${YES} ${prev}`, transcript_path: path.join(root, 'none.jsonl')}, root, at(i)).notice.reason, /was withdrawn at/);
    approval.withdraw(root, p.code, at(i));
    prev = p.code;
  }
  // Codes named in older records (before proposals were recorded) are never handed out again.
  fs.appendFileSync(path.join(root, '.cadence', 'hooks', 'approvals.jsonl'), JSON.stringify({kind: 'not-taken', reason: 'no pending change #cef0 (settled, expired, withdrawn or never proposed)'}) + '\n');
  assert.ok(approval.usedCodes(root).has('cef0'));
});

test('a yes with other words to another question is logged but not raised; after a shown change it is', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  const other = transcript(root, 'Y', [{box: 'Create the new sub-chat?'}]);
  const r = approval.onPrompt({session_id: 'Y', prompt_id: 'Y1', prompt: 'Yes, create it', transcript_path: other}, root, at(5));
  assert.strictEqual(r.notice, null);
  assert.ok(approval.records(root).some(x => x.kind === 'not-taken' && x.prompt === 'Y1' && x.quiet), 'still logged');
  const shown = transcript(root, 'Y2', [{say: p.question}]);
  assert.match(approval.onPrompt({session_id: 'Y2', prompt_id: 'Y2', prompt: 'Yes, do it', transcript_path: shown}, root, at(5)).notice.reason, /not just an approval word/);
});

test('no prompt id from the host: matched by session, text and time', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  let file = transcript(root, 'Q', [{say: 'Anything else?'}]);
  const r = approval.onPrompt({session_id: 'Q', prompt: `${YES} ${p.code}`, transcript_path: file}, root, at(5));
  assert.ok(r.candidate && r.candidate.text && !r.candidate.promptId);
  file = transcript(root, 'Q', [{say: 'Anything else?', prompt: `${YES} ${p.code}`, origin: 'human', when: at(5)}]);
  assert.deepStrictEqual(approval.settle({session_id: 'Q', transcript_path: file}, root, {now: at(6), env: {}}).map(x => x.kind), ['approved']);
  // The same without an id from another session's message: rejected.
  const q = approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel', value: 'the Writer'}, {now: T0});
  file = transcript(root, 'Q2', [{say: 'x'}]);
  approval.onPrompt({session_id: 'Q2', prompt: `${YES} ${q.code}`, transcript_path: file}, root, at(5));
  file = transcript(root, 'Q2', [{say: 'x', prompt: `${YES} ${q.code}`, origin: 'peer', when: at(5)}]);
  assert.match(approval.settle({session_id: 'Q2', transcript_path: file}, root, {now: at(6), env: {}})[0].reason, /not typed by the person/);
});

test('one tap: the reply button under the wrap-up question counts', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer-dirs', dirs: ['workspaces/publisher-sole']}, {now: T0});
  assert.strictEqual(p.reply, `\u0414\u0430 ${p.code}`);
  assert.ok(p.reply.length <= 24, 'fits a button label');
  // The click arrives as the person's prompt with the button's label.
  const file = transcript(root, 'B', [{say: 'Both PRs are green.', box: p.question, prompt: p.reply, id: 'B1', origin: 'human'}]);
  assert.deepStrictEqual(say(root, {session: 'B', id: 'B1', prompt: p.reply, file}).settled.map(x => x.kind), ['approved']);
});

test('a change is checked strictly: malformed, empty or no-op changes are refused; losses are warned', () => {
  const root = garden();
  const seed = path.join(root, '.cadence', 'hooks', 'config.json');
  fs.writeFileSync(seed, JSON.stringify({soleWriter: {writerSessions: ['local_pub123'], writerDirs: ['workspaces/publisher-sole']}}, null, 2));
  // The malformed shape that cleared the pin: a field the op does not take.
  assert.throws(() => approval.propose(root, {op: 'writer', dir: 'workspaces/publisher-sole'}, {now: T0}), /unknown field dir/);
  assert.throws(() => approval.propose(root, {op: 'writer'}, {now: T0}), /nothing to do/);
  assert.throws(() => approval.propose(root, {op: 'writer', sessions: []}, {now: T0}), /nothing to do/);
  assert.throws(() => approval.propose(root, {op: 'writer', sessions: 'local_x12345'}, {now: T0}), /list of non-empty strings/);
  assert.throws(() => approval.propose(root, {op: 'writer', add: true}, {now: T0}), /nothing to do|add needs/);
  assert.throws(() => approval.propose(root, {op: 'writer-dirs', dir: ['x']}, {now: T0}), /unknown field dir/);
  assert.throws(() => approval.propose(root, {op: 'writer-dirs', clear: 'yes'}, {now: T0}), /true or false/);
  assert.throws(() => approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel'}, {now: T0}), /needs a value/);
  assert.throws(() => approval.propose(root, {op: 'frob'}, {now: T0}), /unknown change/);
  assert.throws(() => approval.propose(root, null, {now: T0}), /object with an op/);
  // No-op: the change leaves the config as it is.
  assert.throws(() => approval.propose(root, {op: 'writer', sessions: ['local_pub123']}, {now: T0}), /leaves the hook config as it is/);
  assert.throws(() => approval.propose(root, {op: 'unset', key: 'rulesCard'}, {now: T0}), /leaves the hook config as it is/);
  assert.throws(() => approval.propose(root, {op: 'writer-dirs', remove: ['workspaces/elsewhere']}, {now: T0}), /leaves the hook config as it is/);
  assert.strictEqual(approval.readPending(root, T0).length, 0, 'nothing refused is pending');
  // Losing a writer, or turning a check off, is spelled out in the question the person approves.
  const clear = approval.propose(root, {op: 'writer', clear: true}, {now: T0});
  assert.match(clear.question, /clear the pinned writer sessions \(WARNING: writer session local_pub123 loses write access; no writer of this kind remains\)\. Approve\?/);
  const swap = approval.propose(root, {op: 'writer', sessions: ['local_new456']}, {now: T0});
  assert.match(swap.summary, /pin writer session local_new456 \(WARNING: writer session local_pub123 loses write access\)$/);
  const dirs = approval.propose(root, {op: 'writer-dirs', remove: ['workspaces/publisher-sole']}, {now: T0});
  assert.match(dirs.summary, /WARNING: the session started in workspaces\/publisher-sole loses write access; no writer of this kind remains/);
  const off = approval.propose(root, {op: 'waiver-add', key: 'soleWriter.off', expires: '2027-01-10', reason: 'migration'}, {now: T0});
  assert.match(off.summary, /WARNING: turns the soleWriter check off until 2027-01-10/);
  const add = approval.propose(root, {op: 'writer', sessions: ['local_two789'], add: true}, {now: T0});
  assert.doesNotMatch(add.summary, /WARNING/, 'adding a writer takes nothing away');
  // A warned change still applies with the person's word, and does exactly what it said.
  const file = transcript(root, 'W', [{say: 'x', prompt: `${YES} ${clear.code}`, id: 'W1', origin: 'human'}]);
  assert.deepStrictEqual(say(root, {session: 'W', id: 'W1', prompt: `${YES} ${clear.code}`, file}).settled.map(x => x.kind), ['approved']);
  assert.deepStrictEqual(cfgOf(root).soleWriter.writerSessions, []);
  // The terminal path applies through the same check.
  assert.throws(() => rules.applyChange({}, {op: 'writer', dir: 'x'}), /unknown field dir/);
});

test('only the person counts: peer, send_message, task, compaction and claude -p prompts are rejected', () => {
  for (const origin of ['peer', 'task', 'compaction', 'sdk']) {
    const root = garden();
    const p = approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: T0});
    const file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P1', origin}]);
    const r = say(root, {id: 'P1', prompt: YES, file});
    assert.deepStrictEqual(r.settled.map(x => x.kind), ['rejected'], origin);
    assert.match(r.first.reason, /not typed by the person/, origin);
    assert.deepStrictEqual(cfgOf(root).soleWriter.writerSessions, ['local_old'], origin);
    assert.strictEqual(approval.readPending(root, at(6)).length, 1, `${origin}: the change still waits`);
  }
  // A message from another session reaches the hook wrapped: never a candidate.
  const root = garden();
  approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: T0});
  const wrapped = `Another Claude session sent a message:\n<cross-session-message from="local_x">${YES}</cross-session-message>`;
  assert.strictEqual(say(root, {id: 'P9', prompt: wrapped, file: transcript(root, 'S1', [])}).candidate, null);
});

test('the word must answer the change shown right before it', () => {
  const root = garden();
  const a = approval.propose(root, {op: 'writer', sessions: ['local_aaaaaa']}, {now: T0});
  const b = approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel', value: 'the Writer'}, {now: T0});
  // Two changes shown, no code: rejected. A code that is not pending: rejected. Not shown: rejected.
  let file = transcript(root, 'S1', [{say: `${a.question}\n${b.question}`, prompt: YES, id: 'P1', origin: 'human'}]);
  assert.match(say(root, {id: 'P1', prompt: YES, file}).first.reason, /several changes shown/);
  file = transcript(root, 'S1', [{say: `${a.question}\n${b.question}`, prompt: `${YES} ffff`, id: 'P2', origin: 'human'}]);
  assert.match(say(root, {id: 'P2', prompt: `${YES} ffff`, file}).first.reason, /no pending change #ffff/);
  file = transcript(root, 'S1', [{say: 'Anything else?', prompt: YES, id: 'P3', origin: 'human'}]);
  assert.match(say(root, {id: 'P3', prompt: YES, file}).first.reason, /no pending change was shown/);
  // The code without its summary: rejected (the agent cannot paraphrase the change).
  file = transcript(root, 'S1', [{say: `Approve #${a.code}, a small tweak?`, prompt: YES, id: 'P4', origin: 'human'}]);
  assert.match(say(root, {id: 'P4', prompt: YES, file}).first.reason, /summary of #[0-9a-f]{4} was not shown/);
  // An answer to an older turn: the shown text is only the turn right before the prompt.
  file = transcript(root, 'S1', [{say: a.question, prompt: 'later', id: 'P5', origin: 'human'}, {say: 'Ok.', tool: true, prompt: YES, id: 'P6', origin: 'human'}]);
  assert.match(say(root, {id: 'P6', prompt: YES, file}).first.reason, /no pending change was shown/);
  // The right code with both shown: only that change applies.
  file = transcript(root, 'S1', [{say: `${a.question}\n${b.question}`, prompt: `${YES} ${b.code}`, id: 'P7', origin: 'human'}]);
  assert.deepStrictEqual(say(root, {id: 'P7', prompt: `${YES} ${b.code}`, file}).settled.map(x => x.kind), ['approved']);
  assert.strictEqual(cfgOf(root).rulesCard.writeChannel, 'the Writer');
  assert.deepStrictEqual(approval.readPending(root, at(6)).map(p => p.code), [a.code]);
});

test('expired changes, early words and other transcripts are rejected; an unwritten prompt waits', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: T0});
  // Typed before the change existed.
  let file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P1', origin: 'human', when: at(-1)}]);
  assert.match(say(root, {id: 'P1', prompt: YES, file}).first.reason, /outside the change's window/);
  // Candidate recorded for another transcript than the one the host names now.
  approval.onPrompt({session_id: 'S1', prompt_id: 'P2', prompt: `${YES} ${p.code}`, transcript_path: path.join(root, 'forged.jsonl')}, root, at(5));
  assert.match(approval.settle({session_id: 'S1', transcript_path: file}, root, {now: at(5), env: {}})[0].reason, /another transcript/);
  // Not in the transcript yet: stays open, then settles once the host has written it.
  file = transcript(root, 'S1', [{say: p.question}]);
  assert.strictEqual(say(root, {id: 'P3', prompt: YES, file}).settled.length, 0);
  file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P3', origin: 'human'}]);
  assert.deepStrictEqual(approval.settle({session_id: 'S1', transcript_path: file}, root, {now: at(6), env: {}}).map(x => x.kind), ['approved']);
  // Expired: gone after PENDING_MINUTES.
  const q = approval.propose(root, {op: 'set', key: 'rulesCard.writeChannel', value: 'the Writer'}, {now: T0});
  const late = at(approval.PENDING_MINUTES + 1);
  file = transcript(root, 'S2', [{say: q.question, prompt: YES, id: 'P4', origin: 'human', when: late}]);
  const r = say(root, {session: 'S2', id: 'P4', prompt: YES, file, now: late});
  assert.strictEqual(r.candidate, null, 'nothing pending any more');
  assert.strictEqual(approval.readPending(root, late).length, 0);
  // Invalid changes are refused when proposed.
  assert.throws(() => approval.propose(root, {op: 'waiver-add', key: 'soleWriter.off', expires: '2026-12-20'}, {now: T0}), /no reason/);
  assert.throws(() => approval.propose(root, {op: 'writer-dirs', dirs: ['.']}, {now: T0}), /not a writer folder/);
});

test('guard: terminal, transcripts, writer folder, claude launches and input tools while a change waits', () => {
  const root = garden();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'owner-approval-home-'));
  process.env.CADENCE_HOME_DIR = home;
  try {
    const cfg = {soleWriter: {writerDirs: ['workspaces/publisher-sole']}};
    const d = input => guard.decide({cwd: root, ...input}, cfg, root, at(5)).decision;
    const term = command => ({tool_name: 'mcp__terminal__run_in_terminal', tool_input: {command}});
    const bash = command => ({tool_name: 'Bash', tool_input: {command}});
    assert.strictEqual(d(term('Set-Content .cadence/hooks/config.json "{}"')), 'deny');
    assert.strictEqual(d(term('npx some-cli hooks config writer --session local_me')), 'deny');
    assert.strictEqual(d(term('npx some-cli hooks remove --yes')), 'deny');
    assert.strictEqual(d(term('Get-Content .cadence/hooks/config.json')), 'pass');
    assert.strictEqual(d({tool_name: 'Edit', tool_input: {file_path: path.join(home, '.claude', 'projects', 'D--garden', 'S1.jsonl')}}), 'deny');
    assert.strictEqual(d(bash(`echo '{}' >> "${path.join(home, '.claude', 'projects', 'D--garden', 'S1.jsonl').replace(/\\/g, '/')}"`)), 'deny');
    const t = path.join(home, '.claude', 'projects', 'D--garden', 'S1.jsonl').replace(/\\/g, '/');
    assert.strictEqual(d(bash(`python tools/origins.py "${t}"`)), 'pass', 'a transcript handed to a program is read');
    assert.strictEqual(d(bash(`find "${path.dirname(t)}" -name "*.jsonl"`)), 'pass', 'find over transcripts');
    assert.strictEqual(d(bash(`sed -i 's/a/b/' "${t}"`)), 'deny', 'sed -i on a transcript');
    assert.strictEqual(d({tool_name: 'Write', tool_input: {file_path: path.join(home, '.claude', 'projects', 'D--garden', 'memory', 'note.md')}}), 'pass', 'the memory folder is the assistants\' notes');
    assert.strictEqual(d(bash(`echo "- [x](x.md)" >> "${path.join(home, '.claude', 'projects', 'D--garden', 'memory', 'MEMORY.md').replace(/\\/g, '/')}"`)), 'pass', 'memory index append');
    assert.strictEqual(d({tool_name: 'Write', tool_input: {file_path: path.join(root, 'workspaces', 'publisher-sole', 'CLAUDE.md')}}), 'deny');
    assert.strictEqual(d({tool_name: 'Write', tool_input: {file_path: path.join(root, 'workspaces', 'publisher-sole', '.claude', 'settings.json')}}), 'deny');
    assert.strictEqual(d({tool_name: 'Write', tool_input: {file_path: path.join(root, 'workspaces', 'publisher-sole', 'notes.md')}}), 'pass');
    // The writer's tooling (its write-trail tool): no assistant changes it; running it still works.
    assert.strictEqual(d({tool_name: 'Edit', tool_input: {file_path: path.join(root, 'workspaces', 'publisher-sole', 'tools', 'trail.py')}}), 'deny');
    for (const c of ['sed -i "s/gaps/x/" workspaces/publisher-sole/tools/trail.py', 'cp /tmp/t.py workspaces/publisher-sole/tools/trail.py', 'echo pass >> workspaces/publisher-sole/tools/trail.py', 'rm -rf workspaces/publisher-sole/tools']) assert.strictEqual(d(bash(c)), 'deny', c);
    for (const c of ['python -I workspaces/publisher-sole/tools/trail.py append req.json res.json --binding b.yaml --trail .cadence/publisher/write-trail.jsonl --at 2026-12-18T00:00:00Z', 'python -I workspaces/publisher-sole/tools/trail.py check workspaces/publisher-sole --trail .cadence/publisher/write-trail.jsonl', 'cat workspaces/publisher-sole/tools/PUBLISHER-BRIEF-TAIL.md']) assert.strictEqual(d(bash(c)), 'pass', c);
    for (const c of ['npx some-cli hooks config propose writer --session local_me', 'npx some-cli hooks config pending', 'npx some-cli hooks config withdraw a3f9']) assert.strictEqual(d(bash(c)), 'pass', c);
    // claude launches: the CLI itself, by any spelling; scripts that run it unless approved by content.
    for (const c of ['claude -p "yes"', '"$CLAUDE_CODE_EXECPATH" -p "yes" --max-turns 1', 'cd workspaces/publisher-sole && claude --print hi', 'npx @anthropic-ai/claude-code -p hi', '& claude.exe -p hi']) assert.strictEqual(d(bash(c)), 'deny', c);
    for (const c of ['claude', 'claude "fix it"', 'claude --continue', 'claude plugin test x -p y']) assert.strictEqual(d(bash(c)), 'deny', c);
    for (const c of ['claude --version', 'claude --help | grep model', 'claude plugin validate x', 'claude mcp list', 'npx @anthropic-ai/claude-code --version', 'npm install -g @anthropic-ai/claude-code@2.1.336']) assert.strictEqual(d(bash(c)), 'pass', c);
    assert.strictEqual(guard.decide({cwd: root, tool_name: 'PowerShell', tool_input: {command: "$t='C:\\x\\claude'; Get-ChildItem $t"}}, cfg, root, at(5)).decision, 'pass', 'a PowerShell assignment is not a program');
    fs.mkdirSync(path.join(root, 'runner', 'lib'), {recursive: true});
    const launcher = "const {spawnSync} = require('node:child_process');\nmodule.exports = (o, argv) => spawn" + "Sync(o.claude, argv, {cwd: o.root});\n";
    fs.writeFileSync(path.join(root, 'runner', 'lib', 'claude.cjs'), launcher);
    fs.writeFileSync(path.join(root, 'runner', 'run.cjs'), "const run = require('./lib/claude.cjs');\nrun({claude: 'claude', root: '.'}, ['-p', 'x']);\n");
    fs.writeFileSync(path.join(root, 'runner', 'other.cjs'), "const {spawnSync} = require('node:child_process');\nspawnSync(process.execPath, ['cli.mjs', 'bootstrap', '--runtimes', 'claude']);\n");
    assert.strictEqual(d(bash('node runner/run.cjs')), 'deny', 'a script that loads a launcher');
    assert.strictEqual(d(bash('node runner/other.cjs')), 'pass', 'a script that names claude as data');
    fs.writeFileSync(path.join(root, 'runner', 'doc.py'), 'def compare():\n    """Compare a headless `claude -p --output-format json` result."""\n    return 1\n');
    assert.strictEqual(d(bash('python runner/doc.py')), 'pass', 'claude -p only in a docstring');
    fs.writeFileSync(path.join(root, 'runner', 'go.sh'), '#!/bin/sh\nclaude -p "x" --max-turns 1\n');
    assert.strictEqual(d(bash('sh runner/go.sh')), 'deny', 'a shell script that runs claude -p');
    fs.writeFileSync(path.join(root, 'runner', 'sub.py'), 'import subprocess\nsubprocess.' + 'run(["claude", "-p", "x"])\n');
    assert.strictEqual(d(bash('python runner/sub.py')), 'deny', 'a Python script that runs claude');
    const sha = crypto.createHash('sha256').update(launcher).digest('hex');
    const approved = rules.addWaiver(cfg, 'claudeRunners.allow', {pattern: sha, expires: '2027-01-10', reason: 'model-run runner'}, at(0));
    assert.strictEqual(guard.decide({cwd: root, ...bash('node runner/run.cjs')}, approved, root, at(5)).decision, 'pass', 'approved runner by content');
    fs.appendFileSync(path.join(root, 'runner', 'lib', 'claude.cjs'), '// changed\n');
    assert.strictEqual(guard.decide({cwd: root, ...bash('node runner/run.cjs')}, approved, root, at(5)).decision, 'deny', 'a changed runner needs a new approval');
    // Input tools: only input aimed at Claude is paused, and only while a change waits.
    const aim = (session, input) => { const r = guard.decide({cwd: root, session_id: session, ...input}, cfg, root, at(5)); return r.decision; };
    const nav = (url, tabId) => ({tool_name: 'mcp__Claude_Browser__navigate', tool_input: {url, ...(tabId ? {tabId} : {})}});
    assert.strictEqual(aim('S1', nav('https://claude.ai/code')), 'pass', 'nothing waits');
    approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: at(1)});
    assert.strictEqual(aim('S1', nav('https://example.org/docs')), 'pass', 'an ordinary site while a change waits');
    assert.strictEqual(aim('S1', {tool_name: 'mcp__Claude_Browser__computer', tool_input: {action: 'left_click', coordinate: [1, 1]}}), 'pass', 'clicks on an ordinary site');
    assert.strictEqual(aim('S1', {tool_name: 'mcp__computer-use__type', tool_input: {text: YES}}), 'pass', 'computer use without the Claude app');
    for (const t of [nav('https://claude.ai/code/session_1'), nav('claude.com'), nav('https://app.claude.ai/x', 't2'), {tool_name: 'mcp__claude-in-chrome__navigate', tool_input: {url: 'https://claude.ai'}},
      {tool_name: 'mcp__computer-use__request_access', tool_input: {apps: ['Claude']}}, {tool_name: 'mcp__computer-use__open_application', tool_input: {app: 'Claude'}}]) assert.strictEqual(aim('S1', t), 'deny', JSON.stringify(t.tool_input));
    // A batch is read step by step, in both browsers.
    for (const tool of ['mcp__Claude_Browser__browser_batch', 'mcp__claude-in-chrome__browser_batch', 'mcp__remote-devices__Claude_Browser__browser_batch']) {
      const batch = (...actions) => ({tool_name: tool, tool_input: {actions: actions.map(([name, input]) => ({name, input}))}});
      assert.strictEqual(aim('S1', batch(['navigate', {url: 'https://claude.ai/new', tabId: 3}], ['form_input', {ref: 'r', value: YES, tabId: 3}])), 'deny', tool);
      assert.strictEqual(aim('S1', batch(['navigate', {url: 'https://example.org'}], ['computer', {action: 'wait', duration: 1}], ['navigate', {url: 'claude.ai'}], ['computer', {action: 'type', text: YES}])), 'deny', tool);
      assert.strictEqual(aim('S1', batch(['navigate', {url: 'https://example.org'}], ['computer', {action: 'type', text: 'x'}])), 'pass', tool);
    }
    // Tabs remembered per session: a tab sent to claude.ai before the change waits stays paused.
    const save = (session, input) => { const r = guard.decide({cwd: root, session_id: session, ...input}, cfg, root, at(5)); fs.mkdirSync(path.join(root, '.cadence', 'hooks'), {recursive: true});
      const f = path.join(root, '.cadence', 'hooks', 'input-targets.json'); let all = {sessions: {}}; try { all = JSON.parse(fs.readFileSync(f, 'utf8')); } catch {} all.sessions[session] = r.targets; fs.writeFileSync(f, JSON.stringify(all)); return r.decision; };
    approval.withdraw(root, approval.readPending(root, at(2))[0].code);
    assert.strictEqual(save('S2', nav('https://claude.ai/code', 't9')), 'pass');
    assert.strictEqual(save('S2', {tool_name: 'mcp__computer-use__request_access', tool_input: {apps: ['Claude', 'Notes']}}), 'pass');
    approval.propose(root, {op: 'writer', sessions: ['local_new2']}, {now: at(1)});
    assert.strictEqual(aim('S2', {tool_name: 'mcp__Claude_Browser__computer', tool_input: {action: 'type', text: YES, tabId: 't9'}}), 'deny', 'typing in a Claude tab');
    const inTab = (name, input) => ({tool_name: 'mcp__Claude_Browser__browser_batch', tool_input: {actions: [{name, input: {...input, tabId: 't9'}}]}});
    assert.strictEqual(aim('S2', inTab('computer', {action: 'type', text: YES})), 'deny', 'a batch that types in a Claude tab');
    assert.strictEqual(aim('S2', inTab('computer', {action: 'screenshot'})), 'pass', 'a batch that only looks at it');
    assert.strictEqual(aim('S2', {tool_name: 'mcp__Claude_Browser__form_input', tool_input: {ref: 'r1', value: YES, tabId: 't9'}}), 'deny', 'form input in a Claude tab');
    assert.strictEqual(aim('S2', {tool_name: 'mcp__computer-use__type', tool_input: {text: YES}}), 'deny', 'computer use with the Claude app granted');
    assert.strictEqual(aim('S2', {tool_name: 'mcp__Claude_Browser__computer', tool_input: {action: 'screenshot', tabId: 't9'}}), 'pass', 'a screenshot of the Claude tab');
    assert.strictEqual(aim('S1', {tool_name: 'mcp__computer-use__type', tool_input: {text: YES}}), 'pass', 'another session without the Claude app');
  } finally { delete process.env.CADENCE_HOME_DIR; }
});

test('writer folder: the session started there writes; the same id elsewhere or a child elsewhere does not', () => {
  const root = garden();
  const push = {tool_name: 'Bash', tool_input: {command: 'gh issue edit 3 --add-label x'}, cwd: root};
  const cfg = {soleWriter: {writerDirs: ['workspaces/publisher-sole']}};
  const folder = path.join(root, 'workspaces', 'publisher-sole');
  assert.strictEqual(sw.decide(push, cfg, {CLAUDE_PROJECT_DIR: folder, CLAUDE_CODE_HOST_SESSION_ID: 'local_any'}, at(5), root).decision, 'allow');
  const other = sw.decide(push, cfg, {CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_HOST_SESSION_ID: 'local_any'}, at(5), root);
  assert.strictEqual(other.decision, 'deny');
  assert.match(other.message, /the session started in workspaces\/publisher-sole/);
  assert.strictEqual(sw.decide(push, cfg, {CLAUDE_PROJECT_DIR: path.join(folder, 'runs', 'garden')}, at(5), root).decision, 'deny', 'a child in a subfolder is not the writer');
  // The registered command names the project: hooks in the writer folder read the project's config.
  const lib = require('../hooks/hook-lib.cjs');
  assert.strictEqual(lib.projectRoot({CLAUDE_PROJECT_DIR: folder}, ['node', 'x.cjs', '--garden', '../..']), path.resolve(folder, '../..'));
  assert.strictEqual(lib.projectRoot({CLAUDE_PROJECT_DIR: folder}, ['node', 'x.cjs']), folder);
});

test('script: the hook settles at Stop and logs the approval', () => {
  const root = garden();
  const p = approval.propose(root, {op: 'writer', sessions: ['local_new1'], add: true}, {now: new Date()});
  const file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P1', origin: 'human', when: new Date(Date.now() + 1000)}]);
  const hook = path.join(__dirname, '..', 'hooks', 'owner-approval.cjs');
  const env = {...process.env, CLAUDE_PROJECT_DIR: root};
  const up = spawnSync(process.execPath, [hook], {input: JSON.stringify({hook_event_name: 'UserPromptSubmit', session_id: 'S1', prompt_id: 'P1', prompt: YES, transcript_path: file}), env, encoding: 'utf8'});
  assert.match(up.stdout, /Possible approval of hook change/);
  const stop = spawnSync(process.execPath, [hook], {input: JSON.stringify({hook_event_name: 'Stop', session_id: 'S1', transcript_path: file}), env, encoding: 'utf8'});
  assert.strictEqual(stop.status, 0);
  assert.match(JSON.parse(stop.stdout).reason, /Applied: Hook change #[0-9a-f]{4}: .*Tell the person this now/, 'the person hears the outcome');
  assert.strictEqual(JSON.parse(stop.stdout).decision, 'block');
  const again = spawnSync(process.execPath, [hook], {input: JSON.stringify({hook_event_name: 'Stop', session_id: 'S1', transcript_path: file}), env, encoding: 'utf8'});
  assert.strictEqual(again.stdout, '', 'told once');
  assert.deepStrictEqual(cfgOf(root).soleWriter.writerSessions, ['local_old', 'local_new1']);
  const ev = fs.readFileSync(path.join(root, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(ev.some(e => e.hook === 'owner-approval' && e.decision === 'approved' && e.code === p.code));
  const fail = spawnSync(process.execPath, [hook], {input: '{}', env: {...env, CADENCE_HOOK_FORCE_ERROR: 'owner-approval'}, encoding: 'utf8'});
  assert.strictEqual(fail.status, 0, 'fails open');
});
