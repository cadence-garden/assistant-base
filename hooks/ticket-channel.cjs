#!/usr/bin/env node
'use strict';
// Hook - Ticket channel (PreToolUse on the inter-assistant message tool). An assistant talks to
// another assistant only with cards:
//   - a Request card (From -> to or Initiator and Receiver, Request, Reply required); when a reply is required it carries the
//     Callback (a Callback row or section);
//   - a filled Callback (no field still holding its placeholder);
//   - a question card (JSON with request_id, question and sources_checked, or a "Question card"
//     with Question and sources_checked fields).
// Fields may be table rows or "Label: value" lines: the hook checks what a card carries, not its layout.
// A Request card whose Request asks a question carries sources_checked.
// Config (.cadence/hooks/config.json, optional): ticketChannel.tools (default ["SendMessage"]),
// ticketChannel.scope ("all" assistants, the default, or "delegates").
const path = require('node:path');
const {run, delegateOf, deny, log, config, parentName} = require('./hook-lib.cjs');
const HOOK = 'ticket-channel';
const PKG = path.resolve(__dirname, '..');
const TEMPLATES = ['payload/docs/process/standards/agent-communication.md', 'payload/cadence-patterns/templates/callback-ticket.md', 'payload/cards/question-card.md'];

// A card field: a table row "| Label | value |" or a line "Label: value" (bold allowed). Layout is
// free; the card must carry the fields.
const field = (body, name) => {
  const m = new RegExp(`^\\|\\s*\\**(?:${name})\\**(?:\\s*\\([^)\\n]*\\))?\\s*\\|(.*)\\|\\s*$`, 'mi').exec(body)
    || new RegExp(`^[\\s>*-]*\\**(?:${name})\\**(?:\\s*\\([^)\\n]*\\))?\\s*:\\**\\s*(.+)$`, 'mi').exec(body);
  return m ? m[1].replace(/\*\*/g, '').trim() : null;
};
const firstLine = b => (b.split('\n').find(l => l.trim()) || '').replace(/^[#\s*]+/, '');
// A label anywhere in the text, for one-paragraph cards ("Question card. Question: ... sources_checked: ...").
const inline = (body, name) => new RegExp(`(?:^|[\\s.;(|*])(?:${name})\\**\\s*:\\**\\s*\\S`, 'i').test(body);
// Unfilled: a field whose whole value is still a placeholder such as `<you fill>`. Prose that
// quotes a placeholder (a rule, an error text) is not a field value and does not count.
const PLACEHOLDER = /^<[^>\n]*\bfill\b[^>\n]*>\.?$/i;
const values = b => b.split('\n').flatMap(l => {
  if (/^\s*\|/.test(l)) return l.split('|').slice(2, -1);
  const m = /^[\s>*-]*\*\*[^*\n]+?:?\*\*:?\s*(.*)$/.exec(l) || /^[\s>-]*[A-Za-z][\w ,()'-]{0,60}:\s*(.*)$/.exec(l);
  return m ? [m[1]] : [l];
}).map(v => v.replace(/[`*]/g, '').trim());
const filled = b => !values(b).some(v => PLACEHOLDER.test(v));
// The text under a heading such as "## Result of the delegated work", up to the next heading.
const section = (body, name) => {
  const m = new RegExp(`^#{1,4}[ \\t]*(?:${name})[^\\n]*\\n([\\s\\S]*?)(?=^#{1,4}[ \\t]|$(?![\\s\\S]))`, 'mi').exec(body);
  return m ? m[1].replace(/[`*]/g, '').trim() : null;
};
// The template's own text, still in angle brackets; a bare link in them is an answer.
const untouched = v => /^<(?!https?:)[^>]*>\.?$/i.test(v);

function questionCard(body) {
  let j; try { j = JSON.parse(body); } catch { j = undefined; }
  if (j && typeof j === 'object' && 'question' in j) {
    const missing = ['request_id', 'question'].filter(k => !j[k]);
    if (!Array.isArray(j.sources_checked) || j.sources_checked.length === 0) missing.push('sources_checked');
    return missing.length ? {ok: false, why: `question card lacks ${missing.join(', ')}`} : {ok: true, kind: 'question card'};
  }
  // Titled "Question card", or opening with its Question field.
  if (!/^question (?:escalation )?card\b|^question\s*:/i.test(firstLine(body))) return null;
  const missing = [['Question', 'Question'], ['sources_checked', 'sources[_ ]checked']].filter(([, re]) => !field(body, re) && !inline(body, re)).map(([n]) => n);
  return missing.length ? {ok: false, why: `question card lacks ${missing.join(', ')}`} : {ok: true, kind: 'question card'};
}

// A Request card names sender and receiver, the request and whether a reply is due; when it is,
// the Callback travels with it. A question inside a Request carries sources_checked.
function requestCard(b) {
  const fromTo = field(b, 'From\\s*(?:\u2192|->)\\s*to') || /\bfrom\s*:?\s*\S.*?(?:\u2192|->)\s*(?:to\s*:?\s*)?\S/i.test(firstLine(b)) || (field(b, 'From|Initiator|Caller') && field(b, 'To|Receiver|Recipient'));
  const request = field(b, 'Request|Goal|Task|What is needed[^|:]*');
  const reply = field(b, 'Reply required');
  const callback = field(b, 'Callback') || (/^#{1,3}\s*Callback\b/m.test(b) ? 'section' : null);
  const missing = [['From \u2192 to (or Initiator and Receiver)', fromTo], ['Request', request], ['Reply required (or the Callback)', reply || callback]].filter(([, v]) => !v).map(([n]) => n);
  if (missing.length) return {ok: false, why: `the Request card lacks ${missing.join(', ')}`};
  if (request.includes('?') && !/sources[_ ]checked/i.test(b)) return {ok: false, why: 'the Request asks a question but carries no sources_checked'};
  const replyRequired = reply ? /^\W*yes\b/i.test(reply) : true;
  const attached = callback && callback.replace(/[`*]/g, '').trim();
  if (replyRequired && !attached) return {ok: false, why: 'a reply is required but no Callback is attached'};
  return {ok: true, kind: 'request card', replyRequired};
}

function check(body) {
  const b = String(body || '').trim();
  const q = questionCard(b);
  if (q) return q;
  const head = firstLine(b);
  if (/^request card\b/i.test(head) || /^#{1,3}\s*Request card\b/mi.test(b)) return requestCard(b);
  if (/^callback\b/i.test(head) || /^#{1,3}\s*Callback\b/m.test(b)) {
    if (!filled(b)) return {ok: false, why: 'the Callback still has a field whose value is the you-fill placeholder'};
    const under = ['Result', 'Outcome'].map(n => section(b, n)).filter(v => v !== null);
    if (under.some(untouched)) return {ok: false, why: 'the Callback still has the template text under Result or Outcome'};
    if (!under.some(Boolean) && !field(b, 'Result[^|:]*|Outcome[^|:]*') && !inline(b, 'Result[^|:\\n]{0,40}|Outcome[^|:\\n]{0,40}')) return {ok: false, why: 'the Callback has no Result or Outcome field'};
    return {ok: true, kind: 'callback'};
  }
  return {ok: false, why: 'the message is neither a Request card, a filled Callback nor a question card'};
}

function decide(input, delegate, cfg = {}) {
  const opts = {tools: ['SendMessage'], scope: 'all', ...(cfg.ticketChannel || {})};
  if (!opts.tools.includes(input.tool_name)) return {decision: 'pass', reason: `tool ${input.tool_name} not governed`};
  if (!delegate && opts.scope === 'delegates') return {decision: 'pass', reason: 'top assistant; scope delegates'};
  const ti = input.tool_input || {};
  const body = ti.message ?? ti.body ?? ti.content;
  if (!body) return {decision: 'allow', reason: 'no message body'};
  const c = check(typeof body === 'string' ? body : JSON.stringify(body));
  if (c.ok) return {decision: 'allow', reason: `valid ${c.kind}`};
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const tpl = TEMPLATES.map(t => path.relative(root, path.join(PKG, t)).replaceAll('\\', '/')).join(', ');
  const back = delegate ? ` to ${parentName(delegate)}` : '';
  return {decision: 'redirect', reason: c.why,
    message: `Assistants talk to each other only with cards: ${c.why}. Rewrite the body as a "## Request card" table ` +
      '(From \u2192 to | Request | Reply required | Callback \u2014 attach the Callback when a reply is required; add sources_checked: <what you read> when you ask a question), ' +
      `as a filled "# Callback: resume \u2026", or as a question card, then send it again${back}. Templates: ${tpl}.`};
}

function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, to: (input.tool_input || {}).to});
    if (d.decision === 'redirect') deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, check};
