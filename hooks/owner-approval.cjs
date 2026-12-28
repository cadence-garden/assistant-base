#!/usr/bin/env node
'use strict';
// Hook - Owner approval (UserPromptSubmit and Stop; settled also by config-guard). A change to the hook config that an
// assistant proposes (the installing layer's `hooks config propose ...`) waits in .cadence/hooks/pending/<code>.json.
// The person reads its question, "<summary>. Approve?", and answers in everyday words; the code stays in the record.
// A yes counts only when:
//   1. the person's whole text in the prompt (host reminders the app adds to it removed) is one approval word ("yes",
//      "ok", "confirmed", ...), "yes to all" in one of its forms, or a word with the change's code;
//   2. the host recorded the prompt as typed by the person: its transcript entry, found by the prompt id the host passed
//      to this hook (or, without one, by session, text and time), has origin.kind "human" and turnOrigin "human"; the
//      hook reads the transcript the host names for this session, never a path from a file;
//   3. the questions it answers were the last thing shown: they stand word for word at the end of the last text of the
//      turn before, or in its wrap-up box or AskUserQuestion, the message was written after the change was proposed, and
//      the turn holds no other question. "yes" answers one change, "yes to all" each one shown. A code (the person may
//      name it in any session of the garden) needs none of this;
//   4. the prompt came after the proposal and before it expired: 24 hours, or ownerApproval.windowHours (1 to 168);
//   5. the places the change touches are as they were when it was proposed. Otherwise it is laid down anew and asked again;
//   6. the person typed nothing more behind it before the change is applied. Any later message holds the yes: it is used
//      up, the change goes on waiting. This is looked at anew right before each single change.
// The transcript entry is written after the prompt hook, so the prompt is recorded as a candidate and settled at the
// turn's Stop, or at a guarded tool call before; never when a new prompt begins, whose entry is not there yet. The changes
// a yes stands for are recorded with their keys (code, hash, created) before the first one is applied, so a settlement
// that was cut off goes on with what is left. Every code is fresh, never one this garden used before.
// Never silent: a prompt that looks like an approval and is not taken, and every outcome, is logged with its reason, and
// the assistant is told to tell the person, by the summary and without a code. Agents cannot write any of these files:
// config-guard protects .cadence/hooks/ and the session transcripts.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {run, log, projectRoot, addContext, logTimeouts, readConfig, writeConfig, config, delegateOf} = require('./hook-lib.cjs');
const {applyChange, describe, changeWarnings, approvalWindowHours, APPROVAL_WINDOW} = require('./config-rules.cjs');
const HOOK = 'owner-approval';

