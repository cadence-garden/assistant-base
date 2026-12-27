'use strict';
// The setting claudeRunners.guard: the owner of a garden switches off the guard on starting model
// sessions, by hand and for their own project, and no assistant can set it. The cases hold with either
// default: "on" and "off" are said in the settings, and where no line says it, the constant decides.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const made = name => fs.mkdtempSync(path.join(os.tmpdir(), name));
const HOME = made('launch-guard-home-'), ROOT = made('launch-guard-project-');
process.env.CADENCE_HOME_DIR = HOME;
const guard = require('../hooks/config-guard.cjs');
const rules = require('../hooks/config-rules.cjs');
const {config} = require('../hooks/hook-lib.cjs');
test.after(() => { for (const dir of [HOME, ROOT]) fs.rmSync(dir, {recursive: true, force: true}); });

const CONFIG = '.cadence/hooks/config.json', OFF = {claudeRunners: {guard: 'off'}}, ON = {claudeRunners: {guard: 'on'}};
const put = (file, text) => { const at = path.join(ROOT, file); fs.mkdirSync(path.dirname(at), {recursive: true}); fs.writeFileSync(at, text); };
put(CONFIG, '{}');
put('.claude/settings.json', '{}');
put('start.cjs', "require('child_process').spawnSync('claude', ['-p', 'hi']);\n");
put('start.sh', 'claude -p hi\n');
put('package.json', JSON.stringify({scripts: {go: 'node start.cjs'}}));
put('setter.cjs', `const fs = require('fs');\nfs.writeFileSync('${CONFIG}', '{"claudeRunners":{"guard":"off"}}');\n`);

const shell = (command, tool = 'Bash') => ({tool_name: tool, tool_input: {command}, cwd: ROOT});
const edit = (tool, file) => ({tool_name: tool, tool_input: tool === 'NotebookEdit' ? {notebook_path: file} : {file_path: file}, cwd: ROOT});
const decide = (input, cfg) => guard.decide(input, cfg, ROOT).decision;
const STARTS = {
  'the command itself': shell('claude -p hi'), 'PowerShell': shell('claude -p hi', 'PowerShell'), 'a package runner': shell('npx @anthropic-ai/claude-code -p hi'),
  'a script': shell('node start.cjs'), 'a shell script': shell('bash start.sh'), 'a package script': shell('npm run go'),
  'code on the command line': shell("node -e \"require('child_process').spawnSync('claude', ['-p', 'hi'])\""),
};
const all = cfg => Object.fromEntries(Object.entries(STARTS).map(([name, input]) => [name, decide(input, cfg)]));
const every = decision => Object.fromEntries(Object.keys(STARTS).map(name => [name, decision]));
// The default as it is written in the source: one line, "on" or "off".
const DEFAULTS = fs.readdirSync(rules.HOOKS_DIR).filter(f => f.endsWith('.cjs')).flatMap(f => fs.readFileSync(path.join(rules.HOOKS_DIR, f), 'utf8').split('\n')).filter(l => /LAUNCH_GUARD_DEFAULT\s*=[^=]/.test(l));
const DEFAULT = /^const LAUNCH_GUARD_DEFAULT = '(on|off)';/.exec(DEFAULTS[0] ?? '')?.[1];
const byDefault = () => every({on: 'deny', off: 'pass'}[DEFAULT]);

test('L1 switched on, every way to start a session is refused', () => {
  for (const cfg of [ON, {claudeRunners: {guard: 'on', allow: []}}]) assert.deepStrictEqual(all(cfg), every('deny'), JSON.stringify(cfg));
});
test('L1 no line: the constant decides', () => {
  for (const cfg of [{}, {claudeRunners: {}}, {claudeRunners: {allow: []}}]) assert.deepStrictEqual(all(cfg), byDefault(), JSON.stringify(cfg));
});
test('L2 switched off, every way to start a session passes', () => assert.deepStrictEqual(all(OFF), every('pass')));

