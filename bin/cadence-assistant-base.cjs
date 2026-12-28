#!/usr/bin/env node
'use strict';
process.stdout.on('error', error => { if (error.code === 'EPIPE') process.exit(0); throw error; });
const [command = 'info', value, ...flags] = process.argv.slice(2);
const print = result => console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
const COMMANDS = 'info, path <resource>, verify, capabilities, context <id>, patterns, ticket-check <card.json> <ticket.md>, size-check <context-map.json> [root], question <operation> [<file.json>] --station <address>, inbox | helper | effect <operation> [<file.json>] [--station <address>] [--sender <address>] [--order <requestId>], release <adopt | which> <file.json>, python [<script.py> [args...]]';
if (command === 'python') {
  // python: which interpreter the package's scripts use (exit 1 when none fits);
  // python <script.py> [args...]: runs the script with it and returns its exit status.
  const py = require('../lib/python-runtime.cjs');
  if (value === undefined) { const found = py.findPython(); print(found); if (!found.ok) process.exitCode = 1; }
  else process.exitCode = py.runPython(value, flags);
} else if (['question', 'inbox', 'helper', 'effect', 'release'].includes(command)) {
  // question, inbox, helper, effect <operation> [<file.json>] [--station <address>] ...: units/command, which prints one JSON and sets the exit status itself.
  import('../units/command/index.mjs').catch(error => { print({ok: false, error: `the command ${command} cannot be loaded: ${error.message}`}); process.exitCode = 1; });
} else if (command === 'ticket-check') {
  // ticket-check <card.json> <ticket.md>: card gate; exit 0 ok, 1 missing field, 2 path out of scope.
  const fs = require('node:fs');
  try {
    const result = require('../lib/ticket-check.cjs').ticketCheck(JSON.parse(fs.readFileSync(value, 'utf8')), fs.readFileSync(flags[0], 'utf8'));
    print(result); process.exitCode = result.exit;
  } catch (error) { print({ok: false, error: error.message}); process.exitCode = 1; }
} else if (command === 'size-check') {
  // size-check <context-map.json> [root]: core and module bytes against their budgets; exit 1 on overrun.
  try { const result = require('../lib/ticket-check.cjs').sizeCheck(flags[0] || process.cwd(), value); print(result); if (!result.ok) process.exitCode = 1; }
  catch (error) { print({ok: false, error: error.message}); process.exitCode = 1; }
} else try {
  const plant = require('../index.cjs');
  const result = command === 'path' ? plant.resource(value) : command === 'verify' ? plant.verify() : command === 'capabilities' ? plant.capabilities() : command === 'context' ? plant.context(value) : command === 'info' ? plant.manifest() : command === 'patterns' ? plant.patterns() : null;
  if (result === null) throw Error('Commands: ' + COMMANDS);
  print(result);
  if (command === 'verify' && !result.valid) process.exitCode = 1;
} catch (error) { console.error(error.message); process.exitCode = 1; }
