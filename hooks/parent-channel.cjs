#!/usr/bin/env node
'use strict';
// Hook - Parent-only channel (PreToolUse). A delegate asks only its parent assistant, never the
// person: tools that put a question to the person are redirected to a Request card for the parent.
// The top assistant (no delegate marker) is untouched: its parent is the person.
// Config (.cadence/hooks/config.json, optional): parentChannel.askTools (tools that ask the person)
// and parentChannel.fieldTools ({tool: [fields that ask the person]}; the call passes without them).
const {run, delegateOf, deny, log, config, parentName} = require('./hook-lib.cjs');
const HOOK = 'parent-channel';
const DEFAULTS = {askTools: ['AskUserQuestion'], fieldTools: {mcp__ccd_turn__wrap_up: ['ask', 'actions', 'blocked']}};
const present = v => v !== undefined && v !== null && v !== false && v !== '' && !(Array.isArray(v) && v.length === 0);

function decide(input, delegate, cfg = {}) {
  if (!delegate) return {decision: 'pass', reason: 'top assistant'};
  const opts = {...DEFAULTS, ...(cfg.parentChannel || {})};
  const tool = input.tool_name || '';
  const to = parentName(delegate);
  if (opts.askTools.includes(tool)) {
    return {decision: 'redirect', reason: `${tool} from delegate`,
      message: `You are a delegate (role=${delegate.role}): you ask only your parent, never the person. ` +
        `Send this question to ${to} as a Request card via SendMessage ("## Request card" with From \u2192 to, Request, Reply required, ` +
        'and sources_checked listing what you already read). Then continue the work that does not depend on the answer.'};
  }
  const fields = (opts.fieldTools || {})[tool];
  if (fields) {
    const extra = fields.filter(k => present((input.tool_input || {})[k]));
    if (!extra.length) return {decision: 'allow', reason: `${tool} without person-facing fields`};
    return {decision: 'redirect', reason: `${tool} with ${extra.join(',')} from delegate`,
      message: `You are a delegate (role=${delegate.role}): call ${tool} without ${extra.join(', ')}. ` +
        `Put the question or decision in a Request card, or your result in the filled Callback, and send it to ${to} via SendMessage. Then call ${tool} again.`};
  }
  return {decision: 'pass', reason: `tool ${tool} not governed`};
}

function main() {
  run(HOOK, input => {
    const d = decide(input, delegateOf(input), config());
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name});
    if (d.decision === 'redirect') deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, DEFAULTS};
