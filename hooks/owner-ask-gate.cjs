#!/usr/bin/env node
'use strict';
// Hook - Owner-ask gate (PreToolUse; rules-card shows its list at a prompt). The top assistant asks the person
// only what only the person can settle, and asks it once. A refusal removes the question and never
// stops the work. A question passes when both of these hold:
//   1. Its record names its case and shows the search. The asking chat writes it with a file tool to
//      .cadence/asks/<step>.json, and the gate finds it through that chat's transcript (reasonsFor):
//        {ask, case: decision | fact | act | effect | protection, step, looked, recommend, without,
//         setup, undo (optional; without it the step counts as irreversible)}
//      What the person reads stays plain: two or more labels (Case:, Looked:, ... or Russian) in the
//      question, the recap or the final message send it back. With a complete record the case decides,
//      not the verbs in the question. Without one, an offer of the assistant's own work is told so;
//      words such as merge, run, release or "which" let nothing through. The fixed question of a
//      proposed hook change (owner-approval) needs no record.
//   2. It is not open already: the same text, apart from small words, in the same chat and about the
//      same object. In doubt it is another question and passes.
// Passed questions go to .cadence/hooks/asks.jsonl (config-guard protects it). Whether one was answered
// is read from the asking chat's transcript: a dialog answer or a reply that is one of its labels. A
// message about something else is no answer. A step then goes on with the recommendation only when it is
// recognised as one that can be undone (UNDOABLE) and names nothing final (FINAL, OUTWARD). Every other step,
// known or not, stays parked: that one step waits, the rest of the work goes on. A question stays on the list, without a time
// limit, until it is answered or the assistant writes "Settled: <step>" in a wrap-up's recap (answered
// in other words, or withdrawn). When the person asks what is waiting, the assistant gets the whole list
// and may repeat open questions in that turn.
// Delegates are left to parent-channel. Patterns cover English and Russian.
// The entry owner-ask-text runs this script at Stop: a request to the person in the final message (last_assistant_message)
// needs the same record, with setup: <why a one-time setup does not settle it>. A delegate's request is sent to its parent as a
// question card. A second request of the same kind of approval (act, effect, protection), in any chat, is told to propose a
// one-time setup unless the record's setup starts with "propose". A turn that a Stop hook continued always ends.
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
const OWNER_PARTS = [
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
];
const OWNER_HELD = new RegExp(OWNER_PARTS.join('|'), 'iu');
// Credentials, a second factor, a sign-in and a payment: the first six parts.
const SIGN_PAY = new RegExp(OWNER_PARTS.slice(0, 6).join('|'), 'iu');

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
const LABELS = {case: 'Case|\u0421\u043b\u0443\u0447\u0430\u0439', step: 'Step|\u0428\u0430\u0433', looked: 'Looked|\u0418\u0441\u043a\u0430\u043b\u0430?', recommend: 'Recommend|\u0421\u043e\u0432\u0435\u0442\u0443\u044e', without: 'Without an answer|\u0411\u0435\u0437 \u043e\u0442\u0432\u0435\u0442\u0430', setup: 'Setup|\u041d\u0430\u0441\u0442\u0440\u043e\u0439\u043a\u0430'};
const EXTRA = {undo: 'Undo|\u041e\u0442\u043c\u0435\u043d\u0430', settled: 'Settled|\u0417\u0430\u043a\u0440\u044b\u0442\u043e'};
const ALL = {...LABELS, ...EXTRA};
const NAMES = {case: 'Case', step: 'Step', looked: 'Looked', recommend: 'Recommend', without: 'Without an answer', setup: 'Setup'};
const ANY_LABEL = new RegExp(`(?<![\\p{L}])(${Object.values(ALL).join('|')})\\s*:\\s*`, 'giu');
const EMPTY = /^(none|no|nowhere|nothing|n\/a|-+|\u043d\u0435\u0442|\u043d\u0438\u0433\u0434\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)?[\s.]*$/iu;
const HOW = 'write its reasons with the Write tool to .cadence/asks/<step>.json as {"ask": "<the question as the person reads it>", "case": "decision, fact, act, effect or protection", "step": "<id>", "looked": "<where you looked>", "recommend": "<what>", "without": "<what happens without an answer>", "setup": "<why a one-time setup or standing permission does not settle it>", "undo": "<how, if the step can be undone>"}, and tell the person the same in short plain words, without labels: what you looked at, what you recommend, what happens without an answer.';
// The reasons of a request: the record .cadence/asks/<step>.json that the asking chat wrote with a file tool, as its
// transcript shows. The record with the same question counts; when the call or message asks one thing, also the
// newest record without an ask written since the person's last message. The message to the person carries no labels.
const RECORD = /[\\/]\.cadence[\\/]asks[\\/][^\\/]+\.json$/i;
function recordsOf(transcript) {
  const out = [];
  for (const e of transcript ? linesFrom(transcript, 0, 24 * 1024 * 1024) : []) {
    if (e.type !== 'assistant' || e.isSidechain || !Array.isArray(e.message && e.message.content)) continue;
    for (const b of e.message.content) {
      const file = b && b.type === 'tool_use' && ['Write', 'Edit', 'MultiEdit'].includes(b.name) && String((b.input || {}).file_path || '');
      if (file && RECORD.test(file)) out.push({file, at: Date.parse(e.timestamp || '') || 0});
    }
  }
  return out.reverse();
}
function readRecord(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8')), f = {};
    for (const k of ['ask', 'case', 'step', 'looked', 'recommend', 'without', 'setup', 'undo']) if (typeof j[k] === 'string') f[k] = j[k];
    return f;
  } catch { return null; }
}
function reasonsFor(texts, transcript, since, alone) {
  const recs = recordsOf(transcript).map(r => ({...r, f: readRecord(r.file)})).filter(r => r.f);
  const hit = recs.find(r => r.f.ask && texts.some(t => sameText(r.f.ask, t))) || (alone ? recs.find(r => !r.f.ask && r.at >= since) : null);
  return hit ? hit.f : {};
}
// The labels that appear in what the person reads; two or more count, so a plain "next step: ..." is no label.
const shownLabels = text => { const f = fieldsOf(text); return [...Object.keys(NAMES), 'undo'].filter(k => k in f).map(k => NAMES[k] || 'Undo'); };
const labelsMessage = (shown, go) => `The message to the person shows the labels ${shown.join(', ')}. The person reads short plain words: keep them out of the message, and ${HOW} ${go}`;

