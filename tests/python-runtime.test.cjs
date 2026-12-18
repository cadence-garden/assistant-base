'use strict';
// The Python resolver the Publisher's scripts run through: python3 then python (Windows: python,
// py -3, python3), CADENCE_PYTHON first when set; 3.11+ with PyYAML, else a problem naming the
// install steps for the system.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const py = require('../lib/python-runtime.cjs');

const BIN = path.join(__dirname, '..', 'bin', 'cadence-assistant-base.cjs');
// A fake host: each command answers the probe with the given interpreter, or is absent.
const fake = table => { const calls = []; const runner = (cmd, args) => { calls.push([cmd, ...args.slice(0, -2)].join(' ')); const k = [cmd, ...args.slice(0, -2)].join(' '); const p = table[k]; return p ? {status: 0, stdout: JSON.stringify(p) + '\n'} : {status: null, error: new Error('ENOENT')}; }; runner.calls = calls; return runner; };
const v = (version, pyyaml, executable = '/x/' + version) => ({version, pyyaml, executable});
const find = (table, opts = {}) => { const runner = fake(table); return {r: py.findPython({platform: 'linux', env: {}, runner, placeholder: () => false, ...opts}), calls: runner.calls}; };

test('found: python3 3.11+ with PyYAML is used; python is not probed', () => {
  const {r, calls} = find({python3: v([3, 12, 1], '6.0.1'), python: v([3, 13, 0], '6.0.2')});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.command, 'python3');
  assert.strictEqual(r.version, '3.12.1');
  assert.strictEqual(r.pyyaml, '6.0.1');
  assert.deepStrictEqual(calls, ['python3']);
});

test('found: without python3 (no alias needed) python is the fallback', () => {
  const {r, calls} = find({python: v([3, 11, 0], '6.0')});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.command, 'python');
  assert.deepStrictEqual(calls, ['python3', 'python']);
});

test('found: Windows tries python, py -3 and python3 (the Store placeholder fails and is skipped)', () => {
  const {r, calls} = find({'py -3': v([3, 12, 0], '6.0')}, {platform: 'win32'});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.command, 'py -3');
  assert.deepStrictEqual(r.argv, ['py', '-3']);
  assert.deepStrictEqual(calls, ['python', 'py -3']);
});

test('missing: no interpreter is a problem with install steps for the system', () => {
  for (const [platform, step] of [['darwin', /brew install python pyyaml/], ['linux', /apt install python3 python3-yaml/], ['win32', /winget install Python\.Python/]]) {
    const {r} = find({}, {platform});
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.kind, 'missing');
    assert.match(r.problem, /No Python interpreter found .*need Python 3\.11 or later with PyYAML/);
    assert.ok(r.install.some(s => step.test(s)), platform + ': ' + r.install.join(' | '));
    assert.ok(r.install.some(s => /CADENCE_PYTHON/.test(s)));
  }
});

test('too old: Python 3.10 or the macOS 3.9 is refused and named', () => {
  const {r} = find({python3: v([3, 9, 6], '5.4', '/usr/bin/python3')}, {platform: 'darwin'});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.kind, 'too-old');
  assert.match(r.problem, /python3 is Python 3\.9\.6 at \/usr\/bin\/python3, older than 3\.11/);
  assert.strictEqual(find({python3: v([3, 10, 12], '6.0')}).r.kind, 'too-old');
  assert.strictEqual(find({python3: v([2, 7, 18], null)}).r.kind, 'too-old');
});

test('no PyYAML: 3.11+ without yaml is a problem, and wins over an older interpreter that has it', () => {
  const {r} = find({python3: v([3, 12, 3], null, '/usr/bin/python3'), python: v([3, 9, 0], '6.0')});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.kind, 'no-pyyaml');
  assert.match(r.problem, /python3 is Python 3\.12\.3 at \/usr\/bin\/python3 but has no PyYAML/);
  assert.ok(r.install.some(s => /python3-yaml/.test(s)));
  assert.deepStrictEqual(r.tried.map(t => t.result), ['Python 3.12.3 at /usr/bin/python3: no PyYAML', 'Python 3.9.0 at /x/3,9,0: too old']);
});

