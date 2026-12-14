#!/usr/bin/env node
'use strict';
// Hook · Ticket channel (PreToolUse on the inter-assistant message tool). An assistant talks to
// another assistant only with cards:
//   - a Request card (From → to, Request, Reply required); when a reply is required it carries the
//     Callback (a Callback row or section);
//   - a filled Callback (no `<… fill …>` placeholders left);
//   - a question card (JSON with request_id, question and a non-empty sources_checked).
// A Request card whose Request asks a question carries sources_checked.
// Config (.cadence/hooks/config.json, optional): ticketChannel.tools (default ["SendMessage"]),
// ticketChannel.scope ("all" assistants, the default, or "delegates").
const path = require('node:path');
const {run, delegateOf, deny, log, config, parentName} = require('./hook-lib.cjs');
const HOOK = 'ticket-channel';
const PKG = path.resolve(__dirname, '..');
const TEMPLATES = ['payload/docs/process/standards/agent-communication.md', 'payload/cadence-patterns/templates/callback-ticket.md', 'payload/cards/question-card.md'];

const row = (body, name) => {
  const m = new RegExp(`^\\|\\s*\\**(?:${name})\\**\\s*\\|(.*)\\|\\s*$`, 'mi').exec(body);
  return m ? m[1].trim() : null;
};

function questionCard(body) {
  let j; try { j = JSON.parse(body); } catch { return null; }
  if (!j || typeof j !== 'object' || !('question' in j)) return null;
  const missing = ['request_id', 'question'].filter(k => !j[k]);
  if (!Array.isArray(j.sources_checked) || j.sources_checked.length === 0) missing.push('sources_checked');
  return missing.length ? {ok: false, why: `question card lacks ${missing.join(', ')}`} : {ok: true, kind: 'question card'};
}

function check(body) {
  const b = String(body || '').trim();
  const q = questionCard(b);
  if (q) return q;
  const isRequest = /^#{1,3}\s*Request card\b/mi.test(b);
  const isCallback = /^#{1,3}\s*Callback\b/m.test(b);
  if (isCallback && !isRequest) {
    return /<[^>\n]*\bfill\b[^>\n]*>/i.test(b) ? {ok: false, why: 'the Callback still has unfilled <… fill …> placeholders'} : {ok: true, kind: 'callback'};
  }
  if (!isRequest) return {ok: false, why: 'the message is neither a Request card, a filled Callback nor a question card'};
  const missing = [['From → to', 'From\\s*(?:→|->)\\s*to'], ['Request', 'Request'], ['Reply required', 'Reply required']]
    .filter(([, re]) => row(b, re) === null).map(([n]) => n);
  if (missing.length) return {ok: false, why: `the Request card lacks the row(s) ${missing.join(', ')}`};
  if (row(b, 'Request').includes('?') && !/sources_checked/i.test(b)) return {ok: false, why: 'the Request asks a question but carries no sources_checked'};
  const replyRequired = /^yes\b/i.test(row(b, 'Reply required').replace(/\*/g, '').trim());
  const callback = (row(b, 'Callback') || '').replace(/[`*]/g, '').trim();
  if (replyRequired && !callback && !isCallback) return {ok: false, why: 'a reply is required but no Callback is attached'};
  return {ok: true, kind: 'request card'};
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
      '(From → to | Request | Reply required | Callback — attach the Callback when a reply is required; add sources_checked: <what you read> when you ask a question), ' +
      `as a filled "# Callback: resume …", or as a question card, then send it again${back}. Templates: ${tpl}.`};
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
