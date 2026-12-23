'use strict';
// The Publisher in toolshed/payload/ is a copy that follows its source. It changes only together with
// tests/toolshed-copy.lock.json, which the source's parity check writes after the copy has passed it.
// A change to these files without a new lock fails here.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(__dirname, 'toolshed-copy.lock.json'), 'utf8'));
const AREAS = ['agents/publisher', 'skills/publisher'];
const walk = (base, dir) => fs.readdirSync(path.join(base, dir), {withFileTypes: true})
  .flatMap(e => e.isDirectory() ? walk(base, path.join(dir, e.name)) : [path.join(dir, e.name).split(path.sep).join('/')]);
const hashes = base => Object.fromEntries(AREAS.flatMap(a => walk(base, a)).sort()
  .map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(base, f), 'utf8').replace(/\r\n/g, '\n')).digest('hex')]));

test('the Publisher copy matches its lock', () => {
  const base = path.join(root, lock.copy);
  const actual = hashes(base);
  assert.deepStrictEqual(Object.keys(actual), Object.keys(lock.files).sort(), 'the files of the copy changed without a new lock');
  for (const [file, sum] of Object.entries(lock.files)) assert.strictEqual(actual[file], sum, `${file} changed without a new lock`);
});

test('a changed sentence in the copy is caught', () => {
  const base = path.join(root, lock.copy);
  const core = 'agents/publisher/core.md';
  const changed = fs.readFileSync(path.join(base, core), 'utf8').replace('no workaround of a refusal, ', '');
  const sum = crypto.createHash('sha256').update(changed.replace(/\r\n/g, '\n')).digest('hex');
  assert.notStrictEqual(sum, lock.files[core]);
});

test('the copy carries no private part: no commit identity', () => {
  const base = path.join(root, lock.copy);
  for (const file of Object.keys(lock.files)) {
    assert.doesNotMatch(fs.readFileSync(path.join(base, file), 'utf8'), /commit identity/i, file);
  }
});
