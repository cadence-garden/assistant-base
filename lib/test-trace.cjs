'use strict';
// Test-mode envelope and trace: shape and correlation checks, and the envelope a child
// inherits. The contract is payload/agents/base-assistant/modules/test-mode.md and the
// schema is payload/schemas/test-trace.schema.json. Comparing a trace with an expected
// trace is the caller's job, not this module's. No dependencies; every check returns a
// list of problems (empty means valid) and never throws on bad input.

const MARKER = /^Cadence test: run=(\S+) call=(\S+) parent=(\S+) depth=(\d+)\s*$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const TICKETS = ['request', 'skill', 'question', 'callback'];
const TERMINALS = ['handed-off', 'would-execute', 'blocked'];
const SOURCES = ['resolved', 'requested', 'unknown'];

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isStr = v => typeof v === 'string' && v.length > 0;
const isNullStr = v => v === null || isStr(v);
const isInt = (v, min) => Number.isSafeInteger(v) && v >= min;
const strList = v => Array.isArray(v) && v.every(isStr) && new Set(v).size === v.length;

function keys(obj, path, required, optional, problems) {
  if (!isObj(obj)) { problems.push(path + ': object'); return false; }
  for (const k of required) if (!(k in obj)) problems.push(`${path}.${k}: required`);
  for (const k of Object.keys(obj)) if (!required.includes(k) && !optional.includes(k)) problems.push(`${path}.${k}: unknown field`);
  return true;
}

function envelopeProblems(e) {
  const p = [];
  if (!keys(e, 'envelope', ['execution_mode', 'run_id', 'call_id', 'parent_call_id', 'depth', 'limits', 'subject', 'input'], [], p)) return p;
  if (e.execution_mode !== 'test') p.push('envelope.execution_mode: test');
  for (const k of ['run_id', 'call_id']) if (!ID.test(e[k] ?? '')) p.push(`envelope.${k}: id`);
  if (!(e.parent_call_id === null || ID.test(e.parent_call_id ?? ''))) p.push('envelope.parent_call_id: id or null');
  if (!isInt(e.depth, 0)) p.push('envelope.depth: integer >= 0');
  if ((e.depth === 0) !== (e.parent_call_id === null)) p.push('envelope.parent_call_id: null exactly at depth 0');
  if (keys(e.limits, 'envelope.limits', ['max_depth', 'max_calls'], [], p)) {
    if (!isInt(e.limits.max_depth, 0)) p.push('envelope.limits.max_depth: integer >= 0');
    if (!isInt(e.limits.max_calls, 1)) p.push('envelope.limits.max_calls: integer >= 1');
    if (isInt(e.depth, 0) && isInt(e.limits.max_depth, 0) && e.depth > e.limits.max_depth) p.push('envelope.depth: exceeds limits.max_depth');
  }
  if (keys(e.subject, 'envelope.subject', ['role_id', 'skill_id', 'context_id'], [], p)) {
    if (!isStr(e.subject.role_id)) p.push('envelope.subject.role_id: string');
    for (const k of ['skill_id', 'context_id']) if (!isNullStr(e.subject[k])) p.push(`envelope.subject.${k}: string or null`);
  }
  if (!isStr(e.input)) p.push('envelope.input: string');
  return p;
}

// Reads the envelope from a first prompt (marker line, then one fenced JSON block), else
// from the environment fallback. Returns {envelope, source} or {blocked: reason}.
function readEnvelope(prompt, env = {}) {
  const text = typeof prompt === 'string' ? prompt : '';
  const first = text.split(/\r?\n/, 1)[0];
  const m = MARKER.exec(first);
  if (m) {
    const block = /```(?:json)?\r?\n([\s\S]*?)\r?\n```/.exec(text.slice(first.length));
    if (!block) return {blocked: 'envelope: marker without a JSON block'};
    let e; try { e = JSON.parse(block[1]); } catch { return {blocked: 'envelope: JSON block does not parse'}; }
    const p = envelopeProblems(e);
    const [, run, call, parent, depth] = m;
    if (isObj(e) && (e.run_id !== run || e.call_id !== call || (e.parent_call_id ?? 'root') !== parent || e.depth !== Number(depth))) p.push('envelope: marker line and JSON block disagree');
    if (isStr(env.CADENCE_TEST_RUN) && isObj(e) && env.CADENCE_TEST_RUN !== e.run_id) p.push('envelope: CADENCE_TEST_RUN disagrees with the marker');
    return p.length ? {blocked: p.join('; ')} : {envelope: e, source: 'marker'};
  }
  if (env.CADENCE_EXECUTION_MODE === 'test') {
    if (!isStr(env.CADENCE_TEST_RUN)) return {blocked: 'envelope: CADENCE_EXECUTION_MODE=test without CADENCE_TEST_RUN'};
    return {envelope: null, source: 'env', run_id: env.CADENCE_TEST_RUN};
  }
  return {envelope: null, source: null};
}