// Labelled fields of a text, and the text before the first label.
function fieldsOf(text) {
  const found = [...String(text).matchAll(ANY_LABEL)], out = {text: String(text).slice(0, found.length ? found[0].index : undefined).trim()};
  found.forEach((m, n) => {
    const key = Object.keys(ALL).find(k => new RegExp(`^(${ALL[k]})$`, 'iu').test(m[1]));
    const value = String(text).slice(m.index + m[0].length, n + 1 < found.length ? found[n + 1].index : undefined).split('\n')[0].trim();
    if (key && !out[key]) out[key] = value;
  });
  return out;
}
const caseOf = v => Object.keys(CASES).find(k => new RegExp(`^(${CASES[k]})(?![\\p{L}])`, 'iu').test(v || ''));
const stepOf = v => ((/^[\p{L}\d][\p{L}\d._\/#-]*/u.exec(v || '') || [''])[0]).replace(/[._\/#-]+$/, '').toLowerCase();
// Why a step counts as one that cannot be undone, or null. In doubt it does: the kind must be recognised, and
// a final or outward word outweighs it ("send the draft", "turn off branch protection").
const FINAL = /\b(delet|destroy|drop|purg|eras|wip|remov|overwrit|force|publish|releas|merg|deploy|send|post|pay|purchas|buy|transfer|revok|sign|submit)\p{L}*|(\u0443\u0434\u0430\u043b|\u0441\u0442\u0435\u0440|\u0443\u043d\u0438\u0447\u0442|\u043f\u0435\u0440\u0435\u0437\u0430\u043f\u0438|\u043f\u0443\u0431\u043b\u0438\u043a|\u0432\u044b\u043f\u0443\u0441\u0442|\u0440\u0435\u043b\u0438\u0437|\u0441\u043b\u0438\u0442|\u043e\u0442\u043f\u0440\u0430\u0432|\u043e\u043f\u043b\u0430\u0442|\u043a\u0443\u043f|\u043f\u0435\u0440\u0435\u0432\u0435\u0441\u0442|\u043f\u043e\u0434\u043f\u0438\u0441|\u043f\u043e\u0434\u0430\u0442)\p{L}*/iu;
// What leaves this computer, or changes who sees, may or pays something: access, terms, history, protection.
const OUTWARD = new RegExp([
  '\\b(outside|authori[sz]|allow|install|uninstall|hooks?\\b|public|accept|agree|terms\\b|histor|access|permission|invit|shar(e|es|ed|ing)\\b|grant|cancel|subscri|protect|secur|password|secret|token|credential|account|disabl|notif|upload|push|submi|server|cloud|database|websit|remote|online|production|pull request|issues?\\b|prs?\\b)\\p{L}*',
  '\\b(turn|switch)\\p{L}*\\s+(\\S+\\s+){0,3}off\\b', '\\be-?mail(s|ed|ing)?\\s+(the|this|it|them|to|a|an|our|your|all|every|customers?|clients?)\\b',
  '\\b(may|can|could) i\\b', '\\b(main|master|default|protected)\\s+branch', '\\b(to|on|into)\\s+(main|master)\\b',
  '(?<!\\p{L})(\u043f\u043b\u0430\u0442(\u0438|\u0435|\u0451)|\u0441\u043f\u0438\u0441(\u0430\u0442\u044c|\u044b\u0432\u0430)|\u0434\u0435\u043d\u044c\u0433|\u043d\u0430\u043b\u043e\u0433|\u043f\u0438\u0441\u044c\u043c|\u043f\u0440\u043e\u0441\u044c\u0431|\u0437\u0430\u043f\u0440\u043e\u0441|\u043c\u043e\u0436\u043d\u043e \u043b\u0438|\u043c\u043d\u0435 \u043c\u043e\u0436\u043d\u043e|\u0432\u043d\u0435\\s|\u0445\u0443\u043a|\u0443\u0441\u0442\u0430\u043d\u043e\u0432|\u043f\u0443\u0431\u043b\u0438\u0447\u043d|\u043f\u0440\u0438\u043d(\u044f\u0442\u044c|\u0438\u043c\u0430|\u044f\u0442)|\u0443\u0441\u043b\u043e\u0432\u0438|\u0438\u0441\u0442\u043e\u0440\u0438|\u0434\u043e\u0441\u0442\u0443\u043f|\u0440\u0430\u0437\u0440\u0435\u0448|\u043f\u0440\u0438\u0433\u043b\u0430\u0441|\u043f\u0440\u0438\u0433\u043b\u0430\u0448|\u043f\u043e\u0434\u0435\u043b|\u043e\u0442\u043c\u0435\u043d\\p{L}*\\s+\u043f\u043e\u0434\u043f\u0438\u0441\u043a|\u043f\u043e\u0434\u043f\u0438\u0441\u043a|\u0437\u0430\u0449\u0438\u0442|\u0431\u0435\u0437\u043e\u043f\u0430\u0441\u043d|\u043f\u0430\u0440\u043e\u043b|\u0441\u0435\u043a\u0440\u0435\u0442|\u0442\u043e\u043a\u0435\u043d|\u0430\u043a\u043a\u0430\u0443\u043d\u0442|\u043e\u0442\u043a\u043b\u044e\u0447|\u0432\u044b\u043a\u043b\u044e\u0447|\u0443\u0432\u0435\u0434\u043e\u043c|\u0440\u0430\u0441\u0441\u044b\u043b|\u0437\u0430\u0433\u0440\u0443\u0437|\u0437\u0430\u043f\u0443\u0448|\u043f\u0443\u0448|\u0441\u0435\u0440\u0432\u0435\u0440|\u043e\u0431\u043b\u0430\u043a|\u0431\u0430\u0437\\p{L}*\\s+\u0434\u0430\u043d\u043d|\u0441\u0430\u0439\u0442|\u043f\u0440\u0430\u0432[\u0430\u043e](?!\\p{L}))\\p{L}*',
].join('|'), 'iu');
// The kinds of step that can be undone: what the step is, and a way back that fits it.
const CHANGE = '(\\b(renam|mov|edit|chang|reword|rewrit|writ|split|sort|format|add|creat|updat|correct|fix|shorten|translat|commit|name|call|use|set|rais|lower|tak|put|keep)\\p{L}*|(?<!\\p{L})(\u043f\u0435\u0440\u0435\u0438\u043c\u0435\u043d|\u043f\u0435\u0440\u0435\u043c\u0435\u0441\u0442|\u0438\u0437\u043c\u0435\u043d|\u0438\u0441\u043f\u0440\u0430\u0432|\u043f\u043e\u043f\u0440\u0430\u0432|\u043f\u0435\u0440\u0435\u043f\u0438\u0441|\u043e\u0442\u0440\u0435\u0434\u0430\u043a\u0442|\u0440\u0435\u0434\u0430\u043a\u0442|\u0434\u043e\u0431\u0430\u0432|\u0440\u0430\u0437\u0434\u0435\u043b|\u043d\u0430\u043f\u0438\u0441|\u0437\u0430\u043f\u0438\u0441|\u0441\u043e\u0437\u0434\u0430|\u043e\u0431\u043d\u043e\u0432|\u0441\u043e\u043a\u0440\u0430\u0442|\u043f\u0435\u0440\u0435\u0432|\u0437\u0430\u043a\u043e\u043c\u043c\u0438\u0442|\u043a\u043e\u043c\u043c\u0438\u0442|\u043d\u0430\u0437\u0432\u0430|\u043d\u0430\u0437\u043e\u0432|\u043f\u043e\u0441\u0442\u0430\u0432|\u0443\u0432\u0435\u043b\u0438\u0447|\u0443\u043c\u0435\u043d\u044c\u0448|\u0432\u0437\u044f\u0442\u044c|\u0432\u043e\u0437\u044c\u043c|\u043e\u0441\u0442\u0430\u0432)\\p{L}*)';
const BACK = '(\\b(cop(y|ies)\\b|backup|restor|revert|undo|undone\\b|git\\b|back\\b|old\\b|previous|earlier|former|original)|(?<!\\p{L})(\u043a\u043e\u043f\u0438|\u0432\u043e\u0441\u0441\u0442\u0430\u043d|\u0432\u0435\u0440\u043d|\u0432\u043e\u0437\u0432\u0440|\u043e\u0442\u043a\u0430\u0442|\u043e\u0442\u043a\u0430\u0447|\u043f\u0440\u0435\u0436\u043d|\u0441\u0442\u0430\u0440(\u043e\u0435|\u044b\u0439|\u0430\u044f|\u0443\u044e|\u043e\u0433\u043e|\u044b\u0435)(?!\\p{L})|\u043d\u0430\u0437\u0430\u0434|\u043e\u0431\u0440\u0430\u0442\u043d\u043e|\u0438\u0441\u0445\u043e\u0434\u043d))';
const OLD_VALUE = '(\\b(old|previous|earlier|former|original)\\b|\\bback to\\b|(?<!\\p{L})(\u043f\u0440\u0435\u0436\u043d|\u0441\u0442\u0430\u0440(\u043e\u0435|\u044b\u0439|\u0430\u044f|\u0443\u044e|\u043e\u0433\u043e)(?!\\p{L})|\u0438\u0441\u0445\u043e\u0434\u043d|\u043e\u0431\u0440\u0430\u0442\u043d\u043e \u043d\u0430|\u0432\u0435\u0440\u043d\u0443\u0442\u044c \u043d\u0430))';
const UNDOABLE = [
  ['\\b(files?|folders?|notes?|scripts?|templates?)\\b|(?<!\\p{L})(\u0444\u0430\u0439\u043b|\u043f\u0430\u043f\u043a|\u0437\u0430\u043c\u0435\u0442\u043a|\u0441\u043a\u0440\u0438\u043f\u0442|\u0448\u0430\u0431\u043b\u043e\u043d)', BACK], // a local file with a copy
  ['\\bbranch(es)?\\b|(?<!\\p{L})\u0432\u0435\u0442\u043a', BACK + '|\\b(delet|drop|remov|reset|switch)\\p{L}*|(?<!\\p{L})(\u0443\u0434\u0430\u043b|\u0441\u0431\u0440\u043e\u0441)'],
  ['\\bdrafts?\\b|(?<!\\p{L})\u0447\u0435\u0440\u043d\u043e\u0432', BACK],
  ['\\b(settings?|options?|values?|limits?|config(uration)?|parameters?)\\b|(?<!\\p{L})(\u043d\u0430\u0441\u0442\u0440\u043e\u0439\u043a|\u043f\u0430\u0440\u0430\u043c\u0435\u0442\u0440|\u0437\u043d\u0430\u0447\u0435\u043d\u0438|\u043b\u0438\u043c\u0438\u0442|\u043a\u043e\u043d\u0444\u0438\u0433)', OLD_VALUE],
].map(([what, back]) => [new RegExp(what, 'iu'), new RegExp(back, 'iu')]);
const CHANGES = new RegExp(CHANGE, 'iu');
function finalStep(kase, text, f) {
  if (!['decision', 'fact'].includes(kase)) return `its case is ${kase}`;
  if (!f.undo || EMPTY.test(f.undo)) return 'the question does not say how to undo it';
  const step = [text, f.recommend, f.without].join('\n');
  const m = FINAL.exec(step) || OUTWARD.exec(step);
  if (m) return `it names "${m[0]}"`;
  if (CHANGES.test(step) && UNDOABLE.some(([what, back]) => what.test(step) && back.test(f.undo))) return null;
  return 'it is not recognised as a step that can be undone: a change to a local file with a copy, a branch, a draft, or a setting with its old value noted';
}
const missing = f => Object.keys(LABELS).filter(k => k === 'case' ? !caseOf(f.case) : k === 'step' ? stepOf(f.step).length < 2 : !f[k] || EMPTY.test(f[k]) || (f[k].match(/[\p{L}\d]/gu) || []).length < 3);

// ---- The same question, without a model.
const STOP = new Set('the and for you your should shall can may will would want this that with which what when from now how are does did have has \u0438\u043b\u0438 \u0434\u043b\u044f \u0447\u0442\u043e \u044d\u0442\u043e \u043a\u0430\u043a \u0442\u0430\u043a \u043f\u0440\u0438 \u043c\u043d\u0435 \u043d\u0430\u043c \u0432\u0430\u043c \u0432\u0430\u0441 \u043d\u0430\u0441 \u0435\u0433\u043e \u043e\u043d\u0430 \u043e\u043d\u0438 \u0447\u0442\u043e\u0431\u044b \u0435\u0441\u043b\u0438 \u0443\u0436\u0435 \u0435\u0449\u0451 \u0435\u0449\u0435'.split(' '));
const flat = t => String(t || '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim();
// The same text apart from stop words and an English ending; the order counts ("from A to B"). A single capital inside the
// text is a name (option A), not an article.
const SMALL = new Set('a an is it its to of in on at be do me my we us i by as \u0438 \u0432 \u043d\u0430 \u0441 \u043a \u043e \u0443 \u044f \u043c\u044b \u0442\u044b \u0432\u044b \u0430 \u043f\u043e'.split(' '));
const core = t => (String(t).match(/[\p{L}\d]+/gu) || []).filter((w, n) => (n && /^\p{Lu}$/u.test(w)) || !(STOP.has(w.toLowerCase()) || SMALL.has(w.toLowerCase()))).map(w => w.toLowerCase().replace(/(?<=[a-z]{3})(?:ing|ed|es|e|s)$/, '')).join(' ');
const nums = t => [...new Set(String(t).match(/\d+(?:[.-]\d+)*/g) || [])].sort().join(' ');
const sameText = (a, b) => flat(a) === flat(b) || (!!core(a) && core(a) === core(b) && nums(a) === nums(b));
// Under another step a short text ("Delete it?") may mean another object.
const sameAsk = (a, b) => sameText(a.text, b.text) && (a.step === b.step || core(a.text).split(' ').length >= 4);

// ---- Open questions: one line each in .cadence/hooks/asks.jsonl.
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
// The recorded questions that no later line settled.
function recorded() {
  const lines = linesFrom(asksFile(), 0, 256 * 1024 * 1024);
  return lines.filter((r, i) => r.text && !lines.slice(i + 1).some(x => x.settled === r.step && (sameChat(x, r) || !fs.existsSync(r.transcript || ''))));
}
const sameChat = (a, b) => (!!a.session && a.session === b.session) || (!!a.chat && a.chat === b.chat);

// What the person typed in these entries, also while the assistant was working.
function typed(e) {
  const a = e.type === 'attachment' && e.attachment;
  if (a) return a.type === 'queued_command' && a.commandMode === 'prompt' && a.origin && a.origin.kind === 'human' && a.humanTurn !== false ? stripReminders(textOf(a.prompt)) : null;
  return e.type === 'user' && !e.isSidechain && !e.isCompactSummary && !isToolResult(e) && humanTyped(e) ? stripReminders(textOf(e.message && e.message.content)) : null;
}

// open | replied (something else was typed there) | answered | void (the call never reached the person).
function stateOf(r, lines = r.transcript ? linesFrom(r.transcript, r.offset || 0, 24 * 1024 * 1024) : []) {
  let state = 'open';
  for (const e of lines) {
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

// The open question of this chat that this one repeats, or null.
function repeatOf(q, me) {
  for (const r of recorded().reverse()) {
    if (!sameChat(r, me) || !sameAsk(q, r)) continue;
    const state = stateOf(r);
    if (state === 'open' || state === 'replied') return {...r, state};
  }
  return null;
}

// Everything that still waits for the person, in every chat of the garden. A chat whose record cannot be
// read in time keeps its questions on the list.
const LIST_MS = 4000;
function waitingList(now = Date.now()) {
  const all = recorded(), from = new Map(), read = new Map(), out = [];
  for (const r of all) if (r.transcript) from.set(r.transcript, Math.min(r.offset || 0, from.get(r.transcript) ?? Infinity));
  let pending = []; try { pending = readPending(path.dirname(path.dirname(hooksDir()))).map(p => `hook-change-${p.code}`); } catch { /* none */ }
  for (const r of all) {
    if (/^hook-change-/.test(r.step) && !pending.includes(r.step)) continue;
    if (r.transcript && !read.has(r.transcript) && Date.now() - now < LIST_MS) read.set(r.transcript, linesFrom(r.transcript, from.get(r.transcript), 24 * 1024 * 1024));
    const state = stateOf(r, read.get(r.transcript) || []);
    if ((state === 'open' || state === 'replied') && !out.some(o => o.session === r.session && sameAsk(o, r))) out.push({...r, state});
  }
  return out;
}
function listText(list, me) {
  if (!list.length) return 'The person asks what is waiting. No question of this garden is recorded as open; say so, and add any you asked in plain text.';
  const line = r => `- step ${r.step}: "${r.text}" (${r.case}, asked ${r.at}${sameChat(r, me) ? '' : `, in chat ${r.chat || r.session}`}${r.state === 'replied' ? '; a message came after it that is none of its answers' : ''})`;
  return `The person asks what is waiting. These ${list.length} questions are recorded as open; show all of them, and add any you asked in plain text. If a reply settled one in other words, leave it out and write "Settled: <step>" in the wrap-up's recap of the chat that asked it. A question of another chat is answered there: name the chat.\n${list.map(line).join('\n')}`;
}

// Did the person's own message that started this turn (or was typed during it) ask what is waiting?
const WAITING = /\b(what|which|anything|any|list|show)\b[^.?!\n]{0,60}\b(waiting|awaiting|pending|unanswered|open questions?|questions? (are |is )?open|(need|want)(ed)? from me)\b|\b(waiting (for|on) me|open questions)\b|((\u0447\u0442\u043e|\u043a\u0430\u043a\u0438\u0435|\u0447\u0435\u0433\u043e|\u043f\u043e\u043a\u0430\u0436\u0438|\u0441\u043f\u0438\u0441\u043e\u043a|\u0435\u0441\u0442\u044c \u043b\u0438)[^.?!\n]{0,60}(\u0436\u0434[\u0443\u0435\u0451]|\u043d\u0443\u0436\u043d\u043e \u043e\u0442 \u043c\u0435\u043d\u044f|\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044f \u043e\u0442 \u043c\u0435\u043d\u044f|\u0432\u043e\u043f\u0440\u043e\u0441\p{L}* (\u043e\u0442\u043a\u0440\u044b\u0442|\u043e\u0441\u0442\u0430\u043b|\u0432\u0438\u0441\u044f\u0442)|\u043e\u0442\u043a\u0440\u044b\u0442\u044b\p{L}* \u0432\u043e\u043f\u0440\u043e\u0441|\u0431\u0435\u0437 \u043e\u0442\u0432\u0435\u0442\u0430))|\u043e\u0442\u043a\u0440\u044b\u0442\u044b\u0435 \u0432\u043e\u043f\u0440\u043e\u0441\u044b|(\u0436\u0434[\u0443\u0435\u0451]\u0442\p{L}* (\u043e\u0442 )?\u043c\u0435\u043d\u044f|\u043e\u0442 \u043c\u0435\u043d\u044f (\u043d\u0443\u0436\u043d\u043e|\u0442\u0440\u0435\u0431\u0443\u0435\u0442\u0441\u044f))/iu;
function askedForList(input) {
  let asked = false;
  for (const e of input.transcript_path ? linesFrom(input.transcript_path, 0, 8 * 1024 * 1024) : []) {
    const turn = e.type === 'user' && !e.isSidechain && !isToolResult(e) && !e.isCompactSummary && !(e.isMeta && !e.origin);
    const t = typed(e);
    if (turn) asked = false;
    if (t && WAITING.test(t)) asked = true;
  }
  return asked;
}

// The questions of a call: {q, labels, text, fields}. A wrap-up may carry the fields in its recap.
function questions(input) {
  const ti = input.tool_input || {};
  if (input.tool_name === 'AskUserQuestion') return (Array.isArray(ti.questions) ? ti.questions : []).filter(Boolean).map(q => { const f = fieldsOf(q.question || ''); return {q: q.question || '', labels: (Array.isArray(q.options) ? q.options : []).map(labelOf), text: f.text || q.question || '', raw: String(q.question || '')}; });
  if (input.tool_name === 'mcp__ccd_turn__wrap_up') return ti.ask ? [{q: String(ti.ask), labels: (Array.isArray(ti.actions) ? ti.actions : []).map(labelOf), text: fieldsOf(ti.ask).text || String(ti.ask), raw: `${ti.ask}\n${ti.recap || ''}`}] : [];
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
  const since = personTurn(input.transcript_path).at;
  for (const {q, labels, text, raw} of qs) {
    const code = proposalOf(q);
    const shown = code ? [] : shownLabels(raw);
    if (shown.length >= 2) return {decision: 'deny', reason: `labels shown to the person (${shown.join(', ')})`, message: labelsMessage(shown, go)};
    const fields = code ? {} : reasonsFor([text], input.transcript_path, since, qs.length === 1);
    const lacks = code ? [] : missing(fields);
    const hit = !lacks.length ? null : judge(text, labels, extra);
    if (hit) {
      return {decision: 'deny', reason: `offers own work (${hit.verb}) with no owner-held item`,
        message: `This asks the person whether to do your own work ("${hit.verb}"), and it names nothing only the person holds. ` +
          `${CHECKLIST} Then call ${tool} again` + (wrap ? ' (with only the recap if nothing waits on the person).' : '.')};
    }
    if (lacks.length) {
      const names = lacks.join(', ');
      return {decision: 'deny', reason: `question without ${names}`,
        message: `The question has no record of its reasons with ${names}. If the step can be undone, decide it yourself, record the choice and how to undo it, and go on. If it cannot, or you are not sure, do not take it: park it and go on with the rest. ${go} Only if it is truly one of the five cases, ask once: ${HOW}`};
    }
    const kase = code ? 'protection' : caseOf(fields.case);
    const ask = {text: text.slice(0, 400), step: code ? `hook-change-${code}` : stepOf(fields.step), case: kase, final: finalStep(kase, text, fields), undo: fields.undo || null, labels: labels.filter(Boolean)};
    const twin = asks.find(a => sameAsk(a, ask));
    const old = twin ? {...twin, state: 'open'} : repeatOf(ask, {session: input.session_id, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID});
    if (old && (twin || !askedForList(input))) {
      const next = old.final === null
        ? `This step can be undone (${old.undo}): go on with your recommendation, record it with how to undo it, and change it if the person answers. `
        : `This step counts as one that cannot be undone (${old.final || 'that is not recorded'}): keep it parked, never carry it out on the recommendation alone, and go on with work that does not depend on it. `;
      return {decision: 'deny', reason: `repeats an open question (${old.step})`,
        message: (old.state === 'replied' ? `The person wrote something after this question. If that settles it, use it and write "Settled: ${old.step}" in the recap. If it is about something else, it is no answer. ` : 'This question is open already, without an answer. ') + next +
          `Asked${old.at ? ` ${old.at}` : ' in this call'} as "${old.text.slice(0, 160)}" (step ${old.step}). ${go} Open questions are listed when the person asks what is waiting.`};
    }
    if (old) continue;
    ask.kind = code ? null : kindOf(kase, `${text} ${ask.step}`);
    ask.proposes = PROPOSES.test(fields.setup || '');
    const firstOfKind = ask.kind && !PROPOSES.test(fields.setup || '') && kindBefore(ask.kind);
    if (firstOfKind) return {decision: 'deny', reason: `a ${ask.kind} approval again`, message: kindMessage(ask.kind, firstOfKind, go)};
    asks.push(ask);
  }
  return {decision: 'allow', reason: 'names its case and the search', asks};
}

// The list for a prompt that asks what is waiting, or null (rules-card adds it for the top assistant).
function listFor(input, cfg = {}) {
  const text = stripReminders(input.prompt);
  if (switchOn(cfg, 'ownerAskGate.off', new Date()) || /<cross-session-message\b/.test(text) || !WAITING.test(text)) return null;
  const list = waitingList();
  return {count: list.length, text: listText(list, {session: input.session_id, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID})};
}
// The steps a wrap-up's recap settles.
const settledBy = input => input.tool_name === 'mcp__ccd_turn__wrap_up' ? String((input.tool_input || {}).recap || '').split('\n').flatMap(l => [...l.matchAll(new RegExp(`(?<![\\p{L}])(?:${EXTRA.settled})\\s*:\\s*([\\p{L}\\d._\\/#, -]+)`, 'giu'))].flatMap(m => m[1].split(',').map(x => stepOf(x.trim())))).filter(x => x.length > 1) : [];
function remember(input, asks, now = new Date()) {
  const settled = settledBy(input);
  if (!settled.length && !(asks && asks.length)) return;
  const transcript = input.transcript_path || null;
  const base = {at: now.toISOString(), id: input.tool_use_id || null, session: input.session_id || null, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID || null, transcript, offset: transcript ? sizeOf(transcript) : 0, dialog: input.tool_name === 'AskUserQuestion'};
  fs.mkdirSync(hooksDir(), {recursive: true});
  fs.appendFileSync(asksFile(), [...settled.map(step => ({at: base.at, session: base.session, chat: base.chat, settled: step})), ...(asks || []).map(a => ({...base, ...a}))].map(l => JSON.stringify(l) + '\n').join(''));
}

// ---- A kind of approval that comes back (any chat of the garden). Only for act and effect: a protection, a final
// deletion and a hook change are asked each time, so a standing permission is never proposed for them.
const KINDS = [['release', '\\breleas|(?<!\\p{L})(\u0432\u044b\u043f\u0443\u0441|\u0440\u0435\u043b\u0438\u0437)'], ['merge', '\\bmerg|(?<!\\p{L})(\u0441\u043c\u0435\u0440\u0436|\u043c\u0435\u0440\u0436)'], ['publish', '\\bpublish|(?<!\\p{L})(\u043e\u043f\u0443\u0431\u043b\u0438\u043a|\u043f\u0443\u0431\u043b\u0438\u043a)'],
  ['push', '\\bpush|(?<!\\p{L})(\u0437\u0430\u043f\u0443\u0448|\u043f\u0443\u0448)'], ['deploy', '\\bdeploy|(?<!\\p{L})(\u0437\u0430\u0434\u0435\u043f\u043b\u043e\u0439|\u0434\u0435\u043f\u043b\u043e\u0439)'], ['access', '\\b(access|permissions?|collaborators?)\\b|(?<!\\p{L})(\u0434\u043e\u0441\u0442\u0443\u043f|\u043f\u0440\u0430\u0432\u0430)'],
  ['setting', '\\b(settings?|config\\w*)\\b|(?<!\\p{L})\u043d\u0430\u0441\u0442\u0440\u043e'],
  ['run', '\\b(start|run|launch)\\b|(?<!\\p{L})(\u0437\u0430\u043f\u0443\u0441\u0442|\u0441\u0442\u0430\u0440\u0442)']].map(([k, r]) => [k, new RegExp(r, 'iu')]);
const ASKED_EACH_TIME = /\b(delet\w*|remov\w*|hooks?|protection|guard)\b|(?<!\p{L})(\u0443\u0434\u0430\u043b|\u0445\u0443\u043a|\u0437\u0430\u0449\u0438\u0442)/iu;
const kindOf = (kase, text) => !['act', 'effect'].includes(kase) || SIGN_PAY.test(text) || ASKED_EACH_TIME.test(text) ? null : ((KINDS.find(([, r]) => r.test(text)) || [])[0] || null);
const PROPOSES = /^(propose|\u043f\u0440\u0435\u0434\u043b\u0430\u0433\u0430)/iu;
// The earlier request of this kind that makes this one a second request, in any chat, or null: one still open, or one
// answered within a day. Once a proposed setup of this kind was put to the person and answered, the answer stands.
const KIND_DAY = 24 * 3600 * 1000;
// Newest first, and each transcript is read once at most: for proposals, for requests of the last day and for at
// most KIND_OLDER older ones, so a long record stays within the hook's time limit.
const KIND_OLDER = 20;
function kindBefore(kind, now = Date.now()) {
  const same = recorded().filter(r => r.kind === kind).reverse(), states = new Map();
  const state = r => { if (!states.has(r)) states.set(r, stateOf(r)); return states.get(r); };
  if (same.filter(r => r.proposes).slice(0, KIND_OLDER).some(r => !['open', 'void'].includes(state(r)))) return null;
  let older = 0;
  for (const r of same) {
    const recent = now - Date.parse(r.at) < KIND_DAY;
    if (!recent && ++older > KIND_OLDER) break;
    const s = state(r);
    // A plain request has no answer labels: any reply of the person counts as its answer.
    if (s !== 'void' && (recent || s === 'open' || (s === 'replied' && !r.plain))) return r;
  }
  return null;
}
const kindMessage = (kind, first, go) => `This is the second request for a ${kind} approval (the first: ${first.at}, step ${first.step}). A kind that comes back is a design fault: propose a one-time setup or a standing permission that settles it, and ask for that once, with a record whose setup reads "propose <the setup>". ${go}`;

// ---- A request to the person in the final message of a turn (Stop).
const Q_EN = /^((so|and|then|ok(ay)?|now)[, ]+)?((should|shall|can|could|may|must) (i|we)\b|(do|would|will) you (want|like|prefer|agree|approve|mind|confirm|allow)\b|((do )?you )?want me to\b|would you like (me )?to\b|is (it|that|this) (ok|okay|fine|alright|all right)\b|(ok|okay|fine) (to|if)\b|(ready|good) to (go|merge|release|ship|push|publish)\b|go ahead\b|which\b.*\b(prefer|choose|pick|want|should (i|we))\b|(approve|confirm|proceed|merge|release|publish|push|ship|deploy)\b(\s+(it|this|that|them|now)\b|(\s+[^\s?]+){2,}))/iu;
const REPORTED = /\b(says|said|wrote|writes|asks|asked|reads|replied)\s*:|(?<!\p{L})(\u043f\u0438\u0448\u0435\u0442|\u043d\u0430\u043f\u0438\u0441\u0430\u043b\p{L}*|\u0441\u043a\u0430\u0437\u0430\u043b\p{L}*|\u0441\u043f\u0440\u0430\u0448\u0438\u0432\u0430\u0435\u0442|\u0441\u043f\u0440\u043e\u0441\u0438\u043b\p{L}*)\s*:/iu;
const Q_RU = /^((\u0442\u0430\u043a|\u043d\u0443|\u0438\u0442\u0430\u043a)[, ]+)?((?!(\u043f\u0443\u0442\u044c|\u043f\u043e\u0447\u0442\u0438|\u0441\u0435\u0442\u0438|\u0434\u0435\u0442\u0438|\u0445\u043e\u0442\u044c|\u043e\u043f\u044f\u0442\u044c|\u0441\u0443\u0442\u044c|\u043a\u0441\u0442\u0430\u0442\u0438|\u043f\u0443\u0442\u0438|\u0441\u0443\u0442\u0438|\u0447\u0430\u0441\u0442\u0438|\u043f\u043b\u043e\u0442\u044c|\u043d\u0438\u0442\u044c|\u043c\u044b\u0441\u043b\u0438)(?!\p{L}))\p{L}{2,}(\u0430\u0442\u044c|\u044f\u0442\u044c|\u0435\u0442\u044c|\u0438\u0442\u044c|\u0443\u0442\u044c|\u044b\u0442\u044c|\u043e\u0442\u044c|\u0447\u044c|\u0442\u0438)|\u043c\u043e\u0436\u043d\u043e|\u043c\u043d\u0435|\u0434\u0430\u0432\u0430\u0439(\u0442\u0435)?|\u0445\u043e\u0442\u0438\u0442\u0435|\u0445\u043e\u0447\u0435\u0448\u044c|\u0441\u0434\u0435\u043b\u0430\u0442\u044c|\u0432\u044b\u043f\u0443\u0441\u043a\u0430\u0442\u044c|\u0432\u044b\u043f\u0443\u0441\u0442\u0438\u0442\u044c|\u0437\u0430\u043f\u0443\u0441\u043a\u0430\u0442\u044c|\u0437\u0430\u043f\u0443\u0441\u0442\u0438\u0442\u044c|\u043c\u0435\u0440\u0436\u0438\u0442\u044c|\u0441\u043c\u0435\u0440\u0436\u0438\u0442\u044c|\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u0442\u044c|\u043e\u043f\u0443\u0431\u043b\u0438\u043a\u043e\u0432\u0430\u0442\u044c|\u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0430\u0442\u044c|\u043f\u0440\u043e\u0434\u043e\u043b\u0436\u0438\u0442\u044c|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0442\u0435|\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0436\u0434\u0430\u0435\u0448\u044c|\u0441\u043e\u0433\u043b\u0430\u0441\u043d\p{L}*|\u0440\u0430\u0437\u0440\u0435\u0448\u0438\u0442\u0435|\u043e\u043a)(?!\p{L})|^(\u043a\u0430\u043a(\u043e\u0439|\u0443\u044e|\u043e\u0435|\u0438\u0435))(?!\p{L}).*(\u0432\u044b\u0431\u0438\u0440\u0430|\u043f\u0440\u0435\u0434\u043f\u043e\u0447\u0438\u0442|\u043b\u0443\u0447\u0448\u0435)/iu;
const PLEASE = /\bplease\b(?![\s,]*(do not|don't|never|no\b|nothing|neither|wait|hold|keep|stop|note|ignore|disregard|use|see))[\s,]*(\S+[\s,]+){0,2}?(approve|confirm|merge|release|publish|push|run|click|press|choose|pick|decide|reply|answer|respond|tell|let me know|say|sign|log|grant|allow|accept|review|check|look|type|paste|send|start|restart|open|enable|disable|turn|give|pay|add|install|update)\b|(?<!\p{L})(?<!(\u043d\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)[\s,]+)\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430(?![\s,]*(\u043d\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)(?!\p{L}))|^((\u043f\u043e\u0434\u0442\u0432\u0435\u0440\u0434\u0438|\u043e\u0434\u043e\u0431\u0440\u0438|\u0440\u0430\u0437\u0440\u0435\u0448\u0438|\u043e\u0442\u0432\u0435\u0442\u044c|\u0432\u044b\u0431\u0435\u0440\u0438|\u043d\u0430\u0436\u043c\u0438|\u0437\u0430\u043f\u0443\u0441\u0442\u0438|\u0441\u043c\u0435\u0440\u0436\u0438|\u0432\u044b\u043f\u0443\u0441\u0442\u0438|\u043e\u043f\u0443\u0431\u043b\u0438\u043a\u0443\u0439)(\u0442\u0435)?|\u0434\u0430\u0439(\u0442\u0435)? \u0437\u043d\u0430\u0442\u044c)(?!\p{L})/iu;
const NEED = /\b(i|we) need (you|your)\b|\bneeds? your (approval|ok|okay|yes|go-?ahead|answer|decision|confirmation|input|review|sign-?off)\b|\bwaiting (for|on) (you|your)\b|\b(over|up) to you\b|\byour (call|decision)\s*(\*\*)?\s*[:?]|\b(is|stays|remains) (still )?your (call|decision)\b|\blet me know (which|whether|when|if (i|we) (should|can|may))\b|(?<!\p{L})\u043d\u0443\u0436\u043d\p{L}* (\u0432\u0430\u0448|\u0442\u0432\u043e)|(?<!\p{L})(\u0436\u0434\u0443|\u0436\u0434\u0451\u043c|\u0436\u0434\u0435\u043c|\u0436\u0434\u0451\u0442|\u0436\u0434\u0435\u0442|\u0436\u0434\u0443\u0442) (\u0432\u0430\u0448|\u0442\u0432\u043e|\u0432\u0430\u0441|\u0442\u0435\u0431\u044f)|(?<!\p{L})(\u0440\u0435\u0448\u0435\u043d\u0438|\u0432\u043e\u043f\u0440\u043e\u0441|\u0448\u0430\u0433|\u0432\u044b\u0431\u043e\u0440|\u0445\u043e\u0434|\u0441\u043b\u043e\u0432\u043e|\u043a\u043e\u043c\u0430\u043d\u0434)\p{L}*.{0,40}\u0437\u0430 (\u0432\u0430\u043c\u0438|\u0442\u043e\u0431\u043e\u0439)(?!\p{L})/iu;
// "please merge nothing": a request to refrain waits for nothing.
const REFRAIN = /\bplease \w+ (no|nothing|neither|none)\b|^[\s\p{P}]*(please|\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430)[\s\p{P}]*$|(?<!\p{L})(\u043d\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)(?!\p{L})[^.?!]{0,20}\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430|\u043f\u043e\u0436\u0430\u043b\u0443\u0439\u0441\u0442\u0430[\s,]+(\u043d\u0435|\u043d\u0438\u0447\u0435\u0433\u043e)(?!\p{L})/iu;
// A decision announced for later waits for nothing now.
const LATER = /\b(would|later|only after|once|someday|eventually)\b|(?<!\p{L})(\u043f\u043e\u0437\u0436\u0435|\u043f\u043e\u0442\u043e\u043c|\u043f\u043e\u0437\u0434\u043d\u0435\u0435|\u043a\u043e\u0433\u0434\u0430-\u043d\u0438\u0431\u0443\u0434\u044c|\u0442\u043e\u043b\u044c\u043a\u043e \u043f\u043e\u0441\u043b\u0435)(?!\p{L})/iu;
const NOT_NEEDED = /\b(nothing|nobody|no one|none|not|no longer|without|doesn't|don't|isn't)\b|(?<!\p{L})(\u043d\u0438\u0447\u0435\u0433\u043e|\u043d\u0438\u043a\u0442\u043e|\u043d\u0435|\u0431\u0435\u0437)(?!\p{L})/iu;
const WAITS_FOR_NOTHING = /\b(tell me|let me know) if\b|\bif you (\w+ )?(want|like|'d like|would like|wish|prefer|need|have)\b|\bif (needed|wanted|useful|helpful)\b|\bshould you (want|need)\b|(?<!\p{L})\u0435\u0441\u043b\u0438 (\u0445\u043e\u0442\u0438\u0442\u0435|\u0445\u043e\u0447\u0435\u0448\u044c|\u043d\u0443\u0436\u043d\u043e|\u043d\u0430\u0434\u043e|\u0437\u0430\u0445\u043e\u0442\u0438\u0442\u0435|\u043f\u043e\u043d\u0430\u0434\u043e\u0431\u0438\u0442\u0441\u044f)/iu;
const REFUSAL = /\b(refused|denied|blocked|rejected)\b|\brefusal\b|(?<!\p{L})(\u043e\u0442\u043a\u0430\u0437|\u0437\u0430\u043f\u0440\u0435\u0442|\u0437\u0430\u0431\u043b\u043e\u043a\u0438\u0440|\u043e\u0442\u043a\u043b\u043e\u043d)/iu;
const GUARD = /\b(hooks?|guard|checks?|classifier|protection|permission|gate)\b|(?<!\p{L})(\u0445\u0443\u043a|\u0437\u0430\u0449\u0438\u0442|\u043f\u0440\u043e\u0432\u0435\u0440\u043a|\u043a\u043b\u0430\u0441\u0441\u0438\u0444\u0438\u043a\u0430\u0442\u043e\u0440|\u0433\u0435\u0439\u0442)/iu;
const CARD = /^\s*(#{1,3}\s*(request card|callback\b)|\*{0,2}(question|\u0432\u043e\u043f\u0440\u043e\u0441)\*{0,2}\s*:)/imu;

// The requests to the person in a final message: [{text, how}], how = question | please | need. byPerson: the
// person's own message of this turn ends with a question mark, so "please" and "let me know" answer it.
function plainAsks(message, byPerson = false, raw = false) {
  const text = String(message || '').replace(/```[\s\S]*?(```|$)/g, '\n').replace(/`[^`\n]*`/g, 'code').split('\n').filter(l => !/^\s*>/.test(l)).join('\n')
    .replace(/"[^"\n]{0,300}"|\u201c[^\u201d\n]{0,300}\u201d|\u00ab[^\u00bb\n]{0,300}\u00bb|\u201e[^\u201c\n]{0,300}\u201c/g, 'quote');
  const out = [];
  for (const para of text.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean).slice(-3)) {
    const parts = para.split(/(?<=[.?!])\s+|\n+/).map(s => s.replace(/^[\s>*_#\-\u2022\d.)]+/, '').replace(/[*_\s]+$/, '').trim()).filter(Boolean);
    parts.forEach((s, n) => {
      if (REPORTED.test(s)) return;
      if (/\?\)?$/.test(s) && n === parts.length - 1 && (Q_EN.test(s) || Q_RU.test(s))) out.push({text: s, how: 'question'});
      else if (byPerson || (!raw && WAITS_FOR_NOTHING.test(s))) return;
      else if (PLEASE.test(s) && !REFRAIN.test(s)) out.push({text: s, how: 'please'});
      else { const m = NEED.exec(s); if (m && !NOT_NEEDED.test(s.slice(0, m.index)) && !LATER.test(s)) out.push({text: s, how: 'need'}); }
    });
  }
  return out;
}

// The person's last own message: {text, at, latest}; latest is false when a message of another sender (another
// session, an event) came after it, as in a chat that other sessions drive.
function personTurn(file) {
  let last = {text: '', at: 0, latest: false};
  for (const e of file ? linesFrom(file, 0, 24 * 1024 * 1024) : []) {
    const t = typed(e);
    if (t && !/^<(command-|local-command)/.test(t)) last = {text: t, at: Date.parse(e.timestamp || '') || 0, latest: true};
    else if (e.type === 'user' && !e.isSidechain && e.origin && e.origin.kind && e.origin.kind !== 'human' && !isToolResult(e)) last.latest = false;
  }
  return last;
}

// The final message is what the reader gets: a send-back must not leave it without its report.
const AGAIN = 'Your last message must hold your whole answer again.';
// {decision, reason, text?, ask?} for the end of a turn; null when the message asks nothing.
function decideStop(input, delegate, cfg = {}, now = new Date()) {
  if (switchOn(cfg, 'ownerAskGate.off', now)) return null;
  const message = input.last_assistant_message;
  if (typeof message !== 'string' || !message.trim() || (delegate && CARD.test(message))) return null;
  const turn = personTurn(input.transcript_path), byPerson = turn.latest && /\?\s*$/.test(turn.text.trim()), refusal = REFUSAL.test(message) && GUARD.test(message);
  const all = plainAsks(message, byPerson, refusal), asks = all.filter(a => !SIGN_PAY.test(a.text));
  if (!all.length) return null;
  if (!asks.length) return {decision: 'pass', reason: 'a sign-in or payment only the person can make'};
  const first = asks[0].text.slice(0, 200);
  if (input.stop_hook_active) return {decision: 'pass', reason: 'a turn that a Stop hook continued ends'};
  if (delegate) return {decision: 'deny', reason: 'a delegate asks the person', text: `You are a delegate: do not ask the person ("${first}"). Send it as a question card to your parent with SendMessage (Question: <text>, sources_checked: <what you read>), then end. ${AGAIN}`};
  const me = {session: input.session_id, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID};
  if (refusal) {
    const before = recorded().find(r => r.step === 'refusal' && sameChat(r, me) && sameText(r.text, first));
    if (before) return {decision: 'deny', reason: 'a refusal reported again', text: `This refusal was reported already in this chat (${before.at}). Do not report it again and do not ask the person to act on it; go on with work that does not depend on it, and end the turn without the request. ${AGAIN}`};
    return {decision: 'allow', reason: 'a refusal reported once', ask: {text: first, step: 'refusal', case: 'protection', final: 'a refusal', undo: null, labels: []}};
  }
  if (recorded().some(r => r.session === input.session_id && !r.plain && Date.parse(r.at) >= turn.at && asks.some(a => sameText(r.text, a.text)))) return {decision: 'pass', reason: 'the wrap-up of this turn asked it'};
  const go = `End the turn without the request. ${AGAIN}`, shown = shownLabels(message);
  if (shown.length >= 2) return {decision: 'deny', reason: `labels shown to the person (${shown.join(', ')})`, text: labelsMessage(shown, go)};
  const fields = reasonsFor(asks.map(a => a.text), input.transcript_path, turn.at, true), lacks = missing(fields);
  if (lacks.length) {
    const names = lacks.join(', ');
    return {decision: 'deny', reason: `request in plain text without ${names}`, text: `Your final message asks the person ("${first}"), and it has no record of its reasons with ${names}. If the step can be undone, decide it yourself, record the choice and how to undo it, and go on. If it cannot, or you are not sure, do not take it: park it and go on with the rest. ${go} Only if it is truly one of the five cases, ask once: ${HOW}`};
  }
  const kase = caseOf(fields.case);
  const ask = {text: first, step: stepOf(fields.step), case: kase, final: finalStep(kase, first, fields), undo: fields.undo || null, labels: [], kind: kindOf(kase, first + ' ' + fields.step), proposes: PROPOSES.test(fields.setup || '')};
  const old = repeatOf(ask, me);
  if (old) return {decision: 'deny', reason: `repeats an open question (${old.step})`, text: `This question is open already, without an answer: asked ${old.at} as "${old.text.slice(0, 160)}" (step ${old.step}). ${go} Open questions are listed when the person asks what is waiting.`};
  const firstOfKind = ask.kind && !PROPOSES.test(fields.setup || '') && kindBefore(ask.kind);
  if (firstOfKind) return {decision: 'deny', reason: `a ${ask.kind} approval again`, text: kindMessage(ask.kind, firstOfKind, go)};
  return {decision: 'allow', reason: 'a request in plain text names its case and the search', ask};
}
function rememberStop(input, ask, now = new Date()) {
  const transcript = input.transcript_path || null;
  fs.mkdirSync(hooksDir(), {recursive: true});
  fs.appendFileSync(asksFile(), JSON.stringify({at: now.toISOString(), id: null, session: input.session_id || null, chat: process.env.CLAUDE_CODE_HOST_SESSION_ID || null, transcript, offset: transcript ? sizeOf(transcript) : 0, dialog: false, plain: true, ...ask}) + '\n');
}

function main() {
  run(HOOK, input => {
    if (input.hook_event_name === 'Stop') {
      const d = decideStop(input, delegateOf(input), config());
      if (!d) return;
      log(HOOK, input, d.decision, d.reason, {tool: 'Stop'});
      if (d.decision === 'allow' && d.ask) rememberStop(input, d.ask);
      if (d.decision === 'deny') process.stdout.write(JSON.stringify({decision: 'block', reason: d.text}));
      return;
    }
    const d = decide(input, delegateOf(input), config());
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name});
    if (d.decision === 'deny') deny(d.message); else remember(input, d.asks);
  });
}
if (require.main === module) main();

module.exports = {main, decide, decideStop, plainAsks, judge, ownWork, sameText, waitingList, listFor, finalStep, WAITING, CHECKLIST};
