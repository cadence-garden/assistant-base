'use strict';
// Hooks on a loaded computer: the limit, and a record of every run the host cancelled at it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

test('every hook has 30 seconds', () => {
  for (const h of require('../hooks/hooks.json').hooks) assert.strictEqual(h.timeout, 30, h.id);
});

test('a hook run the host cancelled at its limit is logged once, and nothing is blocked', () => {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), 'limit-')), transcript = path.join(p, 't.jsonl');
  const cancelled = (over = {}) => JSON.stringify({type: 'attachment', timestamp: '2026-01-01T00:00:00.000Z', attachment: {type: 'hook_cancelled', hookName: 'PreToolUse:Bash', command: 'hook', durationMs: 30010, timedOut: true, ...over}}) + '\n';
  fs.writeFileSync(transcript, cancelled() + cancelled({timedOut: false}) + JSON.stringify({type: 'user', message: {content: 'the word "hook_cancelled" in a text'}}) + '\n');
  const start = (event, over = {}) => spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'owner-approval.cjs')], {input: JSON.stringify({session_id: 'S', hook_event_name: event, prompt: 'Go on.', transcript_path: transcript, ...over}), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: p, CADENCE_DELEGATE: ''}});
  const logged = () => fs.readFileSync(path.join(p, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.decision === 'timed-out');
  const r = start('Stop');
  assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
  start('UserPromptSubmit');
  assert.strictEqual(logged().length, 1);
  assert.match(logged()[0].reason, /^PreToolUse:Bash: 30010 ms, the check did not run$/);
  const line = cancelled();
  fs.appendFileSync(transcript, line.slice(0, 40)); start('Stop');
  assert.strictEqual(logged().length, 1, 'an unfinished line waits');
  fs.appendFileSync(transcript, line.slice(40)); start('Stop');
  assert.strictEqual(logged().length, 2, 'a later one');
  assert.strictEqual(start('Stop', {transcript_path: path.join(p, 'none.jsonl')}).status, 0);
});
