#!/usr/bin/env node
'use strict';
// Recorder for the hook "Role return" (PreToolUse, PostToolUse, PostToolUseFailure; the host calls it only
// for commands that fit the `if` of its entries). It notes what a command that really ran showed about the
// delegate's own role, so the end of the session can be judged where the host stores no transcript.
// - Before a command that asks for the role and stands alone, it leaves a mark; the result removes it. What
//   stays was declined or interrupted, and the delegate is not told to run it again. A later call that ran
//   removes the older mark too.
// - A command that failed has a result: it may be joined with others, or say that this version does not
//   know the role.
// - While it reads a result its mark says so. A run that failed or that the host cancelled leaves that
//   mark, and then nobody is told that the command did not run.
// It never decides about a command and says nothing to the assistant.
const fs = require('node:fs');
const {run, log} = require('./hook-lib.cjs');
const {file, read, readRecord, marks, wants, alone, judge} = require('./role-return.cjs');
const HOOK = 'role-record';

// What the delegate saw: the host shows only the beginning of a very long output.
function seen(input) {
  const r = input.tool_response;
  if (typeof input.error === 'string') return input.error;
  if (typeof r === 'string') return r;
  return r && typeof r.stdout === 'string' && !r.persistedOutputPath ? r.stdout : '';
}

const commandOf = input => String((input.tool_input && input.tool_input.command) || '');
const markOf = input => file(input.session_id, 'role-run-' + String(input.tool_use_id || 'unnamed').replace(/[^\w-]/g, '_'));
// The command as in the entries' `if`, which an older installer leaves out; a session in which the card
// named a command; not a subagent's call.
const watched = input => / role /.test(commandOf(input)) && input.session_id && !input.agent_id && fs.existsSync(file(input.session_id, 'role'));

function main() {
  run(HOOK, input => {
    if (!watched(input)) return;
    const mark = markOf(input), command = commandOf(input), open = r => r.command && (!r.settled || r.settled === 'sent-back');
    if (input.hook_event_name === 'PreToolUse') {
      const record = readRecord(input.session_id), one = open(record) && alone(command, record.role);
      if (one) fs.writeFileSync(mark, JSON.stringify({alone: one}));
      return;
    }
    fs.writeFileSync(mark, '{}');
    const record = readRecord(input.session_id);
    if (open(record)) {
      const notes = judge(seen(input), command, record.role, record.command), time = new Date().toISOString();
      const ran = wants(command, record.role);
      for (const f of marks(input.session_id)) if (ran.includes(JSON.parse(read(f) || '{}').alone)) fs.rmSync(f, {force: true});
      if (notes.length) {
        fs.appendFileSync(file(input.session_id, 'role-notes'), notes.map(n => JSON.stringify({role: record.role, time, ...n}) + '\n').join(''));
        log(HOOK, input, 'noted', notes.map(n => Object.keys(n)[0]).join(', '), {role: record.role});
      }
    }
    fs.rmSync(mark, {force: true});
  }, input => { if (watched(input)) fs.writeFileSync(markOf(input), '{}'); });
}
if (require.main === module) main();

module.exports = {main, seen};
