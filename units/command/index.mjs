#!/usr/bin/env node
// Usage: <unit> <operation> [<file.json>] [--station <address>] [--sender <address>] [--order <requestId>], in the folder of
// the project. One JSON comes out. New in `question`: the operations `permission` and `permission-entry`.
import { question } from './question.mjs';
import { release } from './release.mjs';
import { need } from './station.mjs';
import { NAMES, call, optionsOf } from './units.mjs';

const UNITS = ['question', 'release', ...NAMES];
const OPTIONS = ['station', 'sender', 'order'];

function read(words) {
  const plain = [], given = {};
  for (let i = 0; i < words.length; i += 1) {
    if (!words[i].startsWith('--')) { plain.push(words[i]); continue; }
    const name = words[i].slice(2), value = words[i + 1];
    need(OPTIONS.includes(name), `unknown option ${words[i]}`);
    need(value && !value.startsWith('--') && !Object.hasOwn(given, name), `${words[i]}: one value is needed`);
    given[name] = value;
    i += 1;
  }
  const [unit, operation = null, file = null, ...more] = plain;
  need(UNITS.includes(unit), `unknown unit ${unit ?? '(none)'}; use one of ${UNITS.join(', ')}`);
  need(!more.length, 'only one file can be given');
  const { station = null, ...options } = given;
  for (const name of Object.keys(options)) need(optionsOf(unit, operation).includes(name), `--${name}: ${unit} ${operation ?? ''} does not have this option`);
  return { unit, operation, file, station, options };
}

let out;
try {
  const { unit, options, ...rest } = read(process.argv.slice(2)), root = process.cwd();
  out = unit === 'question' ? await question({ root, ...rest }) : unit === 'release' ? await release({ root, ...rest }) : await call({ root, unit, options, ...rest });
} catch (error) {
  out = { ok: false, error: error.message };
  process.exitCode = 1;
}
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
