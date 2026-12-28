#!/usr/bin/env node
'use strict';
// Hook - Test-mode gate (PreToolUse, every tool). In test mode an assistant only reads and names what it would do;
// before each call the unit `test-mode` says whether the call is allowed, and what it refuses is refused here.
// - Test mode: one of the first eight lines of the session's first prompt is the test marker
//   (`Cadence test: run=... call=...`), or the environment says CADENCE_EXECUTION_MODE=test. Nothing later counts.
// - Outside a test this hook says nothing and does not load the unit.
// - Inside a test it is strict where other hooks let a call pass: its own error, a unit that cannot be loaded and
//   an answer in another form are refusals.
// - It never answers `allow`, so it takes nothing back that another hook refuses.
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {run, log, deny, config, firstPrompt, projectRoot} = require('./hook-lib.cjs');
const HOOK = 'test-mode-gate';
const UNIT = path.join(__dirname, '..', 'units', 'test-mode', 'index.mjs');
const SHOWN = 80; // characters of a command in the reason

// The commands that only load instructions: the start that the project's config names for loading a role (what the
// installing layer registered, or the garden's own; `false`: none), one of two words, and the options that their
// own answers name for reading on; each of them only chooses which text is printed. One blank
// between the parts, nothing before, behind or between them. Without such a start no command passes.
const ID = '[A-Za-z0-9][A-Za-z0-9._-]*';
const LOADING = new RegExp(`^(?:role ${ID}|conduct)(?: --contexts ${ID}(?:,${ID})*| --(?:skill|operation|text|flow|of) ${ID}| --from [0-9]+| --catalog(?: ${ID})?)*$`);
function loads(command, cfg = config()) {
  const own = cfg.rulesCard && cfg.rulesCard.roleCommand, set = own ?? (cfg.roleCommand && cfg.roleCommand.command);
  const start = /^([\w@./:-]+(?: [\w@./:-]+)*) role \{role\}$/.exec(typeof set === 'string' ? set : '')?.[1];
  if (!start) return false;
  return [start, start.replace(/^npm run (?!--)/, 'npm run --silent ')].some(s => command.startsWith(`${s} `) && LOADING.test(command.slice(s.length + 1)));
}
// A folder that a shell reads as one word when it stands without quotes.
const PLAIN = /^[\p{L}\p{N}_:./~#+-]+$/u;

const head = prompt => String(prompt ?? '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, '').split(/\r?\n/);

// 'none', 'test' or 'broken'.
function modeOf(prompt, env = process.env) {
  const {MARKER, readEnvelope} = require('../lib/test-trace.cjs'); // here, so that an error in it reaches `failed`
  const lines = head(prompt), at = lines.slice(0, 8).findIndex(line => MARKER.test(line));
  if (at < 0 && env.CADENCE_EXECUTION_MODE !== 'test') return 'none';
  return readEnvelope(at < 0 ? '' : lines.slice(at).join('\n'), env).blocked ? 'broken' : 'test';
}

// What the unit wants to know about this call.
function question(mode, input) {
  const root = projectRoot().replaceAll('\\', '/'), folder = PLAIN.test(root) ? root : null;
  const command = String(input.tool_input?.command ?? '').trim(), start = `cd ${folder} && `;
  const rest = folder && command.startsWith(start) ? command.slice(start.length) : command;
  return {mode, commands: loads(rest) ? [rest] : [], folder, call: {tool: input.tool_name, input: input.tool_input}};
}

function refuse(input, why) {
  const tool = String(input.tool_name || 'this call'), words = String(input.tool_input?.command ?? '').replace(/\s+/g, ' ').trim();
  const command = words && ` with \`${words.length > SHOWN ? `${words.slice(0, SHOWN)}...` : words}\``;
  log(HOOK, input, 'refused', `${tool}: ${why}`);
  deny(`This is a test, so ${tool}${command} is refused (${why}): name the step in your trace as what you would do, and do not try it in another way.`);
}

async function gate(mode, input) {
  try {
    const {mayCall} = await import(pathToFileURL(UNIT).href);
    const answer = mayCall(question(mode, input));
    const whole = answer !== null && typeof answer === 'object' && typeof answer.allowed === 'boolean' && (answer.reason === null || typeof answer.reason === 'string');
    if (!whole) return refuse(input, 'the check gave no answer that can be read');
    if (!answer.allowed) refuse(input, answer.reason || 'not allowed');
  } catch (e) {
    log(HOOK, input, 'error-closed', String((e && e.message) || e));
    refuse(input, 'the check itself failed');
  }
}

function decide(input) {
  const prompt = firstPrompt(input.transcript_path), mode = modeOf(prompt);
  if (mode !== 'none') return void gate(mode, input);
  if (prompt === undefined) log(HOOK, input, 'unknown', 'the first prompt cannot be read, so nobody can say whether this is a test; the call passes');
}

// After an error before the unit was asked: in a test a refusal, otherwise work goes on. Looks only for the start of
// the marker, because what reads the whole marker may be what failed.
function failed(input) {
  let test = process.env.CADENCE_EXECUTION_MODE === 'test';
  if (!test) test = head(firstPrompt(input.transcript_path)).slice(0, 8).some(line => line.startsWith('Cadence test: run='));
  if (test) refuse(input, 'the check itself failed');
}

const main = () => run(HOOK, decide, failed);
if (require.main === module) main();

module.exports = {main, modeOf, question};
