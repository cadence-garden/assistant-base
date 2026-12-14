'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const {scan, check} = require('../scripts/packed-leak-check.cjs');
const identity = {expected: 'New-Person <123456+New-Person@users.noreply.github.com>', historical: {identity: 'oldname <7654321+oldname@users.noreply.github.com>', upTo: '0'.repeat(40)}};
const cfg = allow => ({identity, allow: Object.fromEntries(allow.map(a => [a, 1]))});

test('this package passes the packed leak class', () => {
  assert.deepStrictEqual(check(path.resolve(__dirname, '..')), []);
});
test('noreply addresses, account ids, account URLs, scopes and names fail', () => {
  const hits = scan('a 999999+someone@users.noreply.github.com b github.com/someone c @someone/pkg d New-Person e oldname f 7654321', cfg([]));
  for (const re of [/noreply address/, /account id: 999999\+/, /GitHub account URL: github\.com\/someone/, /npm scope: @someone/, /account name: New-Person/, /account name: oldname/, /account id: 7654321/]) assert.ok(hits.some(h => re.test(h)), String(re));
});
test('only exact allowlisted strings are exempt', () => {
  const link = 'https://github.com/oldname/repo/blob/main/x.md';
  assert.deepStrictEqual(scan('see ' + link, cfg([link])), []);
  assert.ok(scan('see https://github.com/oldname/repo/blob/main/y.md', cfg([link])).length > 0);
  assert.ok(scan('see ' + link + ' and ' + link, cfg([link])).some(h => /allowlist count/.test(h)));
  assert.ok(scan('nothing here', cfg([link])).some(h => /occurs 0 times/.test(h)));
  assert.deepStrictEqual(scan('https://github.com/cadence-garden/x and @cadence-garden/gardener', cfg([])), []);
});

test('scope after a slash, subdomains and SSH remotes are caught', () => {
  const hits = scan('node_modules/@acme/pkg gist.github.com/someone www.github.com/someone git@github.com:someone/repo.git', cfg([]));
  for (const re of [/npm scope: @acme/, /gist\.github\.com\/someone/, /www\.github\.com\/someone/, /github\.com:someone/]) assert.ok(hits.some(h => re.test(h)), String(re));
  assert.deepStrictEqual(scan('https://docs.github.com/en/issues', cfg([])), []);
});