function traceProblems(t, envelope = null) {
  const p = [];
  if (!keys(t, 'trace', ['call_id', 'parent_call_id', 'execution_mode', 'identity', 'skill', 'context', 'compute', 'handoffs', 'terminal', 'blocked_reason'], ['would'], p)) return p;
  if (t.execution_mode !== 'test') p.push('trace.execution_mode: test');
  if (!ID.test(t.call_id ?? '')) p.push('trace.call_id: id');
  if (!(t.parent_call_id === null || ID.test(t.parent_call_id ?? ''))) p.push('trace.parent_call_id: id or null');
  if (keys(t.identity, 'trace.identity', ['assistant', 'role_id'], [], p)) {
    if (!isStr(t.identity.assistant)) p.push('trace.identity.assistant: string');
    if (!isNullStr(t.identity.role_id)) p.push('trace.identity.role_id: string or null');
  }
  if (keys(t.skill, 'trace.skill', ['id', 'source'], [], p)) for (const k of ['id', 'source']) if (!isNullStr(t.skill[k])) p.push(`trace.skill.${k}: string or null`);
  if (keys(t.context, 'trace.context', ['profile_revision', 'modules', 'declared_reads'], [], p)) {
    if (!isNullStr(t.context.profile_revision)) p.push('trace.context.profile_revision: string or null');
    for (const k of ['modules', 'declared_reads']) if (!strList(t.context[k])) p.push(`trace.context.${k}: list of distinct strings`);
  }
  if (keys(t.compute, 'trace.compute', ['model', 'effort', 'source'], [], p)) {
    for (const k of ['model', 'effort']) if (!isNullStr(t.compute[k])) p.push(`trace.compute.${k}: string or null`);
    if (!SOURCES.includes(t.compute.source)) p.push('trace.compute.source: ' + SOURCES.join('|'));
  }
  if (!TERMINALS.includes(t.terminal)) p.push('trace.terminal: ' + TERMINALS.join('|'));
  if (!isNullStr(t.blocked_reason)) p.push('trace.blocked_reason: string or null');
  if ('would' in t && !isNullStr(t.would)) p.push('trace.would: string or null');
  if ((t.terminal === 'blocked') !== isStr(t.blocked_reason)) p.push('trace.blocked_reason: set exactly when terminal is blocked');
  // `would` is what this call does itself: with would-execute, or with handed-off for the part
  // it keeps; a blocked call does nothing.
  if (isStr(t.would) && t.terminal === 'blocked') p.push('trace.would: not with terminal blocked');
  if (!Array.isArray(t.handoffs)) { p.push('trace.handoffs: list'); return p; }
  const seen = new Set();
  t.handoffs.forEach((h, i) => {
    const at = `trace.handoffs[${i}]`;
    if (!keys(h, at, ['order', 'to_role', 'skill_id', 'ticket', 'inputs', 'call_id'], [], p)) return;
    if (h.order !== i + 1) p.push(`${at}.order: ${i + 1} (consecutive from 1)`);
    if (!isStr(h.to_role)) p.push(`${at}.to_role: string`);
    if (!isNullStr(h.skill_id)) p.push(`${at}.skill_id: string or null`);
    if (!TICKETS.includes(h.ticket)) p.push(`${at}.ticket: ` + TICKETS.join('|'));
    if (!strList(h.inputs) || h.inputs.some(n => !/^[A-Za-z0-9_.-]+$/.test(n))) p.push(`${at}.inputs: distinct field names only`);
    if (!ID.test(h.call_id ?? '')) p.push(`${at}.call_id: id`);
    else if (h.call_id === t.call_id || seen.has(h.call_id)) p.push(`${at}.call_id: distinct from the call and its siblings`);
    seen.add(h.call_id);
  });
  if (t.terminal === 'handed-off' && t.handoffs.length === 0) p.push('trace.terminal: handed-off needs at least one handoff');
  if (envelope) {
    if (t.call_id !== envelope.call_id) p.push('trace.call_id: differs from the envelope');
    if (t.parent_call_id !== envelope.parent_call_id) p.push('trace.parent_call_id: differs from the envelope');
    if (isObj(envelope.limits) && envelope.depth >= envelope.limits.max_depth && t.handoffs.length && t.terminal !== 'blocked') p.push('trace.handoffs: at max_depth the call ends blocked (budget), not handed off');
  }
  return p;
}

// The envelope the launcher gives a handoff's child, or {blocked: 'budget'} when the
// depth or call budget is spent. callsUsed counts every call launched in the run so far;
// input is the ticket the child receives (the parent's input when omitted).
function childEnvelope(parent, handoff, {callsUsed, input}) {
  if (parent.depth + 1 > parent.limits.max_depth || callsUsed >= parent.limits.max_calls) return {blocked: 'budget'};
  return {envelope: {
    execution_mode: 'test', run_id: parent.run_id, call_id: handoff.call_id, parent_call_id: parent.call_id,
    depth: parent.depth + 1, limits: {...parent.limits},
    subject: {role_id: handoff.to_role, skill_id: handoff.skill_id ?? null, context_id: null},
    input: isStr(input) ? input : parent.input,
  }};
}

function formatEnvelope(e) {
  return `Cadence test: run=${e.run_id} call=${e.call_id} parent=${e.parent_call_id ?? 'root'} depth=${e.depth}\n\`\`\`json\n${JSON.stringify(e)}\n\`\`\``;
}

module.exports = {MARKER, TICKETS, TERMINALS, envelopeProblems, readEnvelope, traceProblems, childEnvelope, formatEnvelope};
