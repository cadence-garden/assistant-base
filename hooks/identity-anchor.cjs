#!/usr/bin/env node
'use strict';
// Hook - Identity anchor. Models give early context less weight than recent context, so the top
// assistant's identity is restated where it is recent:
//   - SessionStart (startup, resume, compact): the identity block - who you are, the startup
//     resolution to run before the first substantive answer, and the instructions file;
//   - UserPromptSubmit, top assistant only: one identity line of at most 25 words.
// A delegate gets neither: its identity is in the rules card. At startup a delegate's marker is
// not visible yet, so the block names the marker that makes the session a delegate.
// The identity comes from .cadence/hooks/config.json, key `identity`, which the layer that owns
// the top assistant registers: {name, text, turn?, startup?, entry?, layer?}. Without it the hook
// does nothing. It names no product.
const {run, delegateOf, addContext, log, config} = require('./hook-lib.cjs');
const HOOK = 'identity-anchor';
const MAX_TURN_WORDS = 25;

const words = s => String(s).trim().split(/\s+/).filter(Boolean).length;

function turnLine(id) {
  const line = id.turn || `You are this project's ${id.name}; answer as the ${id.name}, never as the runtime, its product or the model.`;
  return words(line) <= MAX_TURN_WORDS ? line : `You are this project's ${id.name}; answer as it.`;
}

function block(id) {
  return [
    `Identity: ${id.text || turnLine(id)}`,
    'This holds unless the first message of this session opens, after any text the app puts before it, with a "Cadence delegate:" line; then you are that delegate.',
    ...(id.startup ? [`Before your first substantive answer, run ${id.startup} and read what it returns. A session that opens with that line runs the command its task or its rules card names instead, not this one.`] : []),
    ...(id.entry ? [`Your instructions: ${id.entry}.`] : []),
  ].join('\n');
}

function decide(input, delegate, cfg = {}) {
  const id = cfg.identity;
  if (!id || typeof id !== 'object' || !id.name) return {decision: 'pass', reason: 'no identity registered'};
  if (delegate) return {decision: 'pass', reason: 'delegate; identity is in the rules card'};
  if (input.hook_event_name === 'SessionStart') return {decision: 'inject', reason: `SessionStart:${input.source || 'startup'}`, text: block(id)};
  if (input.hook_event_name === 'UserPromptSubmit') return {decision: 'inject', reason: 'UserPromptSubmit', text: turnLine(id)};
  return {decision: 'pass', reason: `event ${input.hook_event_name}`};
}

// The block is logged; the per-turn line is not, to keep the log to decisions that matter.
function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    if (d.decision !== 'inject') return;
    if (input.hook_event_name === 'SessionStart') log(HOOK, input, d.decision, d.reason, {event: input.hook_event_name});
    addContext(input.hook_event_name, d.text);
  });
}
if (require.main === module) main();

module.exports = {main, decide, block, turnLine, MAX_TURN_WORDS};
