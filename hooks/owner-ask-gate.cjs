#!/usr/bin/env node
'use strict';
// Hook - Owner-ask gate (PreToolUse). The top assistant asks the person only what only the person can
// settle, and asks it once. A refusal removes the question and never stops the work. A question passes
// when all of these hold:
//   1. It does not offer the assistant's own work (add, fix, build, implement, improve, check, update)
//      as "yes or later" or "now or later" while naming nothing the person holds. This is checked when
//      the labels of 2 are missing or the case is a decision; the other four cases say what is held.
//   2. It names its case and shows the search, with these labels in the question, or in the wrap-up's
//      recap (English or Russian labels):
//        Case: decision | fact | act | effect | protection
//        Step: <id of the parked step>   Looked: <where, and what was found>
//        Recommend: <what>               Without an answer: <what happens>
//      Words such as merge, run, release or "which" do not let a question through. The fixed question
//      of a proposed hook change (owner-approval) has its case and code already and needs no labels.
//   3. It is not open already. In one chat the same step is the same question. In another chat the same
//      step counts together with similar wording (words reordered or partly replaced, no model). With
//      another step only the same text counts, apart from stop words. Different numbers always differ.
// Passed questions go to .cadence/hooks/asks.jsonl (config-guard protects it). Whether one was answered
// is read from the asking chat's transcript: a dialog answer or a reply that is one of its labels
// closes it. Any other reply the person typed there frees the step for a different question, but never
// the same one: it stays parked and is listed on request. A hook change that waits may show its exact
// question again in the chat that asked it, when the person's latest message has its code but did not
// count as approval. When the person's own typed message asks what is waiting, open questions may be
// repeated in that turn. Two texts with different steps and different words are not recognised as one;
// nor is a question in plain text, which no tool call carries.
// Delegates are left to parent-channel. Patterns cover English and Russian.
// Config (.cadence/hooks/config.json, optional), waivers with expires and reason (config-rules.cjs):
// ownerAskGate.off {expires, reason} disables the gate until it expires; ownerAskGate.ownerHeld
// [{pattern, expires, reason}] adds regular-expression sources that mark an owner-held item.
const fs = require('node:fs');
const path = require('node:path');
const {run, delegateOf, deny, log, config, hooksDir} = require('./hook-lib.cjs');
const {textOf, isToolResult, humanTyped, stripReminders, readPending} = require('./owner-approval.cjs');
const {switchOn, patterns} = require('./config-rules.cjs');
const HOOK = 'owner-ask-gate';

