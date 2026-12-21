#!/usr/bin/env node
'use strict';
// Hook - Owner approval (UserPromptSubmit and Stop; settled also by config-guard). A change to the
// hook config that an assistant proposes (the installing layer's `hooks config propose ...`) waits
// in .cadence/hooks/pending/<code>.json. The person approves it with one word in chat ("\u0434\u0430",
// "yes", "ok", "confirmed", "approve", ...), with or without the change's code. It counts only when:
//   1. the person's own text in the prompt (host reminders the app adds to it removed) is that word,
//      with the code before or after it if given (a message from another session, a task or CI
//      event arrives wrapped and never matches);
//   2. the host recorded the prompt as typed by the person: its transcript entry, found by the
//      prompt id the host passed to this hook (or, without one, by session, text and time), has
//      origin.kind "human" and turnOrigin "human" (peer messages, task notifications, compaction
//      summaries, start briefs and `claude -p` prompts carry other origins); the hook reads the
//      transcript the host names for this session, never a path from a file;
//   3. with the code named ("\u0434\u0430 cef0", "approve #cef0"), the change is pending: the person may type it
//      in any session of the garden. A bare word answers only the question shown right before it in
//      that session: the turn carries the change's code and exact summary, its question
//      ("<summary>. Approve?") is the last paragraph of the turn's text or its wrap-up box /
//      AskUserQuestion question (a reply button counts: its click arrives as the person's prompt),
//      and the turn puts no other question to the person; with several changes shown, a code;
//   4. the prompt came after the change was proposed and before it expired: 24 hours, or the
//      person's ownerApproval.windowHours (1 to 168), so an answer hours later still counts. What counts
//      is the moment this hook noted the word: a change that expires while such a word waits for the
//      end of its turn stays until it is settled (applied, or expired then).
// Each proposal gets a fresh code, never one this garden used before, so an old "\u0434\u0430 cef0" never
// approves a later proposal of the same change. Each prompt settles at most one change; a settled,
// withdrawn or expired change is gone, so a replayed or reused approval does nothing, and the person
// and the assistant are told which (an expired change: when it expired; propose it again and ask again). The transcript entry is written after the prompt hook, so the
// prompt is recorded as a candidate and settled at the turn's Stop (or a guarded tool call before).
// Never silent: a prompt that looks like an approval and is not taken, and every outcome, is logged
// with its reason, and the assistant is told to tell the person at once (prompt context, or a Stop
// that asks for one more reply). Agents cannot write any of these files: config-guard protects
// .cadence/hooks/ and the session transcripts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {run, log, projectRoot, addContext, logTimeouts, readConfig, writeConfig} = require('./hook-lib.cjs');
const {applyChange, describe, changeWarnings, approvalWindowHours, APPROVAL_WINDOW} = require('./config-rules.cjs');
const HOOK = 'owner-approval';

