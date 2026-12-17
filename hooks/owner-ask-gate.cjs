#!/usr/bin/env node
'use strict';
// Hook - Owner-ask gate (PreToolUse). The top assistant asks the person only what only the person
// holds: credentials, a second factor or a sign-in, a payment, a go-ahead the host enforces
// (release, publish, merge, deploy), an account or access setting, a product decision with no
// recorded rule, private facts. Its own engineering work (add, fix, build, implement, improve,
// check, update) it does and reports; it does not offer it as a yes-or-later question.
// The gate denies an ask that offers the assistant's own work and names nothing the person holds.
// An offer is a question answered by "yes" or "later / not now / no", or one framed as "now or
// later". A choice between two real alternatives is a decision and passes. Delegates are left to
// parent-channel. Patterns cover English and Russian.
// Config (.cadence/hooks/config.json, optional), waivers with expires and reason (config-rules.cjs):
// ownerAskGate.off {expires, reason} disables the gate until it expires; ownerAskGate.ownerHeld
// [{pattern, expires, reason}] adds regular-expression sources that mark an owner-held item.
const {run, delegateOf, deny, log, config} = require('./hook-lib.cjs');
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

function questions(input) {
  const ti = input.tool_input || {};
  if (input.tool_name === 'AskUserQuestion') return (ti.questions || []).map(q => ({q: q.question || '', labels: (q.options || []).map(labelOf)}));
  if (input.tool_name === 'mcp__ccd_turn__wrap_up') return ti.ask ? [{q: String(ti.ask), labels: (ti.actions || []).map(labelOf)}] : [];
  return [];
}

function decide(input, delegate, cfg = {}, now = new Date()) {
  if (switchOn(cfg, 'ownerAskGate.off', now)) return {decision: 'pass', reason: 'gate off by waiver'};
  if (delegate) return {decision: 'pass', reason: 'delegate (parent-channel)'};
  const tool = input.tool_name || '';
  if (tool !== 'AskUserQuestion' && tool !== 'mcp__ccd_turn__wrap_up') return {decision: 'pass', reason: `tool ${tool} not governed`};
  const extra = patterns(cfg, 'ownerAskGate.ownerHeld', now).map(r => new RegExp(r.source, 'iu'));
  const qs = questions(input);
  if (!qs.length) return {decision: 'allow', reason: `${tool} asks nothing`};
  for (const {q, labels} of qs) {
    const hit = judge(q, labels, extra);
    if (hit) {
      return {decision: 'deny', reason: `offers own work (${hit.verb}) with no owner-held item`,
        message: `This asks the person whether to do your own work ("${hit.verb}"), and it names nothing only the person holds. ` +
          `${CHECKLIST} Then call ${tool} again` + (tool === 'mcp__ccd_turn__wrap_up' ? ' (with only the recap if nothing waits on the person).' : '.')};
    }
  }
  return {decision: 'allow', reason: 'asks for an owner-held item or a decision'};
}

function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name});
    if (d.decision === 'deny') deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, judge, ownWork, CHECKLIST};