// The assistant's own work: these verbs, in a form that offers the work (not a past tense, a noun,
// a name in title case, or a form addressed to the person, such as "can you add" or its Russian second-person form).
const EN_WORK = /\b(add|adding|fix|fixing|build|building|implement|implementing|improve|improving|check|checking|update|updating)\b/giu;
const RU_WORK = /(?<![\p{L}])(\u0434\u043e\u0431\u0430\u0432|\u0438\u0441\u043f\u0440\u0430\u0432|\u043f\u043e\u0447\u0438\u043d|\u0441\u0434\u0435\u043b\u0430|\u0434\u043e\u0434\u0435\u043b\u0430|\u043f\u0440\u043e\u0432\u0435\u0440|\u043e\u0431\u043d\u043e\u0432)\p{L}*/giu;
const RU_NOUN = /^(\u0434\u043e\u0431\u0430\u0432\u043a|\u043f\u0440\u043e\u0432\u0435\u0440\u043a|\u043e\u0431\u043d\u043e\u0432\u043b\u0435\u043d\u0438|\u0438\u0441\u043f\u0440\u0430\u0432\u043b\u0435\u043d\u0438|\u043f\u043e\u0447\u0438\u043d\u043a|\u0434\u043e\u0434\u0435\u043b\u043a)/u;
const RU_PERSON = /(\u0438\u0448\u044c|\u0435\u0448\u044c|\u0438\u0442\u0435|\u0435\u0442\u0435|\u0451\u0442\u0435|\u044c\u0442\u0435|\u0439\u0442\u0435|\u0438\u043b|\u0438\u043b\u0430|\u0438\u043b\u0438|\u0438\u043b\u043e|\u0430\u043b|\u0430\u043b\u0430|\u0430\u043b\u0438|\u0435\u043b|\u0435\u043b\u0430|\u0435\u043b\u0438|\u044f\u043b|\u044f\u043b\u0430|\u044f\u043b\u0438)$/u;
const RU_FIRST = /[\u044e\u0443]$/u;
const SENTENCE_START = /(^|[.?!:;\n]\s*|["'(\[]\s*)$/u;
const TO_PERSON = /\byou(\s+\w+)?\s+$/iu;

// The first verb that offers the assistant's own work, or null. isLabel: an answer label, the
// person's own words.
function ownWork(text, isLabel) {
  for (const m of text.matchAll(EN_WORK)) {
    const before = text.slice(0, m.index);
    const cap = m[0][0] !== m[0][0].toLowerCase();
    if (cap && !SENTENCE_START.test(before)) continue;
    if (TO_PERSON.test(before)) continue;
    return m[0];
  }
  for (const m of text.matchAll(RU_WORK)) {
    const w = m[0].toLowerCase();
    if (RU_NOUN.test(w) || RU_PERSON.test(w) || (isLabel && RU_FIRST.test(w))) continue;
    return m[0];
  }
  return null;
}

// Items only the person holds.
const OWNER_HELD = new RegExp([
  // credentials and second factors
  String.raw`\b(passwords?|passphrase|tokens?|api keys?|credentials?|secrets?|2fa|two-factor|security key|passkey|one-time code|otp|verification code)\b`,
  String.raw`(\u043f\u0430\u0440\u043e\u043b\u044c|\u043f\u0430\u0440\u043e\u043b[\u044f\u0435\u0438]|\u0442\u043e\u043a\u0435\u043d|\u043a\u043b\u044e\u0447 api|2fa|\u0434\u0432\u0443\u0445\u0444\u0430\u043a\u0442\u043e\u0440|\u043a\u043b\u044e\u0447 \u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d\u043e\u0441\u0442\u0438|\u043a\u043e\u0434 \u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0435\u043d\u0438\u044f|\u043e\u0434\u043d\u043e\u0440\u0430\u0437\u043e\u0432\p{L}* \u043a\u043e\u0434)`,
  // sign-in
  String.raw`\b(sign(ed)?[ -]?in|log(ged)?[ -]?in|login)\b`,
  String.raw`(^|[^\p{L}])(\u0432\u0445\u043e\u0434[\u0430\u0443\u0435]?|\u0432\u043e\u0439\u0442\p{L}*|\u0432\u043e\u0439\u0434\p{L}*|\u0432\u043e\u0448\u043b\p{L}*|\u0437\u0430\u043b\u043e\u0433\u0438\u043d\p{L}*)([^\p{L}]|$)`,
  // payment
  String.raw`\b(pay|pays|paid|paying|payment|purchase|billing|invoice|subscription|charge)\b`,
  String.raw`(\u043e\u043f\u043b\u0430\u0442\p{L}*|\u043f\u043b\u0430\u0442[\u0435\u0451]\u0436\p{L}*|\u043f\u043b\u0430\u0442\u0438\u043c|\u0437\u0430\u043f\u043b\u0430\u0442\p{L}*|\u043f\u043e\u043a\u0443\u043f\u043a\p{L}*|\u043f\u043e\u0434\u043f\u0438\u0441\u043a\p{L}*)`,
  // go-aheads the host enforces (an ask that starts a run is one)
  String.raw`^\s*((should|shall|can|may) (i|we) )?(start|run|launch|kick off|resume)\b|^\s*(\u0437\u0430\u043f\u0443\u0441\u043a\u0430|\u0437\u0430\u043f\u0443\u0441\u0442\u0438|\u0437\u0430\u043f\u0443\u0441\u0442\u0438\u0442\u044c|\u0441\u0442\u0430\u0440\u0442\u0443\u0435\u043c|\u043d\u0430\u0447\u0438\u043d\u0430|\u043d\u0430\u0447\u043d|\u043f\u0440\u043e\u0434\u043e\u043b\u0436)`,
  String.raw`\bactivat\w*|\u0430\u043a\u0442\u0438\u0432\u0438\u0440\p{L}*`,
  String.raw`\b(release|releases|publish\w*|merge|merges|merging|deploy\w*|go-ahead|go public)\b`,
  String.raw`(\u0440\u0435\u043b\u0438\u0437\p{L}*|\u0432\u044b\u043f\u0443\u0441\u0442\p{L}*|\u043e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\p{L}*|\u043f\u0443\u0431\u043b\u0438\u043a\u0430\u0446\p{L}*|\u0441\u043c\u0435\u0440\u0434\u0436\p{L}*|\u043c\u0435\u0440\u0434\u0436\p{L}*|\u0437\u0430\u0434\u0435\u043f\u043b\u043e\u0439\p{L}*|\u0434\u0435\u043f\u043b\u043e\u0439\p{L}*)`,
  // account and access settings
  String.raw`\b(grant|give|revoke|remove|invite)\b[^.?!]{0,60}\b(access|permissions?|collaborators?|role)\b`,
  String.raw`\b(read|write|admin) access\b|\b(account|your settings|github settings|npm settings|visibility)\b`,
  String.raw`(\u0432\u044b\u0434\u0430\p{L}*|\u0434\u0430\u0442\u044c|\u0434\u0430\u0439|\u043e\u0442\u043a\u0440\p{L}*|\u043e\u0442\u043e\u0437\u0432\p{L}*|\u043f\u0440\u0435\u0434\u043e\u0441\u0442\u0430\u0432\p{L}*|\u0443\u0431\u0440\u0430\p{L}*)[^.?!]{0,60}(\u0434\u043e\u0441\u0442\u0443\u043f|\u043f\u0440\u0430\u0432)`,
  String.raw`\u0434\u043e\u0441\u0442\u0443\u043f\p{L}* \u043d\u0430 (\u0447\u0442\u0435\u043d\u0438\u0435|\u0437\u0430\u043f\u0438\u0441\u044c)|\u0430\u043a\u043a\u0430\u0443\u043d\u0442\p{L}*|\u0443\u0447[\u0435\u0451]\u0442\u043d\p{L}* \u0437\u0430\u043f\u0438\u0441\p{L}*|\u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\p{L}* (\u043f\u0440\u043e\u0444\u0438\u043b|\u0430\u043a\u043a\u0430\u0443\u043d\u0442)`,
  // private facts
  String.raw`\byour (address|phone|birthday|date of birth|passport|bank|tax|children)\b`,
  String.raw`(\u0432\u0430\u0448\p{L}* (\u0430\u0434\u0440\u0435\u0441|\u0442\u0435\u043b\u0435\u0444\u043e\u043d|\u043f\u0430\u0441\u043f\u043e\u0440\u0442|\u0431\u0430\u043d\u043a)|(^|[^\p{L}])\u0434\u0435\u0442(\u0438|\u0435\u0439|\u044f\u043c)(?![\p{L}])|\u043d\u0430\u043b\u043e\u0433\p{L}*)`,
].join('|'), 'iu');

// A product decision passes unless the ask is a now-or-later offer.
const DECISION = /\b(decide|decision|prefer|which (option|approach|design|way))\b|(\u0440\u0435\u0448\u0435\u043d\u0438\p{L}*|\u0440\u0435\u0448\u0438\u0442\u044c|\u0432\u044b\u0431\u0440\u0430\u0442\u044c|\u043f\u0440\u0435\u0434\u043f\u043e\u0447\p{L}*)/iu;
// Answers that accept or put off the offer, and the now-or-later framing.
const DEFER = /^\s*((no|nope|\u043d\u0435\u0442)\s*[.!]?\s*$|later|not now|not yet|skip|wait|after|leave it|i'?ll do it|myself|\u043f\u043e\u0437\u0436\u0435|\u043f\u043e\u0442\u043e\u043c|\u043d\u0435 \u0441\u0435\u0439\u0447\u0430\u0441|\u043f\u043e\u043a\u0430 \u043d\u0435\u0442|\u043f\u043e\u043a\u0430 \u043d\u0435|\u043d\u0435 \u043d\u0443\u0436\u043d\u043e|\u043d\u0435 \u043d\u0430\u0434\u043e|\u043f\u043e\u0441\u043b\u0435|\u0441\u043d\u0430\u0447\u0430\u043b\u0430 \u043e\u0431\u0441\u0443\u0434\u0438\u043c|\u0441\u0434\u0435\u043b\u0430\u044e \u0441\u0430\u043c|\u0441\u0430\u043c)(?![\p{L}])/iu;
const ACCEPT = /^\s*(yes|yep|ok|okay|go ahead|do it|\u0434\u0430|\u0434\u0430\u0432\u0430\u0439|\u043e\u043a|\u0434\u0435\u043b\u0430\u0439|\u0441\u0434\u0435\u043b\u0430\u0439)(?![\p{L}])/iu;
const OFFER_START = /^\s*((should|shall|can|may) (i|we)\b|(do you )?want me to\b|\u043c\u043d\u0435 |\u0434\u0430\u0432\u0430\u0439(\u0442\u0435)? |\u043c\u043e(\u0436\u043d\u043e|\u0433\u0443) (\u044f )?)/iu;
const NOW_OR_LATER = /\b(now|today)\b[\s\S]{0,80}\b(later|tomorrow|after)\b|(\u0441\u0435\u0439\u0447\u0430\u0441|\u0441\u0440\u0430\u0437\u0443)[\s\S]{0,80}(\u043f\u043e\u0437\u0436\u0435|\u043f\u043e\u0442\u043e\u043c|\u043f\u043e\u0441\u043b\u0435)/iu;

const CHECKLIST = 'Before asking: 1) name what only the person holds (credentials, a second factor or sign-in, a payment, ' +
  'a go-ahead the host enforces for release, run, publish or merge, an account or access setting, a product decision with no ' +
  'recorded rule, private facts); if there is none, do the work and report it. 2) If consent is really needed, investigate ' +
  'first and ask one yes/no question with the evidence. 3) If a reversible path exists, take it.';

const labelOf = o => typeof o === 'string' ? o : (o && (o.label || o.action)) || '';

// One question with its answer labels -> {verb} when it offers the assistant's own work, else null.
function judge(question, labels, extraOwner = []) {
  const text = [question, ...labels].join('\n');
  const verb = ownWork(question, false) || labels.map(l => ownWork(l, true)).find(Boolean);
  if (!verb) return null;
  if (OWNER_HELD.test(text) || extraOwner.some(r => r.test(text))) return null;
  const nowOrLater = NOW_OR_LATER.test(text);
  if (!nowOrLater && DECISION.test(text)) return null;
  const defer = labels.some(l => DEFER.test(l));
  const accept = labels.some(l => ACCEPT.test(l));
  // Two or more real alternatives, none of them "later" or "no": a choice for the person.
  if (!nowOrLater && !defer && labels.length >= 2 && !labels.every(l => ACCEPT.test(l))) return null;
  if (!nowOrLater && !defer && !accept && labels.length === 1) return null;
  // With no answer labels, only a question that opens as an offer counts.
  if (!nowOrLater && labels.length === 0 && !OFFER_START.test(question) && !question.trimStart().toLowerCase().startsWith(verb.toLowerCase())) return null;
  return {verb};
}

// ---- The case and the search.
const CASES = {decision: 'decision|\u0440\u0435\u0448\u0435\u043d\u0438\u0435', fact: 'fact|\u0444\u0430\u043a\u0442', act: 'act|\u0434\u0435\u0439\u0441\u0442\u0432\u0438\u0435', effect: 'effect|\u043f\u043e\u0441\u043b\u0435\u0434\u0441\u0442\u0432\u0438\u0435', protection: 'protection|\u0437\u0430\u0449\u0438\u0442\u0430'};
const LABELS = {case: 'Case|\u0421\u043b\u0443\u0447\u0430\u0439', step: 'Step|\u0428\u0430\u0433', looked: 'Looked|\u0418\u0441\u043a\u0430\u043b\u0430?', recommend: 'Recommend|\u0421\u043e\u0432\u0435\u0442\u0443\u044e', without: 'Without an answer|\u0411\u0435\u0437 \u043e\u0442\u0432\u0435\u0442\u0430'};
const NAMES = {case: 'Case', step: 'Step', looked: 'Looked', recommend: 'Recommend', without: 'Without an answer'};
const ANY_LABEL = new RegExp(`(?<![\\p{L}])(${Object.values(LABELS).join('|')})\\s*:\\s*`, 'giu');
const EMPTY = /^(none|no|nowhere|nothing|n\/a|-+|\u043d\u0435\u0442|\u043d\u0438\u0433\u0434\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)?[\s.]*$/iu;
const HOW = 'Case: decision, fact, act, effect or protection. Step: <id>. Looked: <where>. Recommend: <what>. Without an answer: <what happens>.';

// Labelled fields of a text, and the text before the first label.
function fieldsOf(text) {
  const found = [...String(text).matchAll(ANY_LABEL)], out = {text: String(text).slice(0, found.length ? found[0].index : undefined).trim()};
  found.forEach((m, n) => {
    const key = Object.keys(LABELS).find(k => new RegExp(`^(${LABELS[k]})$`, 'iu').test(m[1]));
    const value = String(text).slice(m.index + m[0].length, n + 1 < found.length ? found[n + 1].index : undefined).split('\n')[0].trim();
    if (key && !out[key]) out[key] = value;
  });
  return out;
}
const caseOf = v => Object.keys(CASES).find(k => new RegExp(`^(${CASES[k]})(?![\\p{L}])`, 'iu').test(v || ''));
const stepOf = v => ((/^[\p{L}\d][\p{L}\d._\/#-]*/u.exec(v || '') || [''])[0]).replace(/[._\/#-]+$/, '').toLowerCase();
const missing = f => Object.keys(LABELS).filter(k => k === 'case' ? !caseOf(f.case) : k === 'step' ? stepOf(f.step).length < 2 : !f[k] || EMPTY.test(f[k]) || (f[k].match(/[\p{L}\d]/gu) || []).length < 3);

// ---- The same question, without a model: the share of common word beginnings.
const STOP = new Set('the and for you your should shall can may will would want this that with which what when from now how are does did have has \u0438\u043b\u0438 \u0434\u043b\u044f \u0447\u0442\u043e \u044d\u0442\u043e \u043a\u0430\u043a \u0442\u0430\u043a \u043f\u0440\u0438 \u043c\u043d\u0435 \u043d\u0430\u043c \u0432\u0430\u043c \u0432\u0430\u0441 \u043d\u0430\u0441 \u0435\u0433\u043e \u043e\u043d\u0430 \u043e\u043d\u0438 \u0447\u0442\u043e\u0431\u044b \u0435\u0441\u043b\u0438 \u0443\u0436\u0435 \u0435\u0449\u0451 \u0435\u0449\u0435'.split(' '));
const words = t => new Set((String(t).toLowerCase().match(/[\p{L}\d]+/gu) || []).filter(w => w.length > 2 && !STOP.has(w)).map(w => w.slice(0, 5)));
const flat = t => String(t || '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
// The same text apart from stop words, word order and an English ending. A single capital inside the
// text is a name (option A), not an article.
const SMALL = new Set('a an is it its to of in on at be do me my we us i by as \u0438 \u0432 \u043d\u0430 \u0441 \u043a \u043e \u0443 \u044f \u043c\u044b \u0442\u044b \u0432\u044b \u0430 \u043f\u043e'.split(' '));
const core = t => [...new Set((String(t).match(/[\p{L}\d]+/gu) || []).filter((w, n) => (n && /^\p{Lu}$/u.test(w)) || !(STOP.has(w.toLowerCase()) || SMALL.has(w.toLowerCase()))).map(w => w.toLowerCase().replace(/(?<=[a-z]{3})(?:ing|ed|es|e|s)$/, '')))].sort().join(' ');
const nums = t => [...new Set(String(t).match(/\d+(?:[.-]\d+)*/g) || [])].sort().join(' ');
const sameText = (a, b) => flat(a) === flat(b) || (!!core(a) && core(a) === core(b) && nums(a) === nums(b));
function similar(a, b) {
  if (flat(a) === flat(b)) return true;
  if (nums(a) && nums(b) && nums(a) !== nums(b)) return false; // another issue, version or date
  const x = words(a), y = words(b), both = [...x].filter(w => y.has(w)).length;
  return both >= 3 && both / (x.size + y.size - both) >= 0.6;
}

// ---- Open questions: one line each in .cadence/hooks/asks.jsonl.
const KEEP_OPEN = 30; // days
const asksFile = () => path.join(hooksDir(), 'asks.jsonl');
// Whole lines of a file from a byte offset on, at most the last max bytes.
function linesFrom(file, offset, max) {
  let fd;
  try { fd = fs.openSync(file, 'r'); } catch { return []; }
  try {
    const size = fs.fstatSync(fd).size, from = offset <= size ? offset : 0, start = Math.max(from, size - max);
    const buf = Buffer.alloc(size - start);
    const n = fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8', 0, n).split('\n');
    if (start > from) lines.shift();
    return lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(l => l && typeof l === 'object');
  } finally { fs.closeSync(fd); }
}
const sizeOf = f => { try { return fs.statSync(f).size; } catch { return 0; } };
const recorded = now => linesFrom(asksFile(), 0, 1024 * 1024).filter(r => r.text && now.getTime() - Date.parse(r.at) < KEEP_OPEN * 86400000);

// What the person typed in these entries, also while the assistant was working.
function typed(e) {
  const a = e.type === 'attachment' && e.attachment;
  if (a) return a.type === 'queued_command' && a.commandMode === 'prompt' && a.origin && a.origin.kind === 'human' && a.humanTurn !== false ? stripReminders(textOf(a.prompt)) : null;
  return e.type === 'user' && !e.isSidechain && !e.isCompactSummary && !isToolResult(e) && humanTyped(e) ? stripReminders(textOf(e.message && e.message.content)) : null;
}

// open | replied (something else was typed there) | answered | void (the call never reached the person).
function stateOf(r) {
  let state = 'open';
  for (const e of r.transcript ? linesFrom(r.transcript, r.offset || 0, 24 * 1024 * 1024) : []) {
    if (Date.parse(e.timestamp || '') < Date.parse(r.at) - 5000) continue;
    if (e.type === 'user' && isToolResult(e)) for (const b of e.message.content) if (b && b.type === 'tool_result' && b.tool_use_id === r.id) {
      if (b.is_error) { if (!/user (doesn.t want|rejected|declined)/i.test(textOf(b.content))) return 'void'; state = 'replied'; } else if (r.dialog) return 'answered';
    }
    const t = typed(e);
    if (!t || /^<(command-|local-command)/.test(t)) continue;
    if ((r.labels || []).some(l => flat(l) === flat(t))) return 'answered';
    if (!/\?\s*$/.test(t)) state = 'replied';
  }
  return state;
}

// The open question this one repeats, or null. here: was it asked in this chat?
function repeatOf(q, now, here) {
  for (const r of recorded(now).reverse()) {
    const step = !!q.step && q.step === r.step, same = step ? similar(q.text, r.text) : sameText(q.text, r.text);
    if (!same && !(step && here(r))) continue;
    const state = stateOf(r);
    if (state === 'open' || (state === 'replied' && same)) return {...r, state, here: here(r)};
  }
  return null;
}

// Did the person's own message that started this turn (or was typed during it) ask what is waiting?
const WAITING = /\b(what|which|anything|any|list|show)\b[^.?!\n]{0,60}\b(waiting|awaiting|pending|unanswered|open questions?|questions? (are |is )?open|(need|want)(ed)? from me)\b|\b(waiting (for|on) me|open questions)\b|((\u0447\u0442\u043e|\u043a\u0430\u043a\u0438\u0435|\u0447\u0435\u0433\u043e|\u043f\u043e\u043a\u0430\u0436\u0438|\u0441\u043f\u0438\u0441\u043e\u043a|\u0435\u0441\u0442\u044c \u043b\u0438)[^.?!\n]{0,60}(\u0436\u0434[\u0443\u0435\u0451]|\u043d\u0443\u0436\u043d\u043e \u043e\u0442 \u043c\u0435\u043d\u044f|\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044f \u043e\u0442 \u043c\u0435\u043d\u044f|\u0432\u043e\u043f\u0440\u043e\u0441\p{L}* (\u043e\u0442\u043a\u0440\u044b\u0442|\u043e\u0441\u0442\u0430\u043b|\u0432\u0438\u0441\u044f\u0442)|\u043e\u0442\u043a\u0440\u044b\u0442\u044b\p{L}* \u0432\u043e\u043f\u0440\u043e\u0441|\u0431\u0435\u0437 \u043e\u0442\u0432\u0435\u0442\u0430))|\u043e\u0442\u043a\u0440\u044b\u0442\u044b\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b|(\u0436\u0434[\u0443\u0435\u0451]\u0442\p{L}* (\u043e\u0442 )?\u043c\u0435\u043d\u044f|\u043e\u0442 \u043c\u0435\u043d\u044f (\u043d\u0443\u0436\u043d\u043e|\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044f))/iu;
function askedForList(input) {
  let asked = false, last = '';
  for (const e of input.transcript_path ? linesFrom(input.transcript_path, 0, 8 * 1024 * 1024) : []) {
    const turn = e.type === 'user' && !e.isSidechain && !isToolResult(e) && !e.isCompactSummary && !(e.isMeta && !e.origin);
    const t = typed(e);
    if (turn) asked = false;
    if (t) last = t;
    if (t && WAITING.test(t)) asked = true;
  }
  return {asked, last};
}

// The questions of a call: {q, labels, text, fields}. A wrap-up may carry the fields in its recap.
function questions(input) {
  const ti = input.tool_input || {};
  if (input.tool_name === 'AskUserQuestion') return (Array.isArray(ti.questions) ? ti.questions : []).filter(Boolean).map(q => { const f = fieldsOf(q.question || ''); return {q: q.question || '', labels: (Array.isArray(q.options) ? q.options : []).map(labelOf), text: f.text || q.question || '', fields: f}; });
  if (input.tool_name === 'mcp__ccd_turn__wrap_up') return ti.ask ? [{q: String(ti.ask), labels: (Array.isArray(ti.actions) ? ti.actions : []).map(labelOf), text: fieldsOf(ti.ask).text || String(ti.ask), fields: {...fieldsOf(ti.recap || ''), ...fieldsOf(ti.ask)}}] : [];
  return [];
}
// The fixed question of a hook change that waits for the person: its code, or null.
function proposalOf(q) {
  try { const p = readPending(path.dirname(path.dirname(hooksDir()))).find(x => x.summary && flat(q).includes(flat(x.summary))); return p ? p.code : null; } catch { return null; }
}

// {decision, reason, message?, asks?}: asks are the questions to record when the call passes.
function decide(input, delegate, cfg = {}, now = new Date()) {
  if (switchOn(cfg, 'ownerAskGate.off', now)) return {decision: 'pass', reason: 'gate off by waiver'};
  if (delegate) return {decision: 'pass', reason: 'delegate (parent-channel)'};
  const tool = input.tool_name || '';
  if (tool !== 'AskUserQuestion' && tool !== 'mcp__ccd_turn__wrap_up') return {decision: 'pass', reason: `tool ${tool} not governed`};
  const extra = patterns(cfg, 'ownerAskGate.ownerHeld', now).map(r => new RegExp(r.source, 'iu'));
  const qs = questions(input), asks = [];
  if (!qs.length) return {decision: 'allow', reason: `${tool} asks nothing`};
  const wrap = tool === 'mcp__ccd_turn__wrap_up';
  const go = wrap ? 'Call wrap_up again with only the recap, and go on.' : 'Go on without asking.';
  for (const {q, labels, text, fields} of qs) {
    const code = proposalOf(q);
    const lacks = code ? [] : missing(fields);
    const hit = code || (!lacks.length && caseOf(fields.case) !== 'decision') ? null : judge(text, labels, extra);
    if (hit) {
      return {decision: 'deny', reason: `offers own work (${hit.verb}) with no owner-held item`,
        message: `This asks the person whether to do your own work ("${hit.verb}"), and it names nothing only the person holds. ` +
          `${CHECKLIST} Then call ${tool} again` + (wrap ? ' (with only the recap if nothing waits on the person).' : '.')};
    }
    if (lacks.length) {
      const names = lacks.map(k => NAMES[k]).join(', ');
      return {decision: 'deny', reason: `question without ${names}`,
        message: `Decide this yourself, record the choice and how to undo it, and go on: the question does not state ${names}. If the step cannot be undone, do not take it: park it and go on with the rest. ${go} Only if it is truly one of the five cases, ask once with ${HOW}${wrap ? ' The recap may carry them.' : ''}`};
    }
    const ask = {text: text.slice(0, 400), step: code ? `hook-change-${code}` : stepOf(fields.step), case: code ? 'protection' : caseOf(fields.case), labels: labels.filter(Boolean)};
    const twin = asks.find(a => a.step === ask.step || sameText(a.text, ask.text));
    const chat = process.env.CLAUDE_CODE_HOST_SESSION_ID;
    const old = twin ? {...twin, state: 'open', here: true} : repeatOf(ask, now, r => (!!r.session && r.session === input.session_id) || (!!r.chat && r.chat === chat));
    const list = old && !twin ? askedForList(input) : null;
    // A waiting hook change belongs to the chat that asked: there its question may come again.
    const again = list && (code ? old.here && (list.asked || new RegExp(`(?<![\\p{L}\\d])${code}(?![\\p{L}\\d])`, 'iu').test(list.last)) : list.asked);
    if (old && !again) {
      const parked = 'Do not act on it and do not ask it again: keep that step parked and go on with work that does not depend on it. ';
      return {decision: 'deny', reason: `repeats an open question (${old.step})`,
        message: (old.state !== 'replied' ? (old.here ? 'This question is open already, without an answer. ' : 'Another chat asked this question already, and it is open there. ') + parked
          : old.case === 'decision' ? 'The person replied after this question was asked. If the reply settles it, use the reply; if not, use your recommendation, record it with how to undo it, and go on. '
          : 'The person replied after this question was asked. If the reply settles it, use the reply. If not, it is still unanswered. ' + parked) +
          `Asked${old.at ? ` ${old.at}` : ' in this call'} as "${old.text.slice(0, 160)}" (step ${old.step}). ${go} Open questions are listed only when the person asks what is waiting.`};
    }
    if (!old) asks.push(ask);
  }
  return {decision: 'allow', reason: 'names its case and the search', asks};
}

function remember(input, asks, now = new Date()) {
  if (!asks || !asks.length) return;
  const transcript = input.transcript_path || null;
  const base = {at: now.toISOString(), id: input.tool_use_id || null, session: input.session_id || null, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID || null, transcript, offset: transcript ? sizeOf(transcript) : 0, dialog: input.tool_name === 'AskUserQuestion'};
  fs.mkdirSync(hooksDir(), {recursive: true});
  fs.appendFileSync(asksFile(), asks.map(a => JSON.stringify({...base, ...a}) + '\n').join(''));
}
function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name});
    if (d.decision === 'deny') deny(d.message); else remember(input, d.asks);
  });
}
if (require.main === module) main();

module.exports = {main, decide, judge, ownWork, similar, sameText, WAITING, CHECKLIST};
