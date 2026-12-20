#!/usr/bin/env node
'use strict';
// Hook - Rules card (UserPromptSubmit; SessionStart startup|compact). Context only; never blocks.
// A delegate gets its communication rules in front of it at every turn, including a turn that a
// message from another session starts (UserPromptSubmit fires for it) and after compaction.
// Config (.cadence/hooks/config.json, optional): rulesCard.lines - project lines appended to the
// card (for example a commit identity). The command that loads a role, with {role} in it:
// roleCommand.command, registered by the installing layer; the garden's own rulesCard.roleCommand comes
// first (false: no command). roleCommand.roles lists the installed roles; a role that is
// not on it gets the card without the command, but only while roleCommand.rolesFrom (file -> sha256: what
// the list was made from) still matches. After an install nobody is left without the command. A role that is not
// on it may be a custom assistant of the garden (.cadence/custom/agents/<role>/core.md): the card then names
// that file, or the command when the folder has a context-map.json, because the command then loads it. The card stays at most 10 lines; the log says how many were cut.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {run, delegateOf, addContext, log, config, parentName, projectRoot} = require('./hook-lib.cjs');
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

// Role and operation come from message text, so only plain ids get into a command.
const ID = /^[a-z0-9][a-z0-9.-]*$/;
const HANDOFF = 'Read the handoff and its sources before asking anything.';
const commandOf = (d, command) => command.trim().replace(/\s+/g, ' ').replaceAll('{role}', () => d.role) + (ID.test(d.operation || '') ? ` --operation ${d.operation}` : '');
function roleLine(d, command, where, custom) {
  if (!ID.test(d.role || '')) return [];
  if (typeof command !== 'string' || !command.trim()) return custom ? [`- Before your first action read ${custom}: it says who you are. ${HANDOFF}`] : [];
  const run = commandOf(d, command);
  return [`- Before your first action run${where ? ` in ${where}` : ''}: ${run} (in test mode too: it only prints text and changes nothing; and then every command its answer tells you to run; if it does not know this role, ${custom ? `read ${custom} first` : 'your brief is enough'}). ${HANDOFF}`];
}

// The command shares the line of the handoff, so it takes no line from the garden.
function cardLines(d, extra = [], command = null, where = null, custom = null) {
  const role = roleLine(d, command, where, custom);
  const lines = [
    `You are ${d.role}, a delegate of ${d.parent || 'your parent assistant'}; answer as ${d.role}, not as the top assistant. Delegate rules:`,
    ...role,
    `- Talk only to ${parentName(d)}, and only with cards: a Request card, a filled Callback or a question card, sent with SendMessage.`,
    ...(role.length ? [] : [`- ${HANDOFF}`]),
    '- A question goes up as a question card: Question: <text> and sources_checked: <what you read>.',
    '- Work you hand on goes down as a Request card, with the Callback attached when a reply is required.',
    '- Reply with the Callback you were given, filled in: keep its heading and every field, and put your answer in place of each you-fill placeholder. A question goes separately, as its own question card.',
    '- Never end a turn "waiting" unless something real is running; otherwise finish or return the filled Callback.',
  ];
  return [...lines, ...extra.map(l => `- ${String(l).replace(/^[-\s]+/, '')}`)];
}
const card = (d, extra, command) => cardLines(d, extra, command).slice(0, MAX_LINES).join('\n');

const listHolds = (from, garden) => {
  const files = from && typeof from === 'object' ? Object.entries(from) : [];
  try { return files.length > 0 && files.every(([f, sha]) => crypto.createHash('sha256').update(fs.readFileSync(path.resolve(garden, f))).digest('hex') === sha); } catch { return false; }
};
// A file of a custom assistant, from the garden; null without it.
function customFile(role, garden, name) {
  const file = `.cadence/custom/agents/${role}/${name}`;
  try { return ID.test(role || '') && fs.statSync(path.join(garden, file)).isFile() ? file : null; } catch { return null; }
}
// A custom assistant that the garden's command can load: it has a context map.
const loadable = (role, garden) => Boolean(customFile(role, garden, 'context-map.json'));
const ownCommand = cfg => { const own = cfg.rulesCard && cfg.rulesCard.roleCommand; return own === null ? undefined : own; };
// Why it is not certain that the garden's command knows this role; null when it is: the role is on the
// current list of installed roles, or it is a custom assistant that the command can load.
function uncertain(cfg, role, garden) {
  const {roles, rolesFrom} = cfg.roleCommand || {};
  if (loadable(role, garden)) return null;
  if (!Array.isArray(roles) || !roles.includes(role)) return 'the role is not on the list of installed roles';
  return listHolds(rolesFrom, garden) ? null : 'the list of installed roles is not current';
}
function roleCommand(cfg, role, garden) {
  const own = ownCommand(cfg), {command, roles, rolesFrom} = cfg.roleCommand || {};
  if (own !== undefined) return own;
  return Array.isArray(roles) && !roles.includes(role) && !loadable(role, garden) && listHolds(rolesFrom, garden) ? null : command;
}
// The core of a custom assistant, as a session in `where` opens it; null for an installed role.
function customRole(cfg, role, garden, where) {
  const {roles} = cfg.roleCommand || {}, file = Array.isArray(roles) && roles.includes(role) ? null : customFile(role, garden, 'core.md');
  return file && (where ? `${where}/` : '') + file;
}
// A session in a folder of the garden (the sole writer's) runs the garden's command in the garden.
function gardenElsewhere(env = process.env) {
  const garden = path.resolve(projectRoot(env)), start = path.resolve(env.CLAUDE_PROJECT_DIR || process.cwd());
  return garden === start ? null : garden.split(path.sep).join('/');
}

function decide(input, delegate, cfg = {}, where = null, garden = projectRoot()) {
  if (!delegate) return {decision: 'pass', reason: 'top assistant'};
  const lines = cardLines(delegate, gardenLines(cfg.rulesCard), roleCommand(cfg, delegate.role, garden), where, customRole(cfg, delegate.role, garden, where)), cut = Math.max(0, lines.length - MAX_LINES);
  const command = roleCommand(cfg, delegate.role, garden), named = roleLine(delegate, command).length > 0;
  return {decision: 'inject', ...(named ? {command: commandOf(delegate, command), role: delegate.role} : {}), reason: `${input.hook_event_name}${input.source ? ':' + input.source : ''}`,
    text: lines.slice(0, MAX_LINES).join('\n'), ...(cut ? {cut} : {})};
}

// Only injections and errors are logged; an ordinary turn of the top assistant leaves no trace here.
function main() {
  run(HOOK, input => {
    const where = gardenElsewhere(), d = decide(input, delegateOf(input), config(), where);
    if (d.decision !== 'inject') {
      // The top assistant: when the person asks what is waiting, the whole list of open questions.
      const list = input.hook_event_name === 'UserPromptSubmit' ? require('./owner-ask-gate.cjs').listFor(input, config()) : null;
      if (list) { log(HOOK, input, 'inject', `list of ${list.count} open questions`, {event: input.hook_event_name}); addContext(input.hook_event_name, list.text); }
      return;
    }
    log(HOOK, input, d.decision, d.reason, {event: input.hook_event_name, ...(d.cut ? {linesCut: d.cut} : {})});
    addContext(input.hook_event_name, d.text);
    // For the hook that sends a delegate back once when it never ran this command.
    if (d.command) require('./role-return.cjs').remember(input, d.role, d.command, where);
  });
}
if (require.main === module) main();

module.exports = {main, decide, card, gardenLines, uncertain, ownCommand, MAX_LINES};
