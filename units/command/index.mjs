#!/usr/bin/env node
// Usage: <unit> <operation> [<file>] [--station <address>], in the folder of the project. One JSON comes out.
import { question } from './question.mjs';
import { need } from './station.mjs';

const UNITS = { question };

function read(words) {
  const plain = [];
  let station = null;
  for (let i = 0; i < words.length; i += 1) {
    if (words[i] === '--station') {
      need(station === null && words[i + 1], '--station: one address is needed');
      station = words[i += 1];
    } else { need(!words[i].startsWith('--'), `unknown option ${words[i]}`); plain.push(words[i]); }
  }
  const [unit, operation = null, file = null, ...more] = plain;
  need(Object.hasOwn(UNITS, unit ?? ''), `unknown unit ${unit ?? '(none)'}; use one of ${Object.keys(UNITS).join(', ')}`);
  need(!more.length, 'only one file can be given');
  return { unit, operation, file, station };
}

let out;
try {
  const { unit, ...call } = read(process.argv.slice(2));
  out = await UNITS[unit]({ root: process.cwd(), ...call });
} catch (error) {
  out = { ok: false, error: error.message };
  process.exitCode = 1;
}
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
