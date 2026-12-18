'use strict';
// The Python the package's scripts need: the Publisher's egress check and the publication
// validators (payload/scripts, toolshed publication-execute). They need Python 3.11 or later
// (tomllib) with PyYAML. One resolver for every caller: the Skill text runs each script through
// `cadence-assistant-base python <script>`, and the Gardener's doctor reports what it finds.
// Order: CADENCE_PYTHON when set (that interpreter only); else python3, then python (Windows:
// python, py -3, python3, since python3 there is often the Microsoft Store placeholder). On macOS
// the /usr/bin placeholder without the developer tools is skipped, not run, because running it
// opens an install dialog.
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const MIN = [3, 11];
const PROBE = [
  'import json, sys',
  'try:',
  '    import yaml',
  '    y = str(getattr(yaml, "__version__", "unknown"))',
  'except Exception:',
  '    y = None',
  'print(json.dumps({"version": list(sys.version_info[:3]), "executable": sys.executable, "pyyaml": y}))',
].join('\n');

function candidates(platform, env) {
  if (env.CADENCE_PYTHON) return [[env.CADENCE_PYTHON]];
  return platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']];
}

// Install steps for the platform, one string each.
function installSteps(platform = process.platform) {
  const steps = platform === 'darwin' ? [
    'macOS: brew install python pyyaml (Homebrew, https://brew.sh), or install Python 3.11+ from python.org and run python3 -m pip install pyyaml',
  ] : platform === 'win32' ? [
    'Windows: winget install Python.Python.3.12 (or the python.org installer with "Add python.exe to PATH"), then py -3 -m pip install pyyaml',
  ] : [
    'Debian or Ubuntu: sudo apt install python3 python3-yaml (Python 3.11+ comes with Debian 12 and Ubuntu 23.04 or later)',
    'Fedora: sudo dnf install python3 python3-pyyaml',
    'Other Linux: install Python 3.11+, then python3 -m pip install --user pyyaml',
  ];
  return [...steps, 'Or set CADENCE_PYTHON to an interpreter (3.11+, with PyYAML) to use that one.'];
}

// The full path a bare command resolves to on PATH, or null.
function which(cmd, {platform = process.platform, env = process.env} = {}) {
  if (path.isAbsolute(cmd)) return fs.existsSync(cmd) ? cmd : null;
  const exts = platform === 'win32' ? ['', ...String(env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)] : [''];
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const file = path.join(dir, cmd + ext);
      try { if (fs.statSync(file).isFile()) return file; } catch {}
    }
  }
  return null;
}

// macOS ships /usr/bin/python3 as a placeholder that asks to install the developer tools.
function macPlaceholder(cmd, {env = process.env} = {}) {
  let file = which(cmd, {platform: 'darwin', env});
  if (!file) return false;
  try { file = fs.realpathSync(file); } catch {}
  if (!/^\/usr\/bin\/python3?$/.test(file)) return false;
  return spawnSync('xcode-select', ['-p'], {stdio: 'ignore', timeout: 5000}).status !== 0;
}

const run = (cmd, args) => spawnSync(cmd, args, {cwd: __dirname, encoding: 'utf8', timeout: 15000, windowsHide: true});
const atLeast = (v, min) => v[0] !== min[0] ? v[0] > min[0] : v[1] >= min[1];
const show = command => command.join(' ');

// What one candidate is: {found: false} or {found: true, version, executable, pyyaml}.
function probe(command, runner) {
  let r;
  try { r = runner(command[0], [...command.slice(1), '-c', PROBE]); } catch { return {found: false}; }
  if (!r || r.error || r.status !== 0) return {found: false};
  const line = String(r.stdout || '').trim().split(/\r?\n/).pop();
  try {
    const p = JSON.parse(line);
    if (!Array.isArray(p.version) || p.version.length < 2) return {found: false};
    return {found: true, version: p.version.join('.'), parts: p.version, executable: p.executable || null, pyyaml: p.pyyaml || null};
  } catch { return {found: false}; }
}

// The interpreter to use: {ok: true, command, version, executable, pyyaml, tried} or
// {ok: false, kind: 'missing' | 'too-old' | 'no-pyyaml', problem, install, tried}.
function findPython({platform = process.platform, env = process.env, runner = run, placeholder = macPlaceholder} = {}) {
  const tried = [];
  let noYaml = null, old = null;
  for (const command of candidates(platform, env)) {
    if (platform === 'darwin' && placeholder(command[0], {env})) { tried.push({command: show(command), result: 'macOS placeholder (no developer tools); not run'}); continue; }
    const p = probe(command, runner);
    if (!p.found) { tried.push({command: show(command), result: 'not found'}); continue; }
    const at = p.executable ? ` at ${p.executable}` : '';
    if (!atLeast(p.parts, MIN)) { tried.push({command: show(command), result: `Python ${p.version}${at}: too old`}); old = old || {...p, command}; continue; }
    if (!p.pyyaml) { tried.push({command: show(command), result: `Python ${p.version}${at}: no PyYAML`}); noYaml = noYaml || {...p, command}; continue; }
    return {ok: true, command: show(command), argv: command, version: p.version, executable: p.executable, pyyaml: p.pyyaml, tried};
  }
  const need = `Python ${MIN.join('.')} or later with PyYAML`;
  const via = env.CADENCE_PYTHON ? ` (CADENCE_PYTHON=${env.CADENCE_PYTHON})` : '';
  const [kind, problem] = noYaml
    ? ['no-pyyaml', `${show(noYaml.command)} is Python ${noYaml.version}${noYaml.executable ? ' at ' + noYaml.executable : ''}${via} but has no PyYAML; the Publisher's scripts need ${need}.`]
    : old
      ? ['too-old', `${show(old.command)} is Python ${old.version}${old.executable ? ' at ' + old.executable : ''}${via}, older than ${MIN.join('.')}; the Publisher's scripts need ${need}.`]
      : ['missing', `No Python interpreter found${via} (tried ${tried.map(t => t.command).join(', ')}); the Publisher's scripts need ${need}.`];
  return {ok: false, kind, problem, install: installSteps(platform), tried};
}

// Runs a Python script with the resolved interpreter; returns its exit status (127 when none).
function runPython(script, args = [], options = {}) {
  const found = findPython(options);
  if (!found.ok) {
    process.stderr.write(`${found.problem}\nInstall:\n${found.install.map(s => '  - ' + s).join('\n')}\n`);
    return 127;
  }
  const r = spawnSync(found.argv[0], [...found.argv.slice(1), script, ...args], {stdio: 'inherit', windowsHide: true});
  if (r.error) { process.stderr.write(`Could not run ${found.command}: ${r.error.message}\n`); return 127; }
  return r.status === null ? 1 : r.status;
}

module.exports = {MIN, findPython, runPython, installSteps, which, candidates};