const PENDING_MINUTES = APPROVAL_WINDOW.default * 60; // the default; the config may set another
const SETTLE_MINUTES = 30;
const WORDS = '\u0434\u0430|\u0430\u0433\u0430|\u0443\u0433\u0443|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u043e|\u0441\u043e\u0433\u043b\u0430\u0441\u0435\u043d|\u0441\u043e\u0433\u043b\u0430\u0441\u043d\u0430|\u043e\u0434\u043e\u0431\u0440\u044f\u044e|yes|y|ok|okay|\u043e\u043a|\u043e\u043a\u0435\u0439|approve|approved|confirm|confirmed|go';
const SEP = '[\\s,.:;!\\-]*';
const APPROVAL = new RegExp(`^\\s*(?:#?([0-9a-f]{4})${SEP})?(${WORDS})${SEP}(?:#?([0-9a-f]{4}))?${SEP}$`, 'iu');
const codeOf = m => ((m && (m[1] || m[3])) || '').toLowerCase() || null;
// A short prompt that names a hook change or an approval: never ignored silently while one waits.
const LOOKS = /(#[0-9a-f]{4}\b|\bapprov|\bconfirm|\u043f\u043e\u0434\u0442\u0432\u0435\u0440|\u043e\u0434\u043e\u0431\u0440|^\s*(\u0434\u0430|yes|ok|\u043e\u043a)(?![\p{L}]))/iu;

const dirs = root => ({hooks: path.join(root, '.cadence', 'hooks'), pending: path.join(root, '.cadence', 'hooks', 'pending')});
const approvalsFile = root => path.join(dirs(root).hooks, 'approvals.jsonl');
const norm = s => String(s || '').replace(/[`*_~>|]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const canonical = c => JSON.stringify(c, Object.keys(c).sort());
const sorted = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
const stripReminders = t => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '';
const isToolResult = e => Array.isArray(e.message && e.message.content) && e.message.content.some(b => b && b.type === 'tool_result');
const appendEvent = (root, e) => { try { fs.mkdirSync(dirs(root).hooks, {recursive: true}); fs.appendFileSync(path.join(dirs(root).hooks, 'events.jsonl'), JSON.stringify(e) + '\n'); } catch { /* best effort */ } };

// ---- Pending changes. `waitingFor`: a noted word that is being settled; an expired change that it
// came in time for is still listed for it.
function readPending(root, now = new Date(), {waitingFor = null} = {}) {
  const out = [], words = waiting(root, now);
  let names = [];
  try { names = fs.readdirSync(dirs(root).pending).filter(n => /^[0-9a-f]{4}\.json$/.test(n)); } catch { return out; }
  for (const n of names) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dirs(root).pending, n), 'utf8'));
      if (Date.parse(p.expires) < now.getTime()) {
        const inTime = c => Date.parse(c.time) <= Date.parse(p.expires) && (!c.code || c.code === p.code);
        if (words.some(inTime)) { if (waitingFor && inTime(waitingFor)) out.push(p); continue; } // kept for a word that came in time
        try { fs.unlinkSync(path.join(dirs(root).pending, n)); record(root, {kind: 'expired', time: p.expires, code: p.code, summary: p.summary}); } catch { /* raced */ }
        continue;
      }
      out.push(p);
    } catch { /* unreadable: ignored */ }
  }
  return out;
}

// Validate a change against the current config and write it as pending. The same change while it
// waits keeps its code; a new proposal gets a fresh random code that this garden never used.
// The result carries the question to ask and the reply that approves it from any session.
function propose(root, change, {now = new Date(), proposer = null} = {}) {
  const cfg = readConfig(path.join(dirs(root).hooks, 'config.json')); // throws when it cannot be read
  const after = applyChange(cfg, change, now); // throws when invalid
  const what = describe(change);
  if (!String(what || '').trim()) throw new Error(`change ${JSON.stringify(change)} has no description; nothing to approve`);
  if (sorted(after) === sorted(cfg)) throw new Error(`change "${what}" leaves the hook config as it is; nothing to approve`);
  const warning = changeWarnings(cfg, after, change);
  const hash = crypto.createHash('sha256').update(canonical(change)).digest('hex');
  const live = readPending(root, now);
  const same = live.find(p => p.hash === hash);
  if (same) return same;
  const used = usedCodes(root);
  let code = null;
  for (let i = 0; i < 256 && !code; i++) {
    const c = crypto.createHash('sha256').update(`${hash}\n${now.toISOString()}\n${crypto.randomBytes(16).toString('hex')}`).digest('hex').slice(0, 4);
    if (!used.has(c) && !live.some(p => p.code === c)) code = c;
  }
  if (!code) throw new Error('no unused change code is left; clear old approval records first');
  const summary = `Hook change #${code}: ${what}${warning ? ' ' + warning : ''}`;
  const reply = `\u0414\u0430 ${code}`;
  const p = {code, hash, change, summary, reply, question: `${summary}. Approve? Reply "${reply}" (or "\u0434\u0430" right after this question).`,
    created: now.toISOString(), expires: new Date(now.getTime() + approvalWindowHours(cfg) * 3600000).toISOString(), proposer};
  fs.mkdirSync(dirs(root).pending, {recursive: true});
  fs.writeFileSync(path.join(dirs(root).pending, `${code}.json`), JSON.stringify(p, null, 2) + '\n');
  record(root, {kind: 'proposed', time: p.created, code, hash, summary, expires: p.expires, proposer});
  return p;
}

function withdraw(root, code, now = new Date(), why = null) {
  const c = String(code).replace(/^#/, '').toLowerCase();
  try { fs.unlinkSync(path.join(dirs(root).pending, `${c}.json`)); } catch { return false; }
  try { record(root, {kind: 'withdrawn', time: now.toISOString(), code: c, ...(why ? {why} : {})}); } catch { /* best effort */ }
  return true;
}

// Every code this garden has used: proposals, outcomes and the codes named in their reasons.
function usedCodes(root) {
  const out = new Set();
  for (const r of records(root)) {
    if (typeof r.code === 'string') out.add(r.code);
    for (const m of String(r.reason || '').matchAll(/#([0-9a-f]{4})\b/g)) out.add(m[1]);
  }
  try { for (const n of fs.readdirSync(dirs(root).pending)) { const m = /^([0-9a-f]{4})\.json/.exec(n); if (m) out.add(m[1]); } } catch { /* none */ }
  return out;
}

// Why a named code is not pending: {kind: approved|withdrawn|expired|unknown, reason}.
function gone(root, code, now = new Date()) {
  const rs = records(root).filter(r => r.code === code && ['proposed', 'approved', 'withdrawn', 'expired'].includes(r.kind));
  const last = rs[rs.length - 1];
  if (last && last.kind === 'approved') return {kind: 'approved', reason: `#${code} was already approved and applied at ${last.time}`};
  if (last && last.kind === 'withdrawn') return {kind: 'withdrawn', reason: `#${code} was withdrawn at ${last.time}${last.why ? ` (${last.why})` : ''}`};
  if (last && last.kind === 'expired') return {kind: 'expired', reason: `#${code} expired at ${last.time}`, summary: last.summary};
  if (last && last.kind === 'proposed' && Date.parse(last.expires) < now.getTime()) return {kind: 'expired', reason: `#${code} expired at ${last.expires}`, summary: last.summary};
  return {kind: 'unknown', reason: `no pending change #${code} (settled, expired, withdrawn or never proposed)`};
}

// ---- Approval records: candidates written at UserPromptSubmit, outcomes at settlement, and
// "told" once the assistant was asked to tell the person the outcome.
function records(root) {
  try { return fs.readFileSync(approvalsFile(root), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
// Every waiting change with this hash, expired or not.
function sameChange(root, hash) {
  let names = [];
  try { names = fs.readdirSync(dirs(root).pending).filter(n => /^[0-9a-f]{4}\.json$/.test(n)); } catch { return []; }
  return names.map(n => { try { return JSON.parse(fs.readFileSync(path.join(dirs(root).pending, n), 'utf8')); } catch { return null; } }).filter(p => p && p.hash === hash);
}

// Words that were noted and are not settled yet, from the last day: they keep a change that expires
// meanwhile until their turn ends.
function waiting(root, now) {
  const recs = records(root), done = new Set(recs.filter(r => r.kind === 'approved' || r.kind === 'rejected').map(r => r.prompt));
  return recs.filter(r => r.kind === 'candidate' && !done.has(r.prompt) && now.getTime() - Date.parse(r.time) <= PENDING_MINUTES * 60000);
}
const record = (root, r) => { fs.mkdirSync(dirs(root).hooks, {recursive: true}); fs.appendFileSync(approvalsFile(root), JSON.stringify(r) + '\n'); };

// ---- Transcript.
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

// The assistant turn before entry i (back to the previous prompt that is not a tool result): its
// text paragraphs in order and the questions of its wrap-up box and AskUserQuestion.
function turnBefore(es, i) {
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
  return {shown: [...texts, ...asks].join('\n'), paragraphs, asks};
}

// One prompt in the transcript: by its prompt id, or (no id from the host) the latest user entry
// of that text written at or after the candidate. Meta entries too (peer messages are meta), so
// they are rejected at once. Null while the host has not written it yet.
function promptInTranscript(file, promptId, {text = null, after = null} = {}) {
  const es = transcriptTail(file);
  let i = -1;
  if (promptId) i = es.findIndex(e => e.type === 'user' && (e.promptId === promptId || e.turnPromptId === promptId) && !isToolResult(e));
  else if (text) {
    for (let j = es.length - 1; j >= 0 && i < 0; j--) {
      const e = es[j];
      if (e.type !== 'user' || isToolResult(e)) continue;
      if (after && Date.parse(e.timestamp || 0) < Date.parse(after) - 120000) break;
      if (norm(stripReminders(textOf(e.message && e.message.content))) === text) i = j;
    }
  }
  if (i < 0) return null;
  return {entry: es[i], ...turnBefore(es, i)};
}

// A bare word answers only the change it was asked about (see 3 above).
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

// Which change a bare word answers, from what the session showed: {code} or {reason}.
function bareTarget(found, pending) {
  const codes = [...new Set([...found.shown.matchAll(/#([0-9a-f]{4})\b/g)].map(x => x[1]))].filter(code => pending.some(p => p.code === code));
  if (codes.length !== 1) return {reason: codes.length ? `several changes shown (${codes.join(', ')}); name one code` : 'no pending change was shown right before the approval'};
  const p = pending.find(x => x.code === codes[0]);
  if (!norm(found.shown).includes(norm(p.summary))) return {reason: `the summary of #${p.code} was not shown right before the approval`};
  const other = answersOnly(found, p, pending);
  return other ? {reason: other} : {code: p.code};
}

// ---- Settlement. Returns the outcomes it recorded: [{kind, prompt, reason, code?}].
function settle(input, root, {now = new Date(), env = process.env} = {}) {
  const out = [];
  const session = input.session_id, transcript = input.transcript_path;
  if (!session || !transcript) return out;
  const recs = records(root);
  const done = new Set(recs.filter(r => r.kind === 'approved' || r.kind === 'rejected').map(r => r.prompt));
  const open = recs.filter(r => r.kind === 'candidate' && r.session === session && !done.has(r.prompt));
  for (const c of open) {
    const finish = (outcome, reason, extra = {}) => { const r = {kind: outcome, time: now.toISOString(), session, prompt: c.prompt, reason, ...extra}; record(root, r); out.push(r); };
    if (c.transcript !== transcript) { finish('rejected', 'recorded for another transcript'); continue; }
    let found;
    try { found = fs.existsSync(transcript) ? promptInTranscript(transcript, c.promptId === undefined ? c.prompt : c.promptId, {text: c.text, after: c.time}) : null; } catch { found = null; }
    if (!found) {
      if (now.getTime() - Date.parse(c.time) > SETTLE_MINUTES * 60000) finish('rejected', 'prompt not in the transcript');
      continue;
    }
    const {entry} = found;
    if (!humanTyped(entry)) { finish('rejected', `not typed by the person (origin ${(entry.origin && entry.origin.kind) || 'none'}, turn ${entry.turnOrigin || 'none'})`); continue; }
    const m = APPROVAL.exec(stripReminders(textOf(entry.message && entry.message.content)));
    if (!m) { finish('rejected', 'the recorded prompt is not an approval word'); continue; }
    // Noted by this hook (late bound) and, if earlier, written by the host (early bound).
    const noted = Date.parse(c.time), at = Math.min(noted, Date.parse(entry.timestamp || c.time));
    const pending = readPending(root, now, {waitingFor: c});
    let code = codeOf(m);
    if (!code) {
      const t = bareTarget(found, pending);
      if (!t.code) { finish('rejected', t.reason); continue; }
      code = t.code;
    }
    const p = pending.find(x => x.code === code);
    if (!p) { const g = gone(root, code, now); finish('rejected', g.reason, {code, gone: g.kind}); continue; }
    if (!(at >= Date.parse(p.created) && noted <= Date.parse(p.expires))) { finish('rejected', `approval outside the change's window (#${code})`); continue; }
    // Claim the change: only one settlement applies it.
    const file = path.join(dirs(root).pending, `${code}.json`), claim = file + `.${process.pid}.applying`;
    try { fs.renameSync(file, claim); } catch { finish('rejected', `#${code} already settled`); continue; }
    try {
      const cfgFile = path.join(dirs(root).hooks, 'config.json');
      // A config that cannot be read stays as it is, and the change goes on waiting.
      writeConfig(cfgFile, applyChange(readConfig(cfgFile), p.change, now));
      fs.unlinkSync(claim);
      // The same change proposed again meanwhile (also one kept for another word) is in force now.
      const twins = sameChange(root, p.hash).filter(o => o.code !== code && withdraw(root, o.code, now, `the same change was applied as #${code}`)).map(o => o.code);
      finish('approved', p.summary, {...(twins.length ? {twins} : {}), code, hash: p.hash, change: p.change, explicit: !!codeOf(m), host: env.CLAUDE_CODE_HOST_SESSION_ID || null});
      appendEvent(root, {time: now.toISOString(), hook: HOOK, session, decision: 'approved', reason: p.summary, code, change: p.change});
    } catch (e) {
      try { fs.renameSync(claim, file); } catch { /* keep the claim */ }
      finish('rejected', `could not apply #${code}: ${e.message}`);
    }
  }
  for (const r of out) if (r.kind === 'rejected') appendEvent(root, {time: now.toISOString(), hook: HOOK, session, decision: 'rejected', reason: r.reason, prompt: r.prompt});
  return out;
}

// What to tell the person about an approval that was not taken.
const REPROPOSE = 'The change was not applied. Propose the same change again now; it gets a new code (the old one never approves it). Then, in this same turn, tell the person it expired and ask again with the new reply.';
const howTo = (pending, why = null) => why === 'expired' ? REPROPOSE : pending.length
  ? `To approve, the person replies "${pending[0].reply || `\u0434\u0430 ${pending[0].code}`}" (with the code it counts in any session)${pending.length > 1 ? `; waiting: #${pending.map(p => p.code).join(', #')}` : ''}.`
  : 'No hook change is waiting now; the assistant that wants one must propose it again.';

// What this session showed right before the prompt (the host writes the prompt after this hook;
// if it is there already, the turn before it). Null when the transcript cannot be read.
function shownBefore(input, text) {
  try {
    const es = fs.existsSync(input.transcript_path || '') ? transcriptTail(input.transcript_path) : [];
    let i = es.length;
    for (let j = es.length - 1; j >= 0; j--) {
      const e = es[j];
      if (e.type !== 'user' || isToolResult(e) || e.isMeta) continue;
      if ((input.prompt_id && e.promptId === input.prompt_id) || norm(stripReminders(textOf(e.message && e.message.content))) === norm(text)) i = j;
      break;
    }
    return turnBefore(es, i);
  } catch { return null; }
}
const showsPending = (found, pending) => !found || pending.some(p => found.shown.includes(`#${p.code}`));

// UserPromptSubmit: settle what is open, then take an approval word as a candidate, or say at
// once why a prompt that looks like one is not taken.
function onPrompt(input, root, now = new Date()) {
  const settled = settle(input, root, {now});
  const text = stripReminders(input.prompt);
  const m = APPROVAL.exec(text);
  const pending = readPending(root, now);
  const looks = text.length <= 80 && !!(m || LOOKS.test(text)) && !!(pending.length || codeOf(m) || /#[0-9a-f]{4}\b/i.test(text));
  const skip = (reason, {why = null, quiet = false} = {}) => {
    if (!looks) return {settled, candidate: null, notice: null};
    try { record(root, {kind: 'not-taken', time: now.toISOString(), session: input.session_id || null, prompt: input.prompt_id || null, reason, ...(why ? {gone: why} : {}), ...(quiet ? {quiet} : {})}); } catch { /* the event log still has it */ }
    return {settled, candidate: null, notice: quiet ? null : {reason, howTo: howTo(pending, why), why}};
  };
  if (!input.session_id) return skip('the host gave no session id');
  if (!m) {
    const named = [...text.matchAll(/#?\b([0-9a-f]{4})\b/gi)].map(x => x[1].toLowerCase()).find(c => pending.some(p => p.code === c));
    if (named) return skip(`the prompt names #${named} but has other words too; the reply must be sent alone ("${pending.find(p => p.code === named).reply}")`);
    // A yes with other words and no code, after a turn that showed no hook change ("Yes, create
    // it" to another question): logged, but the assistant is not told about a change it never asked.
    const shown = /#[0-9a-f]{4}\b|\bapprov|\bconfirm|\u043f\u043e\u0434\u0442\u0432\u0435\u0440|\u043e\u0434\u043e\u0431\u0440/iu.test(text) || showsPending(shownBefore(input, text), pending);
    return skip('the prompt is not just an approval word (with an optional code)', {quiet: !shown});
  }
  const code = codeOf(m);
  if (!pending.length && !code) return skip('no hook change is waiting');
  if (code && !pending.some(p => p.code === code)) { const g = gone(root, code, now); return skip(g.reason, {why: g.kind}); }
  const key = input.prompt_id || `${input.session_id}:${now.toISOString()}`;
  if (input.prompt_id && records(root).some(r => r.prompt === input.prompt_id)) return {settled, candidate: null, notice: null}; // a prompt id counts once
  // A bare word: what this session showed right before it is in the transcript already.
  if (!code) {
    const found = shownBefore(input, text);
    const t = found ? bareTarget(found, pending) : {};
    if (found && !t.code) return skip(t.reason);
  }
  const c = {kind: 'candidate', time: now.toISOString(), session: input.session_id, prompt: key, promptId: input.prompt_id || null,
    text: input.prompt_id ? null : norm(text), transcript: input.transcript_path || null, code};
  record(root, c);
  return {settled, candidate: c, notice: null};
}

// Stop: settle, then make sure the person hears every outcome of their approvals once.
function onStop(input, root, now = new Date()) {
  const settled = settle(input, root, {now});
  const recs = records(root);
  const told = new Set(recs.filter(r => r.kind === 'told').map(r => r.prompt));
  const news = recs.filter(r => (r.kind === 'approved' || r.kind === 'rejected') && r.session === input.session_id && !told.has(r.prompt));
  if (!news.length || input.stop_hook_active) return {settled, tell: null};
  for (const r of news) record(root, {kind: 'told', time: now.toISOString(), session: input.session_id, prompt: r.prompt});
  const pending = readPending(root, now);
  const lines = news.map(r => r.kind === 'approved' ? `Applied: ${r.reason}.${r.twins ? ` The same change, proposed again as ${r.twins.map(c => '#' + c).join(', ')}, is withdrawn: do not ask about it again.` : ''}` : `Not applied: ${r.reason}.`);
  const expired = news.some(r => r.gone === 'expired');
  return {settled, tell: `Hook config approval: ${lines.join(' ')} ${news.some(r => r.kind === 'rejected') ? howTo(pending, expired ? 'expired' : null) : ''} ${expired ? '' : 'Tell the person this now, in one or two sentences.'}`.replace(/\s+/g, ' ').trim()};
}

function main() {
  run(HOOK, input => {
    const root = projectRoot();
    logTimeouts('host', input); // here because this hook runs at every prompt and Stop
    if (input.hook_event_name === 'UserPromptSubmit') {
      const r = onPrompt(input, root);
      if (r.candidate) addContext('UserPromptSubmit', `Possible approval of hook change${r.candidate.code ? ` #${r.candidate.code}` : ''}: the hooks check that the person typed it and apply it at the end of this turn, then tell you the outcome.`);
      if (r.notice) {
        log(HOOK, input, 'not-taken', r.notice.reason, {prompt: input.prompt_id || null, promptId: input.prompt_id ? 'present' : 'missing'});
        addContext('UserPromptSubmit', r.notice.why === 'expired'
          ? `This message approves a hook config change that is no longer waiting: ${r.notice.reason}. ${r.notice.howTo}`
          : `This message looks like an approval of a hook config change, but it was not taken: ${r.notice.reason}. ${r.notice.howTo} If the person meant to approve a hook change, tell them this at once, in one sentence.`);
      }
      return;
    }
    const r = onStop(input, root);
    if (r.tell) process.stdout.write(JSON.stringify({decision: 'block', reason: r.tell}));
  });
}
if (require.main === module) main();

module.exports = {main, APPROVAL, PENDING_MINUTES, propose, withdraw, gone, usedCodes, textOf, isToolResult, readPending, settle, onPrompt, onStop, records, promptInTranscript, humanTyped, stripReminders};
