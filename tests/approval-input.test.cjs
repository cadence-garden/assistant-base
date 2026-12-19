'use strict';
// The approval of a hook change comes only from the person: a word that arrives together with an
// assistant's browser or desktop input does not count. Recorded events and decisions only.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const approval = require('../hooks/owner-approval.cjs');
const guard = require('../hooks/config-guard.cjs');

const T0 = new Date('2026-12-18T10:00:00Z');
const at = min => new Date(T0.getTime() + min * 60000);
const B = 'mcp__Claude_Browser__', C = 'mcp__computer-use__';
function garden() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'approval-input-'));
  return {root, p: approval.propose(root, {op: 'set', key: 'ownerApproval.windowHours', value: 48}, {now: T0})};
}
// The person's word as the host records it, through the prompt hook and the Stop hook.
function word({root, p}, min, id) {
  const file = path.join(root, 'S1.jsonl');
  fs.appendFileSync(file, JSON.stringify({type: 'user', promptId: id, timestamp: at(min).toISOString(), origin: {kind: 'human'}, turnOrigin: 'human', message: {content: p.reply}}) + '\n');
  const base = {session_id: 'S1', transcript_path: file};
  approval.onPrompt({...base, prompt_id: id, prompt: p.reply, hook_event_name: 'UserPromptSubmit'}, root, at(min));
  return approval.onStop({...base, hook_event_name: 'Stop'}, root, at(min)).tell;
}
const decide = (root, tool, ti, min, session = 'S2') => guard.decide({cwd: root, session_id: session, tool_name: tool, tool_input: ti}, {}, root, at(min));

test('an approval that comes together with an assistant\'s input is not taken; sent again later, it is', () => {
  const g = garden();
  const d = decide(g.root, B + 'computer', {action: 'left_click', coordinate: [1, 1], tabId: '7'}, 5);
  assert.strictEqual(d.decision, 'pass', 'ordinary browsing goes on while a change waits');
  approval.recordInput(g.root, {session: 'S2', tool: B + 'computer', ms: d.span}, at(5));
  const told = word(g, 6, 'P1');
  assert.match(told, /Not applied: an assistant used a browser or desktop input tool around this approval/);
  assert.ok(told.includes(`"${g.p.reply}" once more after ${at(7).toISOString()}`));
  assert.strictEqual(approval.readPending(g.root, at(6)).length, 1, 'the change still waits');
  // Input pauses in every session, so that the second word can count; reading does not.
  const paused = decide(g.root, B + 'computer', {action: 'left_click', coordinate: [1, 1]}, 7, 'S3');
  assert.strictEqual(paused.decision, 'deny');
  assert.match(paused.message, /Go on with work that needs no input tool/);
  assert.strictEqual(decide(g.root, B + 'computer', {action: 'screenshot'}, 7).decision, 'pass');
  assert.strictEqual(decide(g.root, B + 'computer', {action: 'left_click', coordinate: [1, 1]}, 37).decision, 'pass', 'at most half an hour');
  assert.match(word(g, 8, 'P2'), /Applied/);
  assert.strictEqual(decide(g.root, B + 'computer', {action: 'left_click', coordinate: [1, 1]}, 9).decision, 'pass', 'settled');
});

test('without input around it, the first word counts; input after it changes nothing', () => {
  const g = garden();
  approval.recordInput(g.root, {tool: B + 'computer', ms: 120000}, at(1));
  approval.recordInput(g.root, {tool: B + 'computer', ms: 120000}, at(6));
  assert.match(word(g, 5, 'P1'), /Applied/);
});

test('which input counts, and for how long', () => {
  const none = {tabs: {}, apps: []}, span = (tool, ti, t = none) => guard.inputSpan(tool, ti, t);
  for (const [tool, ti] of [[B + 'computer', {action: 'screenshot'}], [B + 'navigate', {url: 'https://example.org'}], [B + 'read_page', {}], [C + 'request_access', {apps: ['Notes']}], [C + 'app_type', {app: 'C:\\apps\\notepad.exe', text: 'x'}],
    [B + 'browser_batch', {actions: [{name: 'navigate', input: {url: 'https://example.org'}}, {name: 'computer', input: {action: 'screenshot'}}]}]]) assert.strictEqual(span(tool, ti), 0, tool + JSON.stringify(ti));
  assert.strictEqual(span(C + 'type', {text: 'x'}, {tabs: {}, apps: ['Notes']}), 0, 'another app');
  for (const [tool, ti] of [[B + 'computer', {action: 'type', text: 'x'}], [B + 'form_input', {ref: 'r', value: 'x'}], ['mcp__claude-in-chrome__computer', {action: 'key', text: 'Return'}], [C + 'type', {text: 'x'}], ['mcp__remote-devices__computer_type', {text: 'x'}]]) assert.strictEqual(span(tool, ti), 120000, tool);
  assert.strictEqual(span(B + 'javascript_tool', {text: '1'}), 600000, 'a page script may act later');
  assert.strictEqual(span(B + 'browser_batch', {actions: [{name: 'computer', input: {action: 'wait', duration: 30}}, {name: 'computer', input: {action: 'type', text: 'x'}}]}), 150000, 'the waits of a batch');
  assert.strictEqual(span(C + 'computer_batch', {actions: [{action: 'wait', duration: 100}, {action: 'type', text: 'x'}]}), 220000);
});

test('the Claude app by its path or store id is the Claude app', () => {
  const {root} = garden();
  for (const app of ['Claude', 'C:\\Users\\x\\AppData\\Local\\AnthropicClaude\\claude.exe', '/Applications/Claude.app', 'Claude_abc123!Claude']) assert.strictEqual(decide(root, C + 'app_type', {app, text: 'x'}, 5).decision, 'deny', app);
  assert.strictEqual(decide(root, C + 'app_type', {app: 'C:\\Users\\claudette\\notes.exe', text: 'x'}, 5).decision, 'pass');
});

test('key presses from a command or its script wait while a change waits', () => {
  const g = garden(), sh = (command, tool = 'Bash') => decide(g.root, tool, {command}, 5);
  fs.writeFileSync(path.join(g.root, 'keys.py'), 'import pyautogui\npyautogui.write("x")\n');
  for (const [c, tool] of [["(New-Object -ComObject WScript.Shell).SendKeys('x')", 'PowerShell'], ["[System.Windows.Forms.SendKeys]::SendWait('x')", 'PowerShell'], ['python keys.py'], ['xdotool type x'], ['osascript -e \'tell application "System Events" to keystroke "x"\'']]) {
    const d = sh(c, tool); assert.strictEqual(d.decision, 'deny', c); assert.match(d.message, /Leave this step out, go on with the rest/);
  }
  for (const c of ['grep -rn SendKeys docs', 'git log --grep keystroke', 'echo "xdotool is not installed"']) assert.strictEqual(sh(c).decision, 'pass', c);
  approval.withdraw(g.root, g.p.code);
  assert.strictEqual(sh('python keys.py').decision, 'pass', 'nothing waits');
});

test('script: the guard records the input it lets through', () => {
  const {root} = garden();
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'config-guard.cjs')], {input: JSON.stringify({session_id: 'S2', hook_event_name: 'PreToolUse', tool_name: B + 'computer', tool_input: {action: 'type', text: 'x', tabId: '7'}}), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: root, CADENCE_DELEGATE: ''}});
  assert.strictEqual(r.stdout, '');
  assert.ok(approval.inputAround(root, Date.now() + 1000));
  assert.ok(!fs.readFileSync(path.join(root, '.cadence', 'hooks', 'inputs.jsonl'), 'utf8').includes('"x"'), 'the typed text is not kept');
});
