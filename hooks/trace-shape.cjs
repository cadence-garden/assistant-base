#!/usr/bin/env node
'use strict';
// Hook - Trace shape (Stop). In test mode the final message is the trace that the test-mode module
// describes (payload/schemas/test-trace.schema.json). When it is a JSON object without that shape (a key
// added, even an empty one; a key missing; a value of the wrong kind; ids that differ from the envelope),
// the assistant is sent back once with every problem named, and gives the trace again in the same turn.
// - Test mode: a line of the session's first prompt is the test marker (`Cadence test: run=... call=...`),
//   or the environment says CADENCE_EXECUTION_MODE=test.
// - Only a final message that holds one JSON object is checked: the whole message, its one fenced block, or
//   the text from its first `{` to its last `}`.
// - A final message without any object, so without a single `{`, is sent back too: a run without a result may
//   not pass for one with a result. Any other text with a `{` that holds no trace ends: the caller judges it.
// - A trace that cannot be read as JSON (a brace missing, the message cut off) is sent back in the same way,
//   with the place where reading stopped; only when exactly one block is certainly meant as a trace.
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

// Where reading a JSON object that starts at `from` stops, and why: {at, why, open, key, misplaced}; `end` when
// the object can be read. `open` names the objects and lists that are open there, `key` the last key read in the
// innermost one, `misplaced` the first key of the trace itself that stands inside one of its parts, `callId` the
// text of its own call_id, null when that was not read.
function readObject(s, from = 0) {
  const at = re => { re.lastIndex = i; const m = re.exec(s); return m && m[0]; };
  const open = []; let i = from, want = 'value', misplaced = null, callId = null;
  const stop = why => ({at: i, why: i >= s.length ? 'the text ends before the object is closed' : why, open: open.map(o => o.name), key: open.length ? open[open.length - 1].key : null, misplaced, callId});
  for (;;) {
    i += at(/[ \t\r\n]*/y).length;
    const c = s[i], top = open[open.length - 1];
    if (want === 'next') {
      if (c === ',') { i++; want = top.list ? 'value' : 'key'; continue; }
      if (c !== (top.list ? ']' : '}')) return stop(`a comma or the closing ${top.list ? 'bracket' : 'brace'} is expected`);
    }
    if (c && ((top && c === (top.list ? ']' : '}') && (want === 'next' || want === 'first')))) {
      i++; open.pop(); want = 'next';
      if (!open.length) return {end: i, misplaced, callId};
      continue;
    }
    if (top && !top.list && (want === 'key' || want === 'first')) {
      const k = at(STRING);
      if (!k) return stop('a key in double quotes is expected');
      const name = k.slice(1, -1), part = open.length === 2 && open[0].key;
      if (!misplaced && part && KEYS[part] && KEYS.trace.split(', ').includes(name) && !KEYS[part].split(', ').includes(name)) misplaced = {part: top.name, key: name};
      i += k.length; i += at(/[ \t\r\n]*/y).length; top.key = name.slice(0, 40);
      if (s[i] !== ':') return stop('a colon is expected after the key');
      i++; want = 'value'; continue;
    }
    if (c === '{' || c === '[') {
      open.push({list: c === '[', key: null, name: !top ? 'trace' : top.list ? `${top.name}[]` : `${top.name}.${top.key}`});
      i++; want = 'first'; continue;
    }
    const v = at(STRING) || at(/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y);
    if (!v) return stop(c === '"' ? 'the text that begins here has no end or holds a character that JSON does not allow' : 'a value is expected');
    if (open.length === 1 && top.key === 'call_id' && c === '"') callId = v.slice(1, -1);
    i += v.length; want = 'next';
  }
}
const STRING = /"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"/y;

