'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const {findCyrillic, check} = require('../scripts/english-only.cjs');
const {scan} = require('../scripts/packed-leak-check.cjs');
const script = path.join(__dirname, '..', 'scripts', 'english-only.cjs');

// Built from escapes, so this file itself stays free of Cyrillic.
const planted = 'create ' + String.fromCharCode(0x0441, 0x0430, 0x0434);

test('this repository has no Cyrillic in its tracked text files', () => {
  assert.deepStrictEqual(check(path.join(__dirname, '..')), []);
});

test('a planted Cyrillic string fails the gate, with file, line and column', () => {
  assert.deepStrictEqual(findCyrillic('plain English\n' + planted), [{line: 2, column: 8}, {line: 2, column: 9}, {line: 2, column: 10}]);
  assert.deepStrictEqual(findCyrillic('caf\u00e9, na\u00efve: Latin letters pass'), []);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-only-'));
  const git = (...a) => execFileSync('git', a, {cwd: dir, encoding: 'utf8'});
  git('init', '-q');
  fs.writeFileSync(path.join(dir, 'clean.md'), 'English only.\n');
  fs.writeFileSync(path.join(dir, 'route.mjs'), `export const phrases = ['${planted}'];\n`);
  fs.writeFileSync(path.join(dir, 'untracked.md'), planted);
  git('add', 'clean.md', 'route.mjs');
  assert.deepStrictEqual(check(dir), ['route.mjs:1:33: Cyrillic character', 'route.mjs:1:34: Cyrillic character', 'route.mjs:1:35: Cyrillic character']);
  const r = spawnSync(process.execPath, [script, '--root', dir], {encoding: 'utf8'});
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, /^FAIL route\.mjs:1:33: Cyrillic character/);
  assert.doesNotMatch(r.stderr + r.stdout, /[\u0400-\u04ff]/, 'the report never echoes the text');
  fs.writeFileSync(path.join(dir, 'route.mjs'), "export const phrases = ['create a garden'];\n");
  assert.strictEqual(spawnSync(process.execPath, [script, '--root', dir]).status, 0);
});

test('the packed-content check flags non-English script too', () => {
  const identity = {expected: 'nobody-here <1+nobody-here@users.noreply.github.com>'};
  assert.deepStrictEqual(scan(planted, {identity}), ['non-English script: 3 letters, first at offset 7']);
  assert.deepStrictEqual(scan('Greek ' + String.fromCharCode(0x03b1), {identity}), ['non-English script: 1 letters, first at offset 6']);
  assert.deepStrictEqual(scan('caf\u00e9 \u2192 na\u00efve \u2014 \u2264 3', {identity}), []);
});