const PENDING_MINUTES = APPROVAL_WINDOW.default * 60; // the default; the config may set another
const SETTLE_MINUTES = 30;
const WORDS = '\u0434\u0430|\u0430\u0433\u0430|\u0443\u0433\u0443|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u044e|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u043e|\u0441\u043e\u0433\u043b\u0430\u0441\u0435\u043d|\u0441\u043e\u0433\u043b\u0430\u0441\u043d\u0430|\u043e\u0434\u043e\u0431\u0440\u044f\u044e|yes|y|ok|okay|\u043e\u043a|\u043e\u043a\u0435\u0439|approve|approved|confirm|confirmed|go';
const SEP = '[\\s,.:;!\\-]*';
const APPROVAL = new RegExp(`^\\s*(?:#?([0-9a-f]{4})${SEP})?(${WORDS})${SEP}(?:#?([0-9a-f]{4}))?${SEP}$`, 'iu');
const SOME = SEP.replace(/\*$/, '+');
const APPROVE_ALL = new RegExp(`^\\s*(?:${WORDS})${SOME}(?:to${SOME}all|all|\u043d\u0430${SOME}\u0432\u0441[\u0451\u0435]|\u0432\u0441\u0435\u043c)${SEP}$`, 'iu');
// What the person's words approve: {code, all}, or null when they are not an approval and nothing else.
function approvalIn(text) {
  const m = APPROVAL.exec(text);
  return m ? {code: (m[1] || m[3] || '').toLowerCase() || null, all: false} : APPROVE_ALL.test(text) ? {code: null, all: true} : null;
}
// A short prompt that names a hook change or an approval: never ignored silently while one waits.
const LOOKS = /(#[0-9a-f]{4}\b|\bapprov|\bconfirm|\u043f\u043e\u0434\u0442\u0432\u0435\u0440|\u043e\u0434\u043e\u0431\u0440|^\s*(\u0434\u0430|yes|ok|\u043e\u043a)(?![\p{L}]))/iu;

const dirs = root => ({hooks: path.join(root, '.cadence', 'hooks'), pending: path.join(root, '.cadence', 'hooks', 'pending')});
const approvalsFile = root => path.join(dirs(root).hooks, 'approvals.jsonl');
const squeeze = s => String(s || '').replace(/\s+/g, ' ').trim();
const questionOf = p => squeeze(`${p.summary}. Approve?`);
const norm = s => String(s || '').replace(/[`*_~>|]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const canonical = c => JSON.stringify(c, Object.keys(c).sort());
const sorted = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
const stripReminders = t => String(t || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
const textOf = c => typeof c === 'string' ? c : Array.isArray(c) ? c.filter(b => b && b.type === 'text').map(b => b.text).join('\n') : '';
const isToolResult = e => Array.isArray(e.message && e.message.content) && e.message.content.some(b => b && b.type === 'tool_result');
const appendEvent = (root, e) => { try { fs.mkdirSync(dirs(root).hooks, {recursive: true}); fs.appendFileSync(path.join(dirs(root).hooks, 'events.jsonl'), JSON.stringify(e) + '\n'); } catch { /* best effort */ } };

// ---- Pending changes.
function readPending(root, now = new Date()) {
  const out = [];
  let names = [];
  try { names = fs.readdirSync(dirs(root).pending).filter(n => /^[0-9a-f]{4}\.json$/.test(n)); } catch { return out; }
  const applied = new Set(names.length ? records(root).filter(r => r.kind === 'approved').map(r => r.code) : []); // a stop before its file was removed
  for (const n of names) {
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dirs(root).pending, n), 'utf8'));
      if (applied.has(p.code)) { try { fs.unlinkSync(path.join(dirs(root).pending, n)); } catch { /* raced */ } continue; }
      if (Date.parse(p.expires) < now.getTime()) {
        try { fs.unlinkSync(path.join(dirs(root).pending, n)); record(root, {kind: 'expired', time: p.expires, code: p.code, summary: p.summary}); } catch { /* raced */ }
        continue;
      }
      out.push(p);
    } catch { /* unreadable: ignored */ }
  }
  return out;
}

// The sum of what stands now at exactly the places a change touches, and of its warning: another entry of the same list is
// no such place, unless the change replaces the whole list. The person approved the change of this state and no other.
function placeOf(cfg, change, after) {
  const at = key => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), cfg), list = v => (Array.isArray(v) ? v : []);
  const members = (all, names, whole) => whole ? all : names.map(n => all.includes(n));
  const dir = d => String(d).replace(/\\/g, '/').replace(/\/+$/, '');
  let here;
  if (change.op === 'writer') here = members(list(at('soleWriter.writerSessions')), [...(change.sessions || []), ...(change.remove || [])], change.clear || (change.sessions || []).length && !change.add);
  else if (change.op === 'writer-dirs') here = members(list(at('soleWriter.writerDirs')).map(dir), [...(change.dirs || []), ...(change.remove || [])].map(dir), change.clear || (change.dirs || []).length && !change.add);
  else if (change.pattern !== undefined) here = list(at(change.key)).filter(e => e && (e === change.pattern || e.pattern === change.pattern));
  else here = at(change.key);
  return crypto.createHash('sha256').update(sorted({here: here === undefined ? 'nothing' : [here], warning: changeWarnings(cfg, after, change)})).digest('hex');
}

// Validate a change against the current config and write it as pending. The same change while it
// waits keeps its code, as long as its places are as they were; a new proposal gets a fresh random code that this garden never used.
// The result carries the question for the person, and the reply with the code that approves it from another session.
function propose(root, change, {now = new Date(), proposer = null} = {}) {
  const cfg = readConfig(path.join(dirs(root).hooks, 'config.json')); // throws when it cannot be read
  const after = applyChange(cfg, change, now); // throws when invalid
  const what = describe(change);
  if (!String(what || '').trim()) throw new Error(`change ${JSON.stringify(change)} has no description; nothing to approve`);
  if (sorted(after) === sorted(cfg)) throw new Error(`change "${what}" leaves the hook config as it is; nothing to approve`);
  const warning = changeWarnings(cfg, after, change);
  const hash = crypto.createHash('sha256').update(canonical(change)).digest('hex');
  const live = readPending(root, now), place = placeOf(cfg, change, after);
  const same = live.find(p => p.hash === hash);
  if (same && (!same.place || same.place === place)) return same;
  if (same) withdraw(root, same.code, now);
  const used = usedCodes(root);
  let code = null;
  for (let i = 0; i < 256 && !code; i++) {
    const c = crypto.createHash('sha256').update(`${hash}\n${now.toISOString()}\n${crypto.randomBytes(16).toString('hex')}`).digest('hex').slice(0, 4);
    if (!used.has(c) && !live.some(p => p.code === c)) code = c;
  }
  if (!code) throw new Error('no unused change code is left; clear old approval records first');
  const summary = `Hook change: ${what}${warning ? ' ' + warning : ''}`;
  const reply = `\u0414\u0430 ${code}`;
  const p = {code, hash, place, change, summary, reply, question: `${summary}. Approve?`,
    created: now.toISOString(), expires: new Date(now.getTime() + approvalWindowHours(cfg) * 3600000).toISOString(), proposer};
  fs.mkdirSync(dirs(root).pending, {recursive: true});
  fs.writeFileSync(path.join(dirs(root).pending, `${code}.json`), JSON.stringify(p, null, 2) + '\n');
  record(root, {kind: 'proposed', time: p.created, code, hash, summary, expires: p.expires, proposer});
  return p;
}

function withdraw(root, code, now = new Date()) {
  const c = String(code).replace(/^#/, '').toLowerCase();
  try { fs.unlinkSync(path.join(dirs(root).pending, `${c}.json`)); } catch { return false; }
  try { record(root, {kind: 'withdrawn', time: now.toISOString(), code: c}); } catch { /* best effort */ }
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
  if (last && last.kind === 'withdrawn') return {kind: 'withdrawn', reason: `#${code} was withdrawn at ${last.time}`};
  if (last && last.kind === 'expired') return {kind: 'expired', reason: `#${code} expired at ${last.time}`, summary: last.summary};
  if (last && last.kind === 'proposed' && Date.parse(last.expires) < now.getTime()) return {kind: 'expired', reason: `#${code} expired at ${last.expires}`, summary: last.summary};
  return {kind: 'unknown', reason: `no pending change #${code} (settled, expired, withdrawn or never proposed)`};
}

// ---- Approval records: candidates written at UserPromptSubmit, outcomes at settlement, and
// "told" once the assistant was asked to tell the person the outcome.
function records(root) {
  try { return fs.readFileSync(approvalsFile(root), 'utf8').split('\n').filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean); } catch { return []; }
}
const record = (root, r) => { fs.mkdirSync(dirs(root).hooks, {recursive: true}); fs.appendFileSync(approvalsFile(root), JSON.stringify(r) + '\n'); };

// ---- Transcript.
const UNREADABLE = Object.freeze({type: 'unreadable'});
function transcriptTail(file, max = 24 * 1024 * 1024) {
  const size = fs.statSync(file).size;
  const fd = fs.openSync(file, 'r');
  try {
    const start = Math.max(0, size - max);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    // A line that cannot be read stays as such: behind an approval it may be the person's "stop".
    return lines.filter(l => l.trim()).map(l => { try { const e = JSON.parse(l); return e && typeof e === 'object' ? e : UNREADABLE; } catch { return UNREADABLE; } });
  } finally { fs.closeSync(fd); }
}

// The assistant turn before entry i (back to the previous prompt that is not a tool result): its texts in order, and the
// questions of its wrap-up box and AskUserQuestion, each with the time of its message.
function turnBefore(es, i) {
  const texts = [], asks = [];
  for (let j = i - 1; j >= 0; j--) {
    const e = es[j];
    if (e.type === 'user' && !isToolResult(e) && !e.isMeta) break;
    if (e.type !== 'assistant' || !e.message || !Array.isArray(e.message.content)) continue;
    const put = (list, text) => { if (String(text || '').trim()) list.unshift({text: String(text), time: Date.parse(e.timestamp)}); };
    for (const b of [...e.message.content].reverse()) {
      if (b.type === 'text') put(texts, b.text);
      if (b.type === 'tool_use' && /wrap_up$/.test(b.name || '') && b.input) put(asks, b.input.ask);
      if (b.type === 'tool_use' && /AskUserQuestion$/.test(b.name || '') && b.input) for (const q of [].concat(b.input.questions || []).reverse()) put(asks, q && q.question);
    }
  }
  return {texts, asks};
}

// What the person did after the approval at entry i, as the reason why it is held: a text, or null. Only what the person
// types or interrupts holds it. In doubt an entry of these three kinds holds; the bookkeeping of the app never does.
const PROGRAM = /^\s*<(?:cross-session-message|agent-message|task-notification|side-sessions-event|scheduled-task|system-reminder)(?=[\s>])/;
function heldBy(es, i) {
  for (const e of es.slice(i + 1)) {
    let words;
    if (e.type === 'queue-operation' && e.operation === 'enqueue') {
      if (PROGRAM.test(textOf(e.content))) continue;
      words = textOf(e.content);
    } else if (e.type === 'user' || (e.type === 'attachment' && e.attachment && e.attachment.type === 'queued_command')) {
      const a = e.attachment || e, origin = a.origin || e.origin, turn = a.turnOrigin || e.turnOrigin;
      if (e.type === 'user' && isToolResult(e)) continue;
      if (a.isMeta || e.isMeta || a.isCompactSummary || e.isCompactSummary) continue;
      if (origin ? origin.kind && origin.kind !== 'human' : ['peer', 'task_notification', 'host_synthetic', 'scheduled'].includes(turn)) continue;
      words = textOf(e.attachment ? a.prompt : e.message && e.message.content);
    } else continue;
    return `the person wrote something after the approval, before the change was applied ("${squeeze(stripReminders(words)).slice(0, 120) || 'no readable words'}")`;
  }
  return null;
}

// Where the words of the prompt at entry i waited in the app's queue before: the place of their own enqueue, or null when they
// did not wait. The app may write what was typed later before the entry of the prompt itself. Often it writes the enqueue
// without its words; then the oldest such one that this delivery can have taken is it, so that a later one still holds.
function waitedAt(es, i) {
  let taken = -1;
  for (let j = i - 1; j >= 0 && taken < 0 && es[j].type !== 'assistant' && (es[j].type !== 'user' || es[j].isMeta); j--) if (es[j].type === 'queue-operation' && es[j].operation === 'dequeue') taken = j;
  if (taken < 0) return null;
  const wordsOf = c => norm(stripReminders(textOf(c))), words = wordsOf(es[i].message && es[i].message.content);
  const gone = []; // what `remove` took out of the queue again: it says its words, and was no delivery of its own prompt
  let left = 1, silent = null; // left: deliveries whose enqueue was not met yet; behind the last one begins an earlier story
  for (let j = taken - 1; j >= 0; j--) {
    if (es[j].type !== 'queue-operation') continue;
    const said = wordsOf(es[j].content);
    if (es[j].operation === 'remove' && said) { gone.push(said); continue; }
    if (es[j].operation !== 'enqueue') { if (left <= 0) break; left++; continue; }
    const k = said ? gone.indexOf(said) : left > 0 ? -1 : gone.length - 1; // one without words was taken out, if a `remove` found no other
    if (k >= 0) { gone.splice(k, 1); continue; }
    left--;
    if (said === words) return j;
    if (!said) silent = j;
  }
  return silent;
}

// What entered the queue after the words of the prompt at entry i were typed, by the clock: the entry of the prompt says when
// that was. So a "stop" is found also when another delivery lies between it and the words. Their own enqueue is no such one.
function typedBehind(es, i) {
  const at = es[i].sentAtMs;
  if (!(at > 0)) return [];
  const wordsOf = c => norm(stripReminders(textOf(c))), words = wordsOf(es[i].message && es[i].message.content);
  const later = es.slice(0, i).filter(e => e.type === 'queue-operation' && e.operation === 'enqueue' && Date.parse(e.timestamp) >= at);
  const own = later.find(e => wordsOf(e.content) === words) || later.find(e => !wordsOf(e.content));
  return later.filter(e => e !== own);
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
  // What the person typed behind these words counts from the moment they were typed, not from the moment they were delivered.
  const own = waitedAt(es, i);
  let shown = i; while (shown > 0 && es[shown - 1].type !== 'assistant') shown--;
  // When they were typed: the entry says it itself; where it does not, the queue. Null: nobody says it.
  const typed = es[i].sentAtMs > 0 ? es[i].sentAtMs : own === null ? null : Date.parse(es[own].timestamp);
  const between = es.slice(own === null ? shown : own + 1, i).filter(e => e.type === 'queue-operation');
  return {entry: es[i], typed, held: heldBy(between, -1) || heldBy(typedBehind(es, i), -1) || heldBy(es, i), unreadable: es.slice(i + 1).includes(UNREADABLE), ...turnBefore(es, i)};
}

// The waiting changes whose questions were the last thing shown, in their order: {questions: [{text, changes}]} or
// {reason}. One question can stand for several changes: two of the same summary and another content.
const QUESTION = /\?(?=[\s"'`)\]*_~>|\u00bb\u201d\u2019]|$)/;
function lastShown(found, pending) {
  const waiting = new Map();
  for (const p of pending) waiting.set(questionOf(p), [...(waiting.get(questionOf(p)) || []), p]);
  const all = [...waiting.keys()].sort((a, b) => b.length - a.length); // the longest first: one may end like another
  const places = found.asks.length ? found.asks : found.texts.slice(-1), questions = [], rests = [];
  if (![...found.texts, ...found.asks].some(x => all.some(q => squeeze(x.text).includes(q)))) return {reason: 'no pending change was shown right before the approval'};
  for (const {text, time} of places) {
    let rest = squeeze(text);
    const here = [];
    for (let q; (q = all.find(x => rest === x || rest.endsWith(` ${x}`)));) { here.unshift({text: q, changes: waiting.get(q), time}); rest = rest.slice(0, -q.length).trim(); }
    if (!here.length) return {reason: 'the question of the change was not the last thing shown before the approval'};
    rests.push(rest);
    for (const x of here) if (!questions.some(y => y.text === x.text)) questions.push(x);
  }
  if (found.asks.length) rests.push(...found.texts.map(x => squeeze(x.text)));
  else rests.push(...found.texts.slice(0, -1).map(x => squeeze(x.text)));
  for (const r of rests) {
    const rest = questions.reduce((t, x) => t.split(x.text).join(' '), r), other = all.find(q => rest.includes(q));
    if (other) return {reason: `the question of another waiting change stands apart from the end of the message ("${other}")`};
    if (QUESTION.test(rest)) return {reason: `another question was shown with the change ("${rest.slice(Math.max(0, rest.search(QUESTION) - 80), rest.search(QUESTION) + 1).trim()}")`};
  }
  const old = questions.find(x => x.changes.length === 1 && !(x.time > Date.parse(x.changes[0].created)));
  if (old) return {reason: `the question "${old.text}" was shown before this proposal was made, or at a time that cannot be read`};
  // Words that waited in the queue may be older than the question they seem to answer.
  if (found.typed === null) return {reason: 'nothing says when the approval was typed, so it may be older than the question'};
  if (found.typed !== undefined && !questions.every(x => found.typed >= x.time)) return {reason: 'the words were typed before the question was shown'};
  return {questions};
}

const humanTyped = e => !!(e && e.origin && e.origin.kind === 'human' && e.turnOrigin === 'human' && !e.isMeta);

const TWINS = 'two waiting changes have this same summary and another content, so these words cannot say which one is meant; withdraw one of them';

// Which changes words without a code stand for: {targets, left: [{p, reason}]}, or {reason, again} with nothing taken;
// again: the changes whose questions are to be shown once more.
function shownTargets(found, all, pending) {
  const {questions, reason} = lastShown(found, pending);
  if (reason) return {reason};
  const changes = questions.flatMap(x => x.changes);
  if (!all && questions.length > 1) return {reason: 'several changes shown, and one approval word does not say which is meant', again: changes};
  const one = questions.filter(x => x.changes.length === 1).map(x => x.changes[0]), twins = changes.filter(p => !one.includes(p));
  if (!one.length) return {reason: `${TWINS}: ${twins[0].summary}`, again: twins.slice(0, 1)};
  return {targets: one, left: twins.map(p => ({p, reason: TWINS}))};
}

// One settlement at a time in a garden: calls side by side would write the config over each other. A lock whose process
// is gone, or older than any hook may run, counts for nothing.
function alone(root, work) {
  const file = path.join(dirs(root).hooks, 'settling.lock');
  for (let k = 0; ; k++) {
    try { fs.writeFileSync(file, String(process.pid), {flag: 'wx'}); break; } catch (e) {
      if (!['EEXIST', 'EPERM', 'EBUSY', 'EACCES'].includes(e.code) || k >= 60) return false; // the next call settles it
      try {
        const pid = Number(fs.readFileSync(file, 'utf8')), age = Date.now() - fs.statSync(file).mtimeMs;
        let lives = age < 1000; // its number may not be written yet
        if (pid) try { process.kill(pid, 0); lives = true; } catch (x) { lives = x.code === 'EPERM'; }
        if (!lives || age > 120000) { fs.unlinkSync(file); continue; }
      } catch { /* just released */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  try { work(); } finally { try { fs.unlinkSync(file); } catch { /* taken over */ } }
  return true;
}

// ---- Settlement. Returns the outcomes it recorded, one for each change: [{kind, prompt, reason, summary?, code?}].
const sameOutcome = (r, prompt, code) => (r.kind === 'approved' || r.kind === 'rejected') && r.prompt === prompt && (r.code || null) === code;
// The candidates of this session that still wait for an outcome, each with the changes taken for it.
function openCandidates(recs, session) {
  return recs.filter(r => r.kind === 'candidate' && r.session === session).map(c => {
    const taken = recs.find(r => r.kind === 'taken' && r.prompt === c.prompt);
    return {c, taken: taken && taken.changes, left: taken ? taken.changes.filter(x => !recs.some(r => sameOutcome(r, c.prompt, x.code))) : null};
  }).filter(({c, left}) => left ? left.length : !recs.some(r => (r.kind === 'approved' || r.kind === 'rejected') && r.prompt === c.prompt));
}

function settle(input, root, {now = new Date(), env = process.env} = {}) {
  const out = [];
  const session = input.session_id, transcript = input.transcript_path;
  if (!session || !transcript || !openCandidates(records(root), session).length) return out;
  alone(root, () => { for (const one of openCandidates(records(root), session)) settleOne(one, {root, session, transcript, now, env, out}); });
  for (const r of out) if (r.kind === 'rejected') appendEvent(root, {time: now.toISOString(), hook: HOOK, session, decision: 'rejected', reason: r.reason, prompt: r.prompt, ...(r.code ? {code: r.code} : {})});
  return out;
}

function settleOne({c, left}, {root, session, transcript, now, env, out}) {
  const finish = (kind, reason, extra = {}) => { const r = {kind, time: now.toISOString(), session, prompt: c.prompt, reason, ...extra}; record(root, r); out.push(r); };
  const refuse = (change, reason, extra = {}) => finish('rejected', reason, {code: change.code, summary: change.summary, ...extra});
  const late = now.getTime() - Date.parse(c.time) > SETTLE_MINUTES * 60000;
  const look = () => { try { return fs.existsSync(transcript) ? promptInTranscript(transcript, c.promptId === undefined ? c.prompt : c.promptId, {text: c.text, after: c.time}) : null; } catch { return null; } };
  if (c.transcript !== transcript) return finish('rejected', 'recorded for another transcript');
  const found = look();
  if (!found) { if (late) for (const x of left || [null]) x ? refuse(x, 'prompt not in the transcript') : finish('rejected', 'prompt not in the transcript'); return; }
  const {entry} = found;
  if (!humanTyped(entry)) return finish('rejected', `not typed by the person (origin ${(entry.origin && entry.origin.kind) || 'none'}, turn ${entry.turnOrigin || 'none'})`);
  const said = approvalIn(stripReminders(textOf(entry.message && entry.message.content)));
  if (!said) return finish('rejected', 'the recorded prompt is not an approval word');
  if (!left) {
    // First: which changes these words stand for. Written down before one is applied, and never looked up again.
    const pending = readPending(root, now);
    let targets, twins = [];
    if (said.code) {
      const p = pending.find(x => x.code === said.code);
      if (!p) { const g = gone(root, said.code, now); return finish('rejected', g.reason, {code: said.code, gone: g.kind}); }
      targets = [p];
    } else {
      const t = shownTargets(found, said.all, pending);
      if (!t.targets) return finish('rejected', t.reason);
      ({targets, left: twins} = t);
    }
    left = targets.map(({code, hash, created, summary}) => ({code, hash, created, summary}));
    record(root, {kind: 'taken', time: now.toISOString(), session, prompt: c.prompt, changes: left});
    for (const {p, reason} of twins) refuse(p, reason);
  }
  const at = found.typed ?? Date.parse(entry.timestamp || c.time);
  for (const change of left) {
    const seen = look(); // anew before each change: the person may have written meanwhile
    if (seen && seen.held) { refuse(change, seen.held, {held: true}); continue; }
    if (!seen || seen.unreadable) { if (!late) return; refuse(change, 'a line of the chat behind the approval cannot be read'); continue; }
    const p = readPending(root, now).find(x => x.code === change.code && x.hash === change.hash && x.created === change.created);
    if (!p) { const g = gone(root, change.code, now); refuse(change, g.reason.replace(`#${change.code}`, 'the change'), {gone: g.kind}); continue; }
    if (!(at >= Date.parse(p.created) && at <= Date.parse(p.expires))) { refuse(change, "approval outside the change's window"); continue; }
    try {
      const cfgFile = path.join(dirs(root).hooks, 'config.json');
      // A config that cannot be read stays as it is, and the change goes on waiting. After a stop right behind the
      // writing, the same change once more leaves the config as it is.
      const cfg = readConfig(cfgFile), after = applyChange(cfg, p.change, now);
      if (p.place && sorted(after) !== sorted(cfg) && placeOf(cfg, p.change, after) !== p.place) {
        // Another state than the one shown: the same change is laid down anew, and only a yes to its new question counts.
        withdraw(root, p.code, now);
        const again = propose(root, p.change, {now, proposer: p.proposer});
        refuse(change, 'what it changes was changed since it was proposed', {next: again.code}); continue;
      }
      writeConfig(cfgFile, after);
    } catch (e) { refuse(change, `could not apply it: ${e.message}`); continue; }
    finish('approved', p.summary, {code: p.code, hash: p.hash, created: p.created, change: p.change, explicit: !!said.code, host: env.CLAUDE_CODE_HOST_SESSION_ID || null});
    try { fs.unlinkSync(path.join(dirs(root).pending, `${p.code}.json`)); } catch { /* readPending passes over it */ }
    appendEvent(root, {time: now.toISOString(), hook: HOOK, session, decision: 'approved', reason: p.summary, code: p.code, change: p.change});
  }
}

// What the assistant does about an approval that was not taken. It names no code: the person sees only the question.
const REPROPOSE = 'The change was not applied. Propose the same change again now; it gets a new code (the old one never approves it). Then, in this same turn, tell the person it expired and ask again with its question as the last thing in your message.';
function howTo(pending, why = null) {
  if (why === 'expired') return REPROPOSE;
  const questions = [...new Set(pending.map(questionOf))];
  if (!questions.length) return 'No hook change is waiting now; the assistant that wants one must propose it again.';
  return `To ask again, put ${questions.length > 1 ? 'these questions, each as a paragraph of its own,' : 'this question'} word for word at the very end of your message, not in the wrap-up box, with no other question in the message: ${questions.map(q => `"${q}"`).join(' ')}`
    + `${questions.length > 1 ? ' Before them write this sentence: "Say yes to all, or name one." If the person names one, show that question alone.' : ''}`;
}

// What this session showed right before the prompt (the host writes the prompt after this hook;
// if it is there already, the turn before it). Null when the transcript cannot be read.
function shownBefore(input, text) {
  try {
    const es = fs.existsSync(input.transcript_path || '') ? transcriptTail(input.transcript_path) : [];
    let i = es.length;
    for (let j = es.length - 1; j >= 0; j--) {
      const e = es[j];
      if (e.type !== 'user' || isToolResult(e) || e.isMeta) continue;
      if (input.prompt_id ? e.promptId === input.prompt_id : norm(stripReminders(textOf(e.message && e.message.content))) === norm(text)) i = j;
      break;
    }
    return turnBefore(es, i);
  } catch { return null; }
}
const showsPending = (found, pending) => !found || pending.some(p => [...found.texts, ...found.asks].some(x => squeeze(x.text).includes(squeeze(p.summary))));

// UserPromptSubmit: take an approval as a candidate, or say at once why a prompt that looks like one is not taken. No
// earlier approval is settled here: this new message may be the person's "stop", and the transcript does not hold it yet.
function onPrompt(input, root, now = new Date()) {
  const settled = [];
  const text = stripReminders(input.prompt);
  const m = approvalIn(text);
  const pending = readPending(root, now);
  const looks = text.length <= 80 && !!(m || LOOKS.test(text)) && !!(pending.length || (m && m.code) || /#[0-9a-f]{4}\b/i.test(text));
  const skip = (reason, {why = null, quiet = false, again = pending} = {}) => {
    if (!looks) return {settled, candidate: null, notice: null};
    try { record(root, {kind: 'not-taken', time: now.toISOString(), session: input.session_id || null, prompt: input.prompt_id || null, reason, ...(why ? {gone: why} : {}), ...(quiet ? {quiet} : {})}); } catch { /* the event log still has it */ }
    return {settled, candidate: null, notice: quiet ? null : {reason, howTo: howTo(again, why), why}};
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
  const {code, all} = m;
  if (!pending.length && !code) return skip('no hook change is waiting');
  if (code && !pending.some(p => p.code === code)) { const g = gone(root, code, now); return skip(g.reason, {why: g.kind}); }
  const key = input.prompt_id || `${input.session_id}:${now.toISOString()}`;
  if (input.prompt_id && records(root).some(r => r.prompt === input.prompt_id)) return {settled, candidate: null, notice: null}; // a prompt id counts once
  // Without a code: what this session showed right before it is in the transcript already.
  let targets = pending.filter(p => p.code === code);
  if (!code) {
    const found = shownBefore(input, text), t = found ? shownTargets(found, all, pending) : {targets: []};
    if (!t.targets) return skip(t.reason, t.again ? {again: t.again} : {});
    targets = t.targets;
  }
  const c = {kind: 'candidate', time: now.toISOString(), session: input.session_id, prompt: key, promptId: input.prompt_id || null,
    text: input.prompt_id ? null : norm(text), transcript: input.transcript_path || null, code, ...(all ? {all} : {})};
  record(root, c);
  return {settled, candidate: c, notice: null, taken: targets.map(p => p.summary)};
}

// Stop: settle, then make sure the person hears every outcome of their approvals once.
function onStop(input, root, now = new Date()) {
  const settled = settle(input, root, {now});
  const recs = records(root);
  // For each change by itself; a record from before that, without a code field, stands for the whole prompt.
  const told = recs.filter(r => r.kind === 'told');
  const news = recs.filter(r => (r.kind === 'approved' || r.kind === 'rejected') && r.session === input.session_id && !told.some(t => t.prompt === r.prompt && (t.code === undefined || t.code === (r.code || null))));
  if (!news.length || input.stop_hook_active) return {settled, tell: null};
  for (const r of news) record(root, {kind: 'told', time: now.toISOString(), session: input.session_id, prompt: r.prompt, code: r.code || null});
  const pending = readPending(root, now);
  const lines = news.map(r => r.kind === 'approved' ? `Applied: ${r.reason}.` : `Not applied: ${r.reason}${r.summary ? ` (${r.summary})` : ''}.`);
  const again = pending.filter(p => news.some(r => r.kind === 'rejected' && (r.code === p.code || r.next === p.code)));
  const expired = news.some(r => r.gone === 'expired');
  return {settled, tell: `Hook config approval: ${lines.join(' ')} ${news.some(r => r.kind === 'rejected') ? howTo(again.length ? again : pending, expired ? 'expired' : null) : ''} ${expired ? '' : 'Tell the person this now, in one or two sentences.'}`.replace(/\s+/g, ' ').trim()};
}

function main() {
  run(HOOK, input => {
    const root = projectRoot();
    logTimeouts('host', input); // here because this hook runs at every prompt and Stop
    if (input.hook_event_name === 'UserPromptSubmit') {
      const r = onPrompt(input, root);
      if (r.candidate) addContext('UserPromptSubmit', `Possible approval of hook change${r.taken.length > 1 ? 's' : ''}${r.taken.length ? `: ${r.taken.map(x => `"${x}"`).join(', ')}` : ''}. Say in this turn, by these words and without a code, what the approval was taken for. The hooks check that the person typed it and apply it at the end of this turn, or before the next guarded call; anything the person writes until then holds it. Then they tell you the outcome.`);
      if (r.notice) {
        log(HOOK, input, 'not-taken', r.notice.reason, {prompt: input.prompt_id || null, promptId: input.prompt_id ? 'present' : 'missing'});
        addContext('UserPromptSubmit', r.notice.why === 'expired'
          ? `This message approves a hook config change that is no longer waiting: ${r.notice.reason}. ${r.notice.howTo}`
          : `This message looks like an approval of a hook config change, but it was not taken: ${r.notice.reason}. ${r.notice.howTo} If the person meant to approve a hook change, tell them this at once, in one sentence.`);
      }
      return;
    }
    const r = onStop(input, root);
    // The open questions, when the person asked for them in this turn (owner-ask-gate). Its error never touches an approval.
    let list = null;
    try { list = delegateOf(input) ? null : require('./owner-ask-gate.cjs').listFor(input, config()); } catch (e) { log('owner-ask-gate', input, 'error-open', `list: ${e.message}`); }
    if (list) log('owner-ask-gate', input, 'inject', `list of ${list.count} open questions`, {event: input.hook_event_name});
    const tell = [r.tell, list && list.text].filter(Boolean).join('\n\n');
    if (tell) process.stdout.write(JSON.stringify({decision: 'block', reason: tell}));
  });
}
// First the functions, then the run: owner-ask-gate asks for them while main runs.
module.exports = {main, APPROVAL, APPROVE_ALL, PENDING_MINUTES, propose, withdraw, gone, usedCodes, textOf, isToolResult, readPending, settle, onPrompt, onStop, records, promptInTranscript, humanTyped, stripReminders};

if (require.main === module) main();