// Whether a text that starts with `{` is certainly meant as a trace: its first key and its other keys say so.
function meantAsTrace(s) {
  const first = /^\{\s*"([a-z_]+)"\s*:/.exec(s), has = k => new RegExp(`"${k}"\\s*:`).test(s);
  return Boolean(first) && KEYS.trace.split(', ').includes(first[1]) && has('call_id') && has('execution_mode')
    && ['identity', 'skill', 'context', 'compute', 'handoffs', 'terminal', 'would', 'blocked_reason'].filter(has).length >= 2
    && !['run_id', 'limits', 'subject'].some(has);
}
// The place where the one trace in the reply cannot be read, as a sentence; null when there is no such trace.
// A block whose own call_id is a text other than the envelope's is a quoted trace of another call.
function damaged(text, envelope = null) {
  if (typeof text !== 'string') return null;
  const blocks = [];
  const rest = text.replace(/```[^\n`]*\n([\s\S]*?)(?:\n[ \t]*```|$)/g, (all, body) => { blocks.push(body.trim()); return '\n'; });
  const start = rest.indexOf('{');
  if (start >= 0 && !/\[\s*$/.test(rest.slice(0, start))) blocks.push(rest.slice(start).trim());
  const traces = blocks.filter(meantAsTrace);
  if (traces.length !== 1) return null;
  const [s] = traces, r = readObject(s);
  if (envelope && envelope.call_id && r.callId !== null && r.callId !== envelope.call_id) return null;
  if (r.end) {
    if (!/^\s*(?:\}|,\s*")/.test(s.slice(r.end))) return null; // the object is whole; what follows is no part of it
    Object.assign(r, {at: r.end, why: 'the object is closed here, but more of it follows: one closing brace too many stands before', open: ['trace'], key: null});
  }
  const lines = s.slice(0, r.at).split('\n');
  return `reading stopped at line ${lines.length}, character ${lines[lines.length - 1].length + 1} of it, in ${r.open[r.open.length - 1].slice(0, 120)}${r.key ? ` after the key "${r.key}"` : ''}: ${r.why}`
    + (r.misplaced ? `; the closing brace of ${r.misplaced.part} is probably missing before "${r.misplaced.key}"` : '');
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
const GIVE = 'Give the trace again now, as your whole final message: one JSON object with exactly the keys that the test-mode module names, none added, not even an empty one or a note, and nothing else. Do not run or repeat anything else. You are not sent back a second time.';
const unreadable = place => `Your final message is the trace of the test mode, and it cannot be read as JSON: ${place}. ${GIVE}`;
const NONE = `Your final message holds no JSON object, but in the test mode it is the trace, and nothing else counts as your result. ${GIVE.replace('Give the trace again now', 'Give the trace now')}`;
const message = problems => `Your final message is the trace of the test mode, and it does not have its form: ${problems.slice(0, SHOWN).map((p, i, all, named = all.named || (all.named = new Set())) => hint(p, named)).join('; ')}${problems.length > SHOWN ? `; and ${problems.length - SHOWN} more` : ''}. ${GIVE}`;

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

const ROLE_FIRST = {decision: 'role-first', reason: 'role-return sends it back at this end; the trace is checked at the next one'};

// {decision, reason, text?}: what happens at this end of a turn; null when there is nothing to do.
function decide(input, env = process.env) {
  if (!input.session_id) return null;
  const sent = fs.existsSync(mark(input.session_id));
  // A turn that another Stop hook continued is checked too: the mark keeps the send-back to once.
  const mode = testMode(firstPrompt(input.transcript_path) ?? '', env);
  if (!mode) return null;
  const reply = lastReply(input), trace = traceOf(reply), place = trace ? null : damaged(reply, mode.envelope);
  if (!trace && !place) {
    const none = typeof reply === 'string' && !reply.includes('{');
    if (sent || !none) return {decision: 'not-a-trace', reason: none ? 'the final message holds no JSON object' : 'the final message holds no trace'};
    if (roleFirst(input)) return ROLE_FIRST;
    return {decision: 'sent-back', reason: 'the final message holds no JSON object', text: NONE};
  }
  const problems = trace ? traceProblems(trace, mode.envelope) : [`it cannot be read as JSON: ${place}`];
  if (!problems.length) return {decision: 'valid', reason: sent ? 'after it was sent back' : 'the trace has the form of the test mode'};
  if (sent) return {decision: 'still-wrong', reason: problems.slice(0, SHOWN).join('; ')};
  if (roleFirst(input)) return ROLE_FIRST;
  return {decision: 'sent-back', reason: problems.slice(0, SHOWN).join('; '), text: trace ? message(problems) : unreadable(place)};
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

module.exports = {main, decide, testMode, lastReply, traceOf, damaged, message, hint};
