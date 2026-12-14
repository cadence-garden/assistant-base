'use strict';
// Regression tests for scripts/identity-check.cjs on a throwaway repository.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'identity-check.cjs');
const NEW = ['New Person', 'new@example.invalid'], OLD = ['Old Person', 'old@example.invalid'], OTHER = ['Someone', 'x@example.invalid'];
function repo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'idc-'));
  execFileSync('git', ['init', '-q', '-b', 'main', d]);
  return d;
}
const commit = (d, [n, e], msg = 'c') => { fs.writeFileSync(path.join(d, 'f' + Math.random()), 'x'); execFileSync('git', ['-C', d, 'add', '-A']); execFileSync('git', ['-C', d, '-c', 'user.name=' + n, '-c', 'user.email=' + e, 'commit', '-q', '-m', msg]); return execFileSync('git', ['-C', d, 'rev-parse', 'HEAD'], {encoding: 'utf8'}).trim(); };
const config = (d, upTo) => { fs.mkdirSync(path.join(d, '.github'), {recursive: true}); fs.writeFileSync(path.join(d, '.github', 'identity.json'), JSON.stringify({expected: NEW[0] + ' <' + NEW[1] + '>', ...(upTo ? {historical: {identity: OLD[0] + ' <' + OLD[1] + '>', upTo}} : {})})); };
const run = d => spawnSync(process.execPath, [SCRIPT, '--full'], {cwd: d, encoding: 'utf8'});

test('historical commits pass only up to the cutoff; later ones need the expected identity', () => {
  const d = repo(); const cut = commit(d, OLD); config(d, cut); commit(d, NEW);
  assert.strictEqual(run(d).status, 0);
  commit(d, OLD);
  const r = run(d); assert.strictEqual(r.status, 1); assert.match(r.stderr, /author: Old Person/);
});
test('an unknown identity and any trailer fail', () => {
  const d = repo(); config(d, null); commit(d, OTHER);
  assert.match(run(d).stderr, /author: Someone/);
  const d2 = repo(); config(d2, null); commit(d2, NEW, 'c\n\nCo-Authored-By: A <a@example.invalid>');
  assert.match(run(d2).stderr, /has trailers/);
});
test('the script holds no identity of its own', () => {
  assert.ok(!/noreply|@users\./.test(fs.readFileSync(SCRIPT, 'utf8')));
});
