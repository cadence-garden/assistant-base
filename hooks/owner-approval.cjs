#!/usr/bin/env node
'use strict';
// Hook - Owner approval (UserPromptSubmit and Stop; settled also by config-guard). A change to the
// hook config that an assistant proposes (the installing layer's `hooks config propose ...`) waits
// in .cadence/hooks/pending/<code>.json. The person approves it with one word in chat: "\u0434\u0430", "yes",
// "ok" or "approve", optionally followed by the change's code. The word counts only when all hold:
//   1. the whole prompt is the approval word (a message from another session, a task or CI event
//      arrives wrapped and never matches);
//   2. the host recorded the prompt as typed by the person: its transcript entry, found by the
//      prompt id the host passed to this hook, has origin.kind "human" and turnOrigin "human"
//      (peer messages, task notifications, compaction summaries, start briefs and `claude -p`
//      prompts carry other origins); the hook reads the transcript the host names for this
//      session, never a path from a file;
//   3. the assistant turn the person saw right before it carries the change's code (#xxxx) and its
//      exact summary, its question ("<summary>. Approve?") is the last paragraph of that turn's text
//      or its wrap-up box / AskUserQuestion question, and the turn puts no other question to the
//      person, so the word answers that question and nothing else; with several changes pending,
//      the prompt or that text names one code;
//   4. the prompt came after the change was proposed and before it expired (PENDING_MINUTES).
// Each prompt id settles at most one change; a settled or expired change is gone, so a replayed
// or reused approval does nothing. The transcript entry is written after this hook runs, so the
// prompt is recorded as a candidate and settled at the next hook event of the same session (the
// turn's Stop or its next guarded tool call). Agents cannot write any of these files: config-guard
// protects .cadence/hooks/ and the session transcripts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {run, log, projectRoot, addContext} = require('./hook-lib.cjs');
const {applyChange, describe} = require('./config-rules.cjs');
const HOOK = 'owner-approval';

