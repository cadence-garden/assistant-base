#!/usr/bin/env node
'use strict';
// Hook - Rules card (UserPromptSubmit; SessionStart startup|compact). Context only; never blocks.
// A delegate gets its communication rules in front of it at every turn, including a turn that a
// message from another session starts (UserPromptSubmit fires for it) and after compaction.
// Config (.cadence/hooks/config.json, optional): rulesCard.lines - project lines appended to the
// card (for example a commit identity). The card stays at most 10 lines.
const {run, delegateOf, addContext, log, config, parentName} = require('./hook-lib.cjs');
const HOOK = 'rules-card';
const MAX_LINES = 10;

// The card holds only the contract's generic rules. Garden-specific lines come from the garden's
// config and are left out when it has none: rulesCard.writeChannel ("External writes go only
// through <it>."), rulesCard.commitIdentity ("Commits: author <it>, no trailers.") and rulesCard.lines.
function gardenLines(rc = {}) {
  return [
    ...(rc.writeChannel ? [`External writes go only through ${rc.writeChannel}.`] : []),
    ...(rc.commitIdentity ? [`Commits: author ${rc.commitIdentity}, no trailers.`] : []),
    ...(Array.isArray(rc.lines) ? rc.lines : []),
  ];
}

function card(d, extra = []) {
  const lines = [
    `You are ${d.role}, a delegate of ${d.parent || 'your parent assistant'}; answer as ${d.role}, not as the top assistant. Delegate rules:`,
    `- Talk only to ${parentName(d)}, and only with cards: a Request card, a filled Callback or a question card, sent with SendMessage.`,
    '- Read the handoff and its sources before asking anything.',
    '- A question goes up as a question card: Question: <text> and sources_checked: <what you read>.',
    '- Work you hand on goes down as a Request card, with the Callback attached when a reply is required.',
    '- Reply with the Callback you were given, filled in: keep its heading and every field, and put your answer in place of each you-fill placeholder. A question goes separately, as its own question card.',
    '- Never end a turn "waiting" unless something real is running; otherwise finish or return the filled Callback.',
  ];
  return [...lines, ...extra.map(l => `- ${String(l).replace(/^[-\s]+/, '')}`)].slice(0, MAX_LINES).join('\n');
}

function decide(input, delegate, cfg = {}) {
  if (!delegate) return {decision: 'pass', reason: 'top assistant'};
  return {decision: 'inject', reason: `${input.hook_event_name}${input.source ? ':' + input.source : ''}`,
    text: card(delegate, gardenLines(cfg.rulesCard))};
}

// Only injections and errors are logged; an ordinary turn of the top assistant leaves no trace here.
function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    if (d.decision !== 'inject') {
      // The top assistant: when the person asks what is waiting, the whole list of open questions.
      const list = input.hook_event_name === 'UserPromptSubmit' ? require('./owner-ask-gate.cjs').listFor(input, config()) : null;
      if (list) { log(HOOK, input, 'inject', `list of ${list.count} open questions`, {event: input.hook_event_name}); addContext(input.hook_event_name, list.text); }
      return;
    }
    log(HOOK, input, d.decision, d.reason, {event: input.hook_event_name});
    addContext(input.hook_event_name, d.text);
  });
}
if (require.main === module) main();

module.exports = {main, decide, card, gardenLines, MAX_LINES};
