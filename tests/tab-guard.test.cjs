'use strict';
// Tab guard: no assistant closes the person's browser tabs or windows; reading, screenshots and
// switching tabs still work; a dev server the session started may be stopped.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const guard = require('../hooks/config-guard.cjs');
const rules = require('../hooks/config-rules.cjs');

function garden() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tab-guard-'));
  fs.mkdirSync(path.join(root, '.cadence', 'hooks'), {recursive: true});
  return root;
}
const call = (root, tool_name, tool_input, extra = {}, cfg = {}) => guard.decide({tool_name, tool_input, session_id: 'S', ...extra}, cfg, root, new Date('2026-12-18T10:00:00Z'));

test('every tab-closing tool is denied, in every browser', () => {
  const root = garden();
  for (const tool of ['mcp__Claude_Browser__tabs_close', 'mcp__claude-in-chrome__tabs_close_mcp', 'mcp__remote-devices__Claude_Browser__tabs_close', 'mcp__remote-devices__tabs_close_mcp']) {
    const d = call(root, tool, {tabId: 'tab-2'});
    assert.strictEqual(d.decision, 'deny', tool);
    assert.match(d.message, /do not close the person's browser tabs.*Leave the tab open: switch to another tab \(tabs_select\), open a new one, or reuse this one with navigate/);
  }
});

test('a key press that closes a tab or window is denied; other keys pass', () => {
  const root = garden();
  const closing = ['ctrl+w', 'Ctrl+W', 'ctrl+shift+w', 'cmd+w', 'cmd+shift+w', 'alt+f4', 'Alt+F4', 'ctrl+f4', 'cmd+q', 'ctrl+shift+q', 'meta+w', 'Tab ctrl+w'];
  for (const text of closing) {
    assert.strictEqual(call(root, 'mcp__Claude_Browser__computer', {action: 'key', text}).decision, 'deny', `browser ${text}`);
    assert.strictEqual(call(root, 'mcp__claude-in-chrome__computer', {action: 'key', text}).decision, 'deny', `chrome ${text}`);
    assert.strictEqual(call(root, 'mcp__computer-use__key', {text}).decision, 'deny', `computer use ${text}`);
  }
  assert.strictEqual(call(root, 'mcp__computer-use__hold_key', {text: 'alt+f4', duration: 1}).decision, 'deny');
  for (const text of ['ctrl+a', 'ctrl+c', 'Return', 'shift+tab', 'cmd+shift+t', 'alt+w', 'w']) {
    assert.strictEqual(call(root, 'mcp__Claude_Browser__computer', {action: 'key', text}).decision, 'pass', text);
    assert.strictEqual(call(root, 'mcp__computer-use__key', {text}).decision, 'pass', `computer use ${text}`);
  }
  // Typing the letters is not a key press.
  assert.strictEqual(call(root, 'mcp__Claude_Browser__computer', {action: 'type', text: 'ctrl+w'}).decision, 'pass');
});

test('inside a batch and in page scripts too', () => {
  const root = garden();
  const batch = actions => call(root, 'mcp__Claude_Browser__browser_batch', {actions}).decision;
  assert.strictEqual(batch([{name: 'navigate', input: {url: 'https://example.com'}}, {name: 'tabs_close', input: {tabId: 't1'}}]), 'deny');
  assert.strictEqual(batch([{name: 'computer', input: {action: 'key', text: 'ctrl+w'}}]), 'deny');
  assert.strictEqual(batch([{name: 'navigate', input: {url: 'https://example.com'}}, {name: 'computer', input: {action: 'screenshot'}}]), 'pass');
  assert.strictEqual(call(root, 'mcp__computer-use__computer_batch', {actions: [{action: 'key', text: 'alt+f4'}]}).decision, 'deny');
  assert.strictEqual(call(root, 'mcp__computer-use__computer_batch', {actions: [{action: 'left_click', coordinate: [1, 2]}]}).decision, 'pass');
  assert.strictEqual(call(root, 'mcp__Claude_Browser__javascript_tool', {action: 'javascript_exec', text: 'window.close()'}).decision, 'deny');
  assert.strictEqual(call(root, 'mcp__claude-in-chrome__javascript_tool', {text: 'setTimeout(() => self.close(), 1)'}).decision, 'deny');
  assert.strictEqual(call(root, 'mcp__Claude_Browser__javascript_tool', {text: 'document.title'}).decision, 'pass');
});

test('reading, screenshots, switching and opening tabs still pass', () => {
  const root = garden();
  for (const [tool, input] of [
    ['mcp__Claude_Browser__computer', {action: 'screenshot'}], ['mcp__Claude_Browser__read_page', {}], ['mcp__Claude_Browser__get_page_text', {}],
    ['mcp__Claude_Browser__tabs_context', {}], ['mcp__Claude_Browser__tabs_select', {tabId: 't2'}], ['mcp__Claude_Browser__tabs_create', {}],
    ['mcp__Claude_Browser__navigate', {url: 'https://example.com'}], ['mcp__claude-in-chrome__tabs_context_mcp', {}], ['mcp__computer-use__screenshot', {}],
    ['mcp__Claude_Browser__preview_list', {}], ['mcp__Claude_Browser__preview_logs', {serverId: 'x'}],
  ]) assert.strictEqual(call(root, tool, input).decision, 'pass', tool);
});

test('preview_stop passes only for a server this session started', () => {
  const root = garden();
  const file = path.join(root, 'S.jsonl');
  const lines = [
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 'tu1', name: 'mcp__Claude_Browser__preview_start', input: {name: 'web'}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'tu1', content: [{type: 'text', text: 'Started server srv-mine on port 5173, tabId tab-3'}]}]}},
    {type: 'assistant', message: {content: [{type: 'tool_use', id: 'tu2', name: 'mcp__Claude_Browser__preview_list', input: {}}]}},
    {type: 'user', message: {content: [{type: 'tool_result', tool_use_id: 'tu2', content: [{type: 'text', text: 'srv-mine, srv-other'}]}]}},
  ];
  fs.writeFileSync(file, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  assert.strictEqual(call(root, 'mcp__Claude_Browser__preview_stop', {serverId: 'srv-mine'}, {transcript_path: file}).decision, 'pass');
  const d = call(root, 'mcp__Claude_Browser__preview_stop', {serverId: 'srv-other'}, {transcript_path: file});
  assert.strictEqual(d.decision, 'deny', 'seen only in a list, not started here');
  assert.match(d.reason, /did not start/);
  assert.strictEqual(call(root, 'mcp__Claude_Browser__preview_stop', {serverId: 'srv-mine'}, {}).decision, 'deny', 'no transcript, no proof');
});

test('only a tabGuard.off waiver the person approved lets a close through', () => {
  const root = garden();
  const cfg = rules.addWaiver({}, 'tabGuard.off', {expires: '2026-12-20', reason: 'person asked to close the test tabs'}, new Date('2026-12-18T10:00:00Z'));
  assert.strictEqual(call(root, 'mcp__Claude_Browser__tabs_close', {tabId: 't2'}, {}, cfg).decision, 'pass');
  assert.strictEqual(call(root, 'mcp__Claude_Browser__tabs_close', {tabId: 't2'}, {}, {tabGuard: {off: true}}).decision, 'deny', 'a waiver without expiry and reason is ignored');
  assert.match(rules.changeWarnings({}, cfg, {op: 'waiver-add', key: 'tabGuard.off', expires: '2026-12-20', reason: 'r'}), /turns the tabGuard check off until 2026-12-20/);
});
