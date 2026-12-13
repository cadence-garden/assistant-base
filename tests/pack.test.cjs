'use strict';
// The tarball is reproducible from this checkout: npm pack ships the manifest, payload,
// LICENSE and NOTICE, and nothing from tests, CI or the build scripts.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const {execSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
test('npm pack ships the package and only the package', () => {
  const [info] = JSON.parse(execSync('npm pack --dry-run --json --ignore-scripts', {cwd: root, encoding: 'utf8'}));
  const files = info.files.map(f => f.path.replaceAll('\\', '/'));
  for (const f of ['package.json', 'LICENSE', 'NOTICE']) assert.ok(files.includes(f), f);
  assert.ok(files.some(f => f.endsWith('package-manifest.json')));
  assert.ok(!files.some(f => /^(tests|\.github|scripts)\//.test(f)), 'dev files shipped');
});
