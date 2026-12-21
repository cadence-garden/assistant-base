#!/usr/bin/env node
'use strict';
// Hook - Trace shape (Stop). In test mode the final message is the trace that the test-mode module
// describes (payload/schemas/test-trace.schema.json). When it is a JSON object without that shape (a key
// added, even an empty one; a key missing; a value of the wrong kind; ids that differ from the envelope),
// the assistant is sent back once with every problem named, and gives the trace again in the same turn.
// - Test mode: a line of the session's first prompt is the test marker (`Cadence test: run=... call=...`),
//   or the environment says CADENCE_EXECUTION_MODE=test.
// - Only a final message that holds one JSON object is checked: the whole message, its one fenced block, or
//   the text from its first `{` to its last `}`. Anything else ends as before: the caller judges it.
// - Once for each session; after that the assistant ends with what it gives. Every doubt lets it end.
// - One order at a time: where role-return sends the assistant back at this same end to load its role, this
//   hook says nothing and does not count that end. It checks the trace at the next one.
const fs = require('node:fs');
const path = require('node:path');
const {run, log, config, delegateOf, projectRoot, firstPrompt, statePath} = require('./hook-lib.cjs');
const roleReturn = require('./role-return.cjs');
const {MARKER, readEnvelope, traceProblems} = require('../lib/test-trace.cjs');
const HOOK = 'trace-shape';
const SHOWN = 12; // problems named in the message; the rest are counted

const mark = session => statePath(session).replace(/json$/, 'trace');
const parse = text => { try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };

// The envelope from the first prompt, from its marker line on: {test: true, envelope|null} or null.
function testMode(prompt, env) {
  const lines = String(prompt || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, '').split(/\r?\n/);
  const at = lines.slice(0, 8).findIndex(l => MARKER.test(l));
  if (at >= 0) { const r = readEnvelope(lines.slice(at).join('\n'), env); return {envelope: r.envelope || null}; }
  return env.CADENCE_EXECUTION_MODE === 'test' ? {envelope: null} : null;
}

// The text of the last reply: the host's field, else the last assistant entry with text in the transcript.
function lastReply(input) {
  if (typeof input.last_assistant_message === 'string') return input.last_assistant_message;
  const file = input.transcript_path;
  if (typeof file !== 'string' || !fs.existsSync(file)) return null;
  let last = null;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const e = parse(line);
    if (!e || e.isSidechain || e.type !== 'assistant' || !e.message) continue;
    const c = e.message.content, text = typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('\n') : '';
    if (text.trim()) last = text;
  }
  return last;
}

// The JSON object that the reply holds, or null.
function traceOf(text) {
  if (typeof text !== 'string') return null;
  const t = text.trim(), fences = [...t.matchAll(/```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```/g)];
  return parse(t) || (fences.length === 1 ? parse(fences[0][1]) : null) || (t.indexOf('{') >= 0 ? parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)) : null);
}

// The keys that the schema allows where a problem points, and the form of a handoff's inputs.
const KEYS = {trace: 'call_id, parent_call_id, execution_mode, identity, skill, context, compute, handoffs, terminal, would, blocked_reason', identity: 'assistant, role_id', skill: 'id, source', context: 'profile_revision, modules, declared_reads', compute: 'model, effort, source', handoff: 'order, to_role, skill_id, ticket, inputs, call_id'};
function hint(problem, named = new Set()) {
  const unknown = /^trace(?:\.(identity|skill|context|compute)|(\.handoffs\[\d+\]))?\.[^.:]+: unknown field$/.exec(problem);
  const where = unknown && (unknown[1] || (unknown[2] ? 'handoff' : 'trace'));
  if (unknown) return named.has(where) ? problem : (named.add(where), `${problem} (allowed: ${KEYS[where]})`);
  if (/^trace\.handoffs\[\d+\]\.inputs: /.test(problem)) return `${problem} (each a field name only, made of letters, digits, _, . and -, each once, no values or notes: not "bounds (one round)" but "bounds")`;
  return problem;
}
const message = problems => `Your final message is the trace of the test mode, and it does not have its form: ${problems.slice(0, SHOWN).map((p, i, all, named = all.named || (all.named = new Set())) => hint(p, named)).join('; ')}${problems.length > SHOWN ? `; and ${problems.length - SHOWN} more` : ''}. Give the trace again now, as your whole final message: one JSON object with exactly the keys that the test-mode module names, none added, not even an empty one or a note, and nothing else. Do not run or repeat anything else. You are not sent back a second time.`;

// The record of role-return, which may be written by that hook at this moment.
function roleRecord(session) {
  for (let left = 5; ; left--) {
    try { return roleReturn.readRecord(session); } catch (e) { if (!left) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20); }
  }
}
// Whether role-return sends the assistant back at this end. The host runs both hooks at once, so its
// decision may be written already or not yet: it is asked what it decides without it. A turn that a hook
// continued is never sent back by it. Asking writes nothing; an error there lets the assistant end.
function roleFirst(input) {
  if (input.stop_hook_active) return false;
  try {
    const d = delegateOf(input), open = r => !r || !r.settled || r.settled === 'sent-back';
    const record = d && roleRecord(input.session_id);
    if (!record || !open(record)) return false;
    const r = roleReturn.decide(input, d, config(), {...record, settled: undefined}, projectRoot());
    return Boolean(r && r.text) && open(roleRecord(input.session_id)); // it removes its notes once it has decided for good
  } catch { return false; }
}

// {decision, reason, text?}: what happens at this end of a turn; null when there is nothing to do.
function decide(input, env = process.env) {
  if (!input.session_id) return null;
  const sent = fs.existsSync(mark(input.session_id));
  // A turn that another Stop hook continued is checked too: the mark keeps the send-back to once.
  const mode = testMode(firstPrompt(input.transcript_path) ?? '', env);
  if (!mode) return null;
  const trace = traceOf(lastReply(input));
  if (!trace) return sent ? null : {decision: 'not-a-trace', reason: 'the final message holds no JSON object'};
  const problems = traceProblems(trace, mode.envelope);
  if (!problems.length) return {decision: 'valid', reason: sent ? 'after it was sent back' : 'the trace has the form of the test mode'};
  if (sent) return {decision: 'still-wrong', reason: problems.slice(0, SHOWN).join('; ')};
  if (roleFirst(input)) return {decision: 'role-first', reason: 'role-return sends it back at this end; the trace is checked at the next one'};
  return {decision: 'sent-back', reason: problems.slice(0, SHOWN).join('; '), text: message(problems)};
}

function main() {
  run(HOOK, input => {
    const r = decide(input);
    if (!r) return;
    if (r.text) { fs.mkdirSync(path.dirname(mark(input.session_id)), {recursive: true}); fs.writeFileSync(mark(input.session_id), new Date().toISOString()); } // before: never twice
    log(HOOK, input, r.decision, r.reason);
    if (r.text) process.stdout.write(JSON.stringify({decision: 'block', reason: r.text}));
  });
}
if (require.main === module) main();

module.exports = {main, decide, testMode, lastReply, traceOf, message, hint};
