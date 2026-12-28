'use strict';
// Runs the test sets under tests/sets/. Their tests were written from the cards, apart from the program,
// and take the program as SUBJECT. Usage: node scripts/sets.cjs [<set> ...]
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..'), SETS = path.join(ROOT, 'tests', 'sets');
const SUBJECTS = {
  approval: 'hooks/owner-approval.cjs',
  permission: 'units/command/index.mjs',
  question: 'bin/cadence-assistant-base.cjs',
  'shell-signs': 'hooks/shell-sign-gate.cjs',
  'test-mode': 'hooks/test-mode-gate.cjs',
  'unit-commands': 'bin/cadence-assistant-base.cjs',
};
// A set that also calls a unit itself gets its place as UNIT.
const UNITS = {permission: 'units/question/index.mjs'};

const there = fs.readdirSync(SETS, {withFileTypes: true}).filter(e => e.isDirectory()).map(e => e.name);
const wanted = process.argv.slice(2), sets = wanted.length ? wanted : there;
const stop = why => { console.error(why); process.exit(2); };
for (const set of sets) if (!there.includes(set)) stop(`no such set: ${set}; there are ${there.join(', ')}`);
for (const set of there) if (!SUBJECTS[set]) stop(`tests/sets/${set}: no program is named for it in scripts/sets.cjs`);
for (const set of Object.keys(SUBJECTS)) if (!there.includes(set)) stop(`tests/sets/${set}: this folder is missing, but scripts/sets.cjs names a program for it`);

const red = [];
for (const set of sets) {
  const folder = path.join(SETS, set), files = fs.readdirSync(folder).filter(f => f.endsWith('.test.mjs')).map(f => path.join(folder, f));
  console.log(`\n${set}: ${SUBJECTS[set]}`);
  if (!files.length) { console.error('no test file'); red.push(set); continue; }
  const {status} = spawnSync(process.execPath, ['--test', ...files], {stdio: 'inherit', env: {...process.env, SUBJECT: path.join(ROOT, SUBJECTS[set]), ...(UNITS[set] && {UNIT: path.join(ROOT, UNITS[set])})}});
  if (status !== 0) red.push(set);
}
console.log(red.length ? `\nred: ${red.join(', ')}` : `\n${sets.length} sets green`);
process.exit(red.length ? 1 : 0);