test('the macOS placeholder without developer tools is skipped, never run', () => {
  const {r, calls} = find({python: v([3, 12, 0], '6.0')}, {platform: 'darwin', placeholder: cmd => cmd === 'python3'});
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.command, 'python');
  assert.deepStrictEqual(calls, ['python']);
  assert.match(r.tried[0].result, /macOS placeholder/);
});

test('CADENCE_PYTHON is the only candidate when set, and is named in a problem', () => {
  const ok = find({'/opt/py/bin/python3.12': v([3, 12, 0], '6.0')}, {env: {CADENCE_PYTHON: '/opt/py/bin/python3.12'}});
  assert.strictEqual(ok.r.ok, true);
  assert.deepStrictEqual(ok.calls, ['/opt/py/bin/python3.12']);
  const bad = find({'/opt/py/bin/python3.12': v([3, 12, 0], null), python3: v([3, 12, 0], '6.0')}, {env: {CADENCE_PYTHON: '/opt/py/bin/python3.12'}});
  assert.strictEqual(bad.r.kind, 'no-pyyaml');
  assert.match(bad.r.problem, /CADENCE_PYTHON=\/opt\/py\/bin\/python3\.12/);
});

test('a probe that prints something else or fails is not an interpreter', () => {
  const runner = cmd => cmd === 'python3' ? {status: 0, stdout: 'Python was not found\n'} : {status: 9009, stdout: ''};
  const r = py.findPython({platform: 'linux', env: {}, runner, placeholder: () => false});
  assert.strictEqual(r.kind, 'missing');
});

const real = py.findPython();
test('CLI: python prints the resolved interpreter; python <script> runs it with its args and exit status', {skip: real.ok ? false : 'no Python 3.11+ with PyYAML on this machine'}, () => {
  const show = spawnSync(process.execPath, [BIN, 'python'], {encoding: 'utf8'});
  assert.strictEqual(show.status, 0, show.stderr);
  assert.strictEqual(JSON.parse(show.stdout).ok, true);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pyrun-'));
  const script = path.join(dir, 's.py');
  fs.writeFileSync(script, 'import sys, tomllib, yaml\nprint("args", sys.argv[1:])\nsys.exit(3)\n');
  const r = spawnSync(process.execPath, [BIN, 'python', script, 'a', 'b c'], {encoding: 'utf8'});
  assert.strictEqual(r.status, 3, r.stderr);
  assert.match(r.stdout, /args \['a', 'b c'\]/);
});

test('CLI: with no usable interpreter python exits 1 and python <script> exits 127 with the install steps', () => {
  const env = {...process.env, CADENCE_PYTHON: path.join(os.tmpdir(), 'no-such-python-' + process.pid)};
  const show = spawnSync(process.execPath, [BIN, 'python'], {encoding: 'utf8', env});
  assert.strictEqual(show.status, 1);
  assert.strictEqual(JSON.parse(show.stdout).kind, 'missing');
  const r = spawnSync(process.execPath, [BIN, 'python', 'x.py'], {encoding: 'utf8', env});
  assert.strictEqual(r.status, 127);
  assert.match(r.stderr, /No Python interpreter found[\s\S]*Install:[\s\S]*CADENCE_PYTHON/);
});

test('the Publisher Skill text runs every Python script through the resolver, never a bare python', () => {
  const root = path.join(__dirname, '..');
  const files = [];
  const walk = d => { for (const e of fs.readdirSync(d, {withFileTypes: true})) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.md$/.test(e.name)) files.push(f); } };
  walk(path.join(root, 'toolshed', 'payload'));
  walk(path.join(root, 'payload'));
  let runs = 0;
  for (const f of files) {
    const s = fs.readFileSync(f, 'utf8');
    assert.ok(!/`python3? /.test(s), path.relative(root, f) + ' calls python directly');
    runs += (s.match(/cadence-assistant-base\.cjs python </g) || []).length;
  }
  assert.ok(runs >= 6, 'resolver runs in Skill text: ' + runs);
});
