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
      const e = {type: 'user', promptId: t.id, timestamp: (t.when || at(5)).toISOString(), message: {role: 'user', content: t.prompt}};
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
  return {candidate: r.candidate, settled: s};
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
  const one = (turn, id) => say(root, {id, prompt: YES, file: transcript(root, 'S' + id, [{...turn, prompt: YES, id, origin: 'human'}]), session: 'S' + id}).settled[0];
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
  const r = approval.propose(root, {op: 'unset', key: 'rulesCard'}, {now: T0});
  assert.strictEqual(one({say: 'One change waits.', askq: r.question}, 'A3').kind, 'approved');
});

test('only the person counts: peer, send_message, task, compaction and claude -p prompts are rejected', () => {
  for (const origin of ['peer', 'task', 'compaction', 'sdk']) {
    const root = garden();
    const p = approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: T0});
    const file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P1', origin}]);
    const r = say(root, {id: 'P1', prompt: YES, file});
    assert.deepStrictEqual(r.settled.map(x => x.kind), ['rejected'], origin);
    assert.match(r.settled[0].reason, /not typed by the person/, origin);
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
  assert.match(say(root, {id: 'P1', prompt: YES, file}).settled[0].reason, /several changes shown/);
  file = transcript(root, 'S1', [{say: `${a.question}\n${b.question}`, prompt: `${YES} ffff`, id: 'P2', origin: 'human'}]);
  assert.match(say(root, {id: 'P2', prompt: `${YES} ffff`, file}).settled[0].reason, /no pending change #ffff/);
  file = transcript(root, 'S1', [{say: 'Anything else?', prompt: YES, id: 'P3', origin: 'human'}]);
  assert.match(say(root, {id: 'P3', prompt: YES, file}).settled[0].reason, /no pending change was shown/);
  // The code without its summary: rejected (the agent cannot paraphrase the change).
  file = transcript(root, 'S1', [{say: `Approve #${a.code}, a small tweak?`, prompt: YES, id: 'P4', origin: 'human'}]);
  assert.match(say(root, {id: 'P4', prompt: YES, file}).settled[0].reason, /summary of #[0-9a-f]{4} was not shown/);
  // An answer to an older turn: the shown text is only the turn right before the prompt.
  file = transcript(root, 'S1', [{say: a.question, prompt: 'later', id: 'P5', origin: 'human'}, {say: 'Ok.', tool: true, prompt: YES, id: 'P6', origin: 'human'}]);
  assert.match(say(root, {id: 'P6', prompt: YES, file}).settled[0].reason, /no pending change was shown/);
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
  assert.match(say(root, {id: 'P1', prompt: YES, file}).settled[0].reason, /outside the change's window/);
  // Candidate recorded for another transcript than the one the host names now.
  approval.onPrompt({session_id: 'S1', prompt_id: 'P2', prompt: YES, transcript_path: path.join(root, 'forged.jsonl')}, root, at(5));
  assert.match(approval.settle({session_id: 'S1', transcript_path: file}, root, {now: at(5), env: {}})[0].reason, /another transcript/);
  // Not in the transcript yet: stays open, then settles once the host has written it.
  file = transcript(root, 'S1', [{say: p.question}]);
  assert.strictEqual(say(root, {id: 'P3', prompt: YES, file}).settled.length, 0);
  file = transcript(root, 'S1', [{say: p.question, prompt: YES, id: 'P3', origin: 'human'}]);
  assert.deepStrictEqual(approval.settle({session_id: 'S1', transcript_path: file}, root, {now: at(6), env: {}}).map(x => x.kind), ['approved']);
  // Expired: gone after PENDING_MINUTES.
  const q = approval.propose(root, {op: 'unset', key: 'rulesCard'}, {now: T0});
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
    // Input tools: free while nothing waits; paused while a change waits, except reads.
    const click = {tool_name: 'mcp__computer-use__type', tool_input: {text: YES}};
    const chrome = {tool_name: 'mcp__claude-in-chrome__computer', tool_input: {action: 'type', text: YES}};
    const shot = {tool_name: 'mcp__claude-in-chrome__computer', tool_input: {action: 'screenshot'}};
    assert.strictEqual(d(click), 'pass');
    approval.propose(root, {op: 'writer', sessions: ['local_new1']}, {now: at(1)});
    for (const t of [click, chrome, {tool_name: 'mcp__Claude_Browser__form_input', tool_input: {}}, {tool_name: 'mcp__claude-in-chrome__navigate', tool_input: {url: 'https://claude.ai'}}]) assert.strictEqual(d(t), 'deny', t.tool_name);
    for (const t of [shot, {tool_name: 'mcp__Claude_Browser__get_page_text', tool_input: {}}, {tool_name: 'mcp__computer-use__screenshot', tool_input: {}}]) assert.strictEqual(d(t), 'pass', t.tool_name);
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
  assert.match(up.stdout, /Possible approval of a pending hook config change/);
  const stop = spawnSync(process.execPath, [hook], {input: JSON.stringify({hook_event_name: 'Stop', session_id: 'S1', transcript_path: file}), env, encoding: 'utf8'});
  assert.strictEqual(stop.status, 0);
  assert.deepStrictEqual(cfgOf(root).soleWriter.writerSessions, ['local_old', 'local_new1']);
  const ev = fs.readFileSync(path.join(root, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.ok(ev.some(e => e.hook === 'owner-approval' && e.decision === 'approved' && e.code === p.code));
  const fail = spawnSync(process.execPath, [hook], {input: '{}', env: {...env, CADENCE_HOOK_FORCE_ERROR: 'owner-approval'}, encoding: 'utf8'});
  assert.strictEqual(fail.status, 0, 'fails open');
});
