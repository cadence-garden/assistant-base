'use strict';
// Neutral distribution checks: shipped files carry no machine paths, credentials or
// registry tokens, and every dependency is a public package.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const walk = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]);
const shipped = pkg.files.flatMap(f => { const p = path.join(root, f); return fs.existsSync(p) ? (fs.statSync(p).isDirectory() ? walk(p) : [p]) : []; });
const RULES = [
  ['absolute Windows path', /\b[A-Za-z]:\\(?:Users|Work|home)\\/],
  ['absolute home path', /(?:^|[\s"'(])\/(?:Users|home)\/[a-z]/],
  ['registry auth token', /_authToken|npm\.pkg\.github\.com/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
test('shipped files carry no machine paths or credentials', () => {
  const hits = [];
  for (const f of shipped) { const t = fs.readFileSync(f, 'utf8'); for (const [id, re] of RULES) if (re.test(t)) hits.push(id + ': ' + path.relative(root, f)); }
  assert.deepStrictEqual(hits, []);
});
test('dependencies are public packages only', () => {
  for (const name of Object.keys({...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies})) assert.ok(name.startsWith('@cadence-garden/') || name === 'semver', name);
});
test('licence and notice ship with the package', () => {
  assert.strictEqual(pkg.license, 'Apache-2.0');
  for (const f of ['LICENSE', 'NOTICE']) { assert.ok(pkg.files.includes(f)); assert.ok(fs.existsSync(path.join(root, f))); }
});
test('package manifests match the payload', () => {
  const r = require('node:child_process').spawnSync(process.execPath, [path.join(root, 'scripts/rehash.cjs'), '--check'], {encoding: 'utf8'});
  assert.strictEqual(r.status, 0, r.stderr);
});
test('no file in the repository carries private tracker references', () => {
  // Any word followed by a hash and an issue number; file anchors and owner/repo examples excepted.
  const REF = /(?<![\w./-])[a-z][a-z-]*#\d+\b(?![\w-])/;
  const all = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => ['.git', 'node_modules'].includes(e.name) ? [] : e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const hits = all(root).filter(f => !/\.(tgz|png|jpg|gif|ico)$/.test(f) && REF.test(fs.readFileSync(f, 'utf8'))).map(f => path.relative(root, f));
  assert.deepStrictEqual(hits, []);
});
test('Markdown prose has no holes where an id was removed', () => {
  const md = dir => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => ['.git', 'node_modules'].includes(e.name) ? [] : e.isDirectory() ? md(path.join(dir, e.name)) : e.name.endsWith('.md') ? [path.join(dir, e.name)] : []);
  const PATTERNS = {
    'empty Issue field': /Issue:\s*\./,
    'dangling exemplar': /\bexemplar\s*$/,
    'trailing separator': /·\s*$/,
    'empty parentheses': /(?<![\w\x60)\]])\(\s*\)/,
    'empty ticket name': /Ticket:\s*\(\[/,
    'empty label': /:\s*\.(?![./\w])/,
    'orphan article': /(?<![(\w&-])(?<!option )\b(the|a|an)\s*[.,;)](?!\w)/i,
  };
  const hits = [];
  for (const f of md(root)) {
    let fence = false;
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      if (/^\s*```/.test(line)) fence = !fence;
      if (fence) return;
      for (const [name, re] of Object.entries(PATTERNS)) if (re.test(line)) hits.push(path.relative(root, f) + ':' + (i + 1) + ' ' + name);
    });
  }
  assert.deepStrictEqual(hits, []);
});
test('workflow actions are pinned to a commit', () => {
  const dir = path.join(root, '.github/workflows');
  for (const f of fs.readdirSync(dir)) for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/uses:\s*(\S+)/g))
    assert.match(m[1], /@[0-9a-f]{40}$/, f + ': ' + m[1]);
});
test('relative links in shipped markdown resolve', () => {
  const dead = [];
  for (const f of shipped) {
    if (!f.endsWith('.md')) continue;
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\]\(((?!https?:|mailto:|#|cadence-resource:)[^)\s{}]+)\)/g))
      if (!fs.existsSync(path.resolve(path.dirname(f), decodeURI(m[1].split('#')[0])))) dead.push(path.relative(root, f) + ' -> ' + m[1]);
  }
  assert.deepStrictEqual(dead, []);
});