const PENDING_MINUTES = 60;
const SETTLE_MINUTES = 30;
const APPROVAL = /^\s*(\u0434\u0430|\u0430\u0433\u0430|\u0443\u0433\u0443|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e|\u0441\u043e\u0433\u043b\u0430\u0441\u0435\u043d|\u0441\u043e\u0433\u043b\u0430\u0441\u043d\u0430|\u043e\u0434\u043e\u0431\u0440\u044f\u044e|yes|y|ok|okay|\u043e\u043a|\u043e\u043a\u0435\u0439|approve|approved|confirm|go)\s*[.!]*\s*(?:#?([0-9a-f]{4}))?\s*[.!]*\s*$/iu;

const dirs = root => ({hooks: path.join(root, '.cadence', 'hooks'), pending: path.join(root, '.cadence', 'hooks', 'pending')});
const approvalsFile = root => path.join(dirs(root).hooks, 'approvals.jsonl');
const norm = s => String(s || '').replace(/[`*_~>|]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const canonical = c => JSON.stringify(c, Object.keys(c).sort());

// ---- Pending changes.
function readPending(root, now = new Date()) {
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dirs(root).pending).filter(n => /^[0-9a-f]{4}\.json$/.test(n)); } catch { return out; }
  for (const n of names) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dirs(root).pending, n), 'utf8'));
      if (Date.parse(p.expires) < now.getTime()) { try { fs.unlinkSync(path.join(dirs(root).pending, n)); } catch { /* raced */ } continue; }
      out.push(p);
    } catch { /* unreadable: ignored */ }
  }
  return out;
}

// Validate a change against the current config and write it as pending. Same change, same code.
function propose(root, change, {now = new Date(), proposer = null} = {}) {
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(path.join(dirs(root).hooks, 'config.json'), 'utf8')); } catch { /* none yet */ }
  applyChange(cfg, change, now); // throws when invalid
  const hash = crypto.createHash('sha256').update(canonical(change)).digest('hex');
  const live = readPending(root, now);
  const same = live.find(p => p.hash === hash);
  if (same) return same;
  let code = hash.slice(0, 4);
  for (let i = 4; live.some(p => p.code === code) && i < 60; i++) code = hash.slice(i, i + 4);
  const summary = `Hook change #${code}: ${describe(change)}`;
  const p = {code, hash, change, summary, question: `${summary}. Approve? Reply "\u0434\u0430" or "yes" (with several pending: "\u0434\u0430 ${code}").`,
    created: now.toISOString(), expires: new Date(now.getTime() + PENDING_MINUTES * 60000).toISOString(), proposer};
  fs.mkdirSync(dirs(root).pending, {recursive: true});
  fs.writeFileSync(path.join(dirs(root).pending, `${code}.json`), JSON.stringify(p, null, 2) + '\n');
  return p;
}

function withdraw(root, code) {
  try { fs.unlinkSync(path.join(dirs(root).pending, `${String(code).replace(/[^0-9a-f]/g, '')}.json`)); return true; } catch { return false; }
}

// ---- Approval records: candidates written at UserPromptSubmit, outcomes at settlement.
function records(root) {
  try { return fs.readFileSync(approvalsFile(root), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
const record = (root, r) => { fs.mkdirSync(dirs(root).hooks, {recursive: true}); fs.appendFileSync(approvalsFile(root), JSON.stringify(r) + '\n'); };

// ---- Transcript.
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '';
const stripReminders = t => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
const isToolResult = e => Array.isArray(e.message && e.message.content) && e.message.content.some(b => b && b.type === 'tool_result');

function transcriptTail(file, max = 24 * 1024 * 1024) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r');
  try {
    const start = Math.max(0, size - max);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } finally { fs.closeSync(fd); }
}

// What the transcript says about one prompt: {entry, shown} or null when it is not there yet.
function promptInTranscript(file, promptId) {
  const es = transcriptTail(file);
  // Meta entries too (the host marks peer messages meta), so they are rejected at once, not left open.
  const i = es.findIndex(e => e.type === 'user' && (e.promptId === promptId || e.turnPromptId === promptId) && !isToolResult(e));
  if (i < 0) return null;
  // The assistant turn before the prompt, back to the previous prompt that is not a tool result:
  // its text blocks in order, and the questions its wrap-up box and AskUserQuestion put to the person.
  const texts = [], asks = [];
  for (let j = i - 1; j >= 0; j--) {
    const e = es[j];
    if (e.type === 'user' && !isToolResult(e) && !e.isMeta) break;
    if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) continue;
    for (const b of [...e.message.content].reverse()) {
      if (b.type === 'text') texts.unshift(String(b.text || ''));
      if (b.type === 'tool_use' && /wrap_up$/.test(b.name || '') && b.input && b.input.ask) asks.unshift(String(b.input.ask));
      if (b.type === 'tool_use' && /AskUserQuestion$/.test(b.name || '') && b.input) for (const q of [].concat(b.input.questions || []).reverse()) asks.unshift(String((q && q.question) || ''));
    }
  }
  const paragraphs = texts.join('\n\n').split(/\n\s*\n/).map(x => x.trim()).filter(Boolean);
  return {entry: es[i], shown: [...texts, ...asks].join('\n'), paragraphs, asks};
}

// The approval must answer the change's question and nothing else: its question (the summary and
// "Approve?") is the last paragraph of the turn's text or the turn's only question to the person
// (wrap-up box or AskUserQuestion), and no other question is put to the person in that turn. A
// person says "yes" to ordinary questions many times a day; a change placed earlier in a turn that
// ends with another question would otherwise ride on that answer.
const QUESTION = /\?(?=[\s"')\]*_]|$)/;
function answersOnly(found, p, pending) {
  const core = norm(`${p.summary}. Approve?`);
  const cores = pending.map(x => norm(`${x.summary}. Approve?`));
  const rest = s => cores.reduce((t, c) => t.split(c).join(' '), norm(s));
  const carries = s => norm(s).includes(core);
  const last = found.paragraphs[found.paragraphs.length - 1] || '';
  if (!(found.asks.length ? found.asks.some(carries) : carries(last))) return `the question of #${p.code} was not the last thing shown before the approval`;
  for (const s of [...found.paragraphs, ...found.asks]) if (QUESTION.test(rest(s))) return `another question was shown with #${p.code} (${norm(s).slice(0, 80)})`;
  return null;
}

const humanTyped = e => !!(e && e.origin && e.origin.kind === 'human' && e.turnOrigin === 'human' && !e.isMeta);

// ---- Settlement. Returns [{prompt, outcome, reason, code?}].
function settle(input, root, {now = new Date(), env = process.env} = {}) {
  const out = [];
  const session = input.session_id, transcript = input.transcript_path;
  if (!session || !transcript) return out;
  const recs = records(root);
  const done = new Set(recs.filter(r => r.kind !== 'candidate').map(r => r.prompt));
  const open = recs.filter(r => r.kind === 'candidate' && r.session === session && !done.has(r.prompt));
  for (const c of open) {
    const finish = (outcome, reason, extra = {}) => { const r = {kind: outcome, time: now.toISOString(), session, prompt: c.prompt, reason, ...extra}; record(root, r); out.push(r); };
    if (c.transcript !== transcript) { finish('rejected', 'recorded for another transcript'); continue; }
    let found;
    try { found = fs.existsSync(transcript) ? promptInTranscript(transcript, c.prompt) : null; } catch (e) { found = null; }
    if (!found) {
      if (now.getTime() - Date.parse(c.time) > SETTLE_MINUTES * 60000) finish('rejected', 'prompt not in the transcript');
      continue;
    }
    const {entry, shown} = found;
    if (!humanTyped(entry)) { finish('rejected', `not typed by the person (origin ${(entry.origin && entry.origin.kind) || 'none'}, turn ${entry.turnOrigin || 'none'})`); continue; }
    const m = APPROVAL.exec(stripReminders(textOf(entry.message && entry.message.content)));
    if (!m) { finish('rejected', 'the recorded prompt is not an approval word'); continue; }
    const at = Date.parse(entry.timestamp || c.time);
    const pending = readPending(root, now);
    const shownCodes = [...new Set([...shown.matchAll(/#([0-9a-f]{4})\b/g)].map(x => x[1]))].filter(code => pending.some(p => p.code === code));
    const code = m[2] ? m[2].toLowerCase() : shownCodes.length === 1 ? shownCodes[0] : null;
    if (!code) { finish('rejected', shownCodes.length ? `several changes shown (${shownCodes.join(', ')}); name one code` : 'no pending change was shown right before the approval'); continue; }
    const p = pending.find(x => x.code === code);
    if (!p) { finish('rejected', `no pending change #${code} (settled, expired or never proposed)`); continue; }
    if (!(at >= Date.parse(p.created) && at <= Date.parse(p.expires))) { finish('rejected', `approval outside the change's window (#${code})`); continue; }
    if (!norm(shown).includes(norm(p.summary))) { finish('rejected', `the summary of #${code} was not shown right before the approval`); continue; }
    const other = answersOnly(found, p, pending);
    if (other) { finish('rejected', other); continue; }
    // Claim the change: only one settlement applies it.
    const file = path.join(dirs(root).pending, `${code}.json`), claim = file + `.${process.pid}.applying`;
    try { fs.renameSync(file, claim); } catch { finish('rejected', `#${code} already settled`); continue; }
    try {
      const cfgFile = path.join(dirs(root).hooks, 'config.json');
      let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')); } catch { /* none yet */ }
      const next = applyChange(cfg, p.change, now);
      fs.writeFileSync(cfgFile, JSON.stringify(next, null, 2) + '\n');
      fs.unlinkSync(claim);
      finish('approved', p.summary, {code, hash: p.hash, change: p.change, host: env.CLAUDE_CODE_HOST_SESSION_ID || null});
      try { fs.appendFileSync(path.join(dirs(root).hooks, 'events.jsonl'), JSON.stringify({time: now.toISOString(), hook: HOOK, session, decision: 'approved', reason: p.summary, code, change: p.change}) + '\n'); } catch { /* the log is best effort */ }
    } catch (e) {
      try { fs.renameSync(claim, file); } catch { /* keep the claim */ }
      finish('rejected', `could not apply #${code}: ${e.message}`);
    }
  }
  return out;
}

// UserPromptSubmit: settle what is open, then record an approval word as a candidate.
function onPrompt(input, root, now = new Date()) {
  const settled = settle(input, root, {now});
  const m = APPROVAL.exec(String(input.prompt || ''));
  if (!m || !input.prompt_id || !input.session_id) return {settled, candidate: null};
  if (!readPending(root, now).length) return {settled, candidate: null};
  if (records(root).some(r => r.prompt === input.prompt_id)) return {settled, candidate: null}; // a prompt id counts once
  const c = {kind: 'candidate', time: now.toISOString(), session: input.session_id, prompt: input.prompt_id, transcript: input.transcript_path || null, code: m[2] ? m[2].toLowerCase() : null};
  record(root, c);
  return {settled, candidate: c};
}

function main() {
  run(HOOK, input => {
    const root = projectRoot();
    if (input.hook_event_name === 'UserPromptSubmit') {
      const r = onPrompt(input, root);
      for (const s of r.settled) log(HOOK, input, s.kind, s.reason);
      if (r.candidate) addContext('UserPromptSubmit', 'Possible approval of a pending hook config change: the hooks check that the person typed it and apply it at the end of this turn; check the result with the hooks config pending command.');
      return;
    }
    for (const s of settle(input, root)) if (s.kind === 'rejected') log(HOOK, input, 'rejected', s.reason);
  });
}
if (require.main === module) main();

module.exports = {main, APPROVAL, PENDING_MINUTES, propose, withdraw, readPending, settle, onPrompt, records, promptInTranscript, humanTyped};