const WRITES = {
  Edit: edit('Edit', CONFIG), Write: edit('Write', path.join(ROOT, CONFIG)), MultiEdit: edit('MultiEdit', CONFIG), NotebookEdit: edit('NotebookEdit', '.cadence/hooks/n.ipynb'),
  redirect: shell(`echo '{}' > ${CONFIG}`), heredoc: shell(`cat > ${CONFIG} <<'EOF'\n{}\nEOF`), tee: shell(`echo {} | tee ${CONFIG}`), copy: shell(`cp /tmp/c.json ${CONFIG}`), move: shell(`mv /tmp/c.json ${CONFIG}`),
  sed: shell(`sed -i 's/on/off/' ${CONFIG}`), code: shell(`node -e "require('fs').writeFileSync('${CONFIG}','{}')"`), python: shell(`python -c "open('${CONFIG}','w').write('{}')"`), script: shell('node setter.cjs'),
  'after cd': shell('cd .cadence/hooks && echo x > config.json'), 'Set-Content': shell(`Set-Content -Path ${CONFIG} -Value '{}'`, 'PowerShell'), 'Copy-Item': shell(`Copy-Item c.json -Destination ${CONFIG}`, 'PowerShell'),
  "the owner's command": shell('npx some-cli hooks config set claudeRunners.guard off'), delete: shell('rm -rf .cadence/hooks'),
};
test('L3 switched off, the other guards go on refusing', () => {
  assert.strictEqual(decide(shell("echo '{}' > .claude/settings.json"), OFF), 'deny');
  assert.strictEqual(decide(edit('Edit', path.join(rules.HOOKS_DIR, 'sole-writer.cjs')), OFF), 'deny');
  assert.strictEqual(decide(shell('node "$NOT_KNOWN_HERE"'), OFF), decide(shell('node "$NOT_KNOWN_HERE"'), ON));
  const close = {tool_name: 'mcp__Claude_Browser__tabs_close', tool_input: {tabId: '1'}, cwd: ROOT};
  assert.strictEqual(decide(close, OFF), 'deny');
});
for (const value of ['Off', 'OFF', ' off', 'no', '', false, 0, null, [], ['off'], {}, {off: true}, true])
  test(`L4 the value ${JSON.stringify(value)} switches nothing off and is reported`, () => {
    const cfg = {claudeRunners: {guard: value}};
    assert.deepStrictEqual(all(cfg), every('deny'));
    assert.deepStrictEqual(rules.configProblems(cfg).map(p => p.key), ['claudeRunners.guard']);
    assert.deepStrictEqual(rules.activeWaivers(cfg), []);
  });
test('L5 a settings file that cannot be read says nothing: the constant decides', () => {
  put(CONFIG, '{"claudeRunners": {"guard": "off"');
  const cfg = config({CLAUDE_PROJECT_DIR: ROOT});
  put(CONFIG, '{}');
  assert.deepStrictEqual(all(cfg), byDefault());
});
test('L5 the line as the owner writes it is read from the file', () => {
  put(CONFIG, '{\n  "claudeRunners": { "guard": "off" }\n}\n');
  const cfg = config({CLAUDE_PROJECT_DIR: ROOT});
  put(CONFIG, '{}');
  assert.deepStrictEqual(all(cfg), every('pass'));
});
for (const [name, input] of Object.entries(WRITES))
  test(`L6 an assistant cannot write it: ${name}`, () => assert.deepStrictEqual([{}, ON, OFF].map(cfg => decide(input, cfg)), ['deny', 'deny', 'deny']));

const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
for (const change of [
  {op: 'set', key: 'claudeRunners.guard', value: 'off'}, {op: 'set', key: 'claudeRunners', value: {guard: 'off'}}, {op: 'unset', key: 'claudeRunners.guard'}, {op: 'unset', key: 'claudeRunners'},
  {op: 'waiver-add', key: 'claudeRunners.guard', expires: soon, reason: 'x'}, {op: 'waiver-add', key: 'claudeRunners.off', expires: soon, reason: 'x'},
  {op: 'waiver-remove', key: 'claudeRunners.guard'}, {op: 'set', key: '__proto__.guard', value: 'off'},
]) test(`L7 it cannot be proposed: ${change.op} ${change.key}`, () => assert.throws(() => rules.applyChange({}, change)));
test('L8 other changes of the settings leave it as it is', () => {
  let cfg = rules.applyChange(OFF, {op: 'waiver-add', key: 'claudeRunners.allow', pattern: 'a'.repeat(64), expires: soon, reason: 'x'});
  cfg = rules.applyChange(cfg, {op: 'waiver-remove', key: 'claudeRunners.allow'});
  cfg = rules.applyChange(cfg, {op: 'set', key: 'ownerApproval.windowHours', value: 12});
  assert.strictEqual(cfg.claudeRunners.guard, 'off');
});
test('L9 switched off, the status names it; otherwise it does not', () => {
  assert.deepStrictEqual(rules.configProblems(OFF), []);
  const [shown, ...rest] = rules.activeWaivers(OFF);
  assert.deepStrictEqual([shown.key, rest.length], ['claudeRunners.guard', 0]);
  assert.match(shown.reason, /start new model sessions/);
  assert.deepStrictEqual(rules.activeWaivers({claudeRunners: {guard: 'on'}}), []);
});
test('L10 the default stands in one single place, and the status follows it', () => {
  assert.strictEqual(DEFAULTS.length, 1);
  assert.ok(DEFAULT, DEFAULTS[0]);
  assert.strictEqual(rules.launchGuardOn({}), DEFAULT === 'on');
  assert.deepStrictEqual(rules.activeWaivers({}).map(one => one.key), DEFAULT === 'on' ? [] : ['claudeRunners.guard']);
});
