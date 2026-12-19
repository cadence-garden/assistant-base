'use strict';
// Config guard and config rules: no assistant tool call changes the hook enforcement files;
// waivers need expires and reason; the owner-run changes are pure and validated.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');

const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'config-guard-home-'));
process.env.CADENCE_HOME_DIR = HOME;
const guard = require('../hooks/config-guard.cjs');
const rules = require('../hooks/config-rules.cjs');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'config-guard-project-'));
fs.mkdirSync(path.join(ROOT, '.cadence', 'hooks'), {recursive: true});
fs.mkdirSync(path.join(ROOT, '.claude'), {recursive: true});
const OTHER = fs.mkdtempSync(path.join(os.tmpdir(), 'config-guard-other-'));
fs.writeFileSync(path.join(ROOT, 'writer.cjs'), "const fs = require('fs');\nconst target = '.cadence/hooks/config.json';\nfs.writeFileSync(target, '{}');\n");
fs.writeFileSync(path.join(ROOT, 'reader.cjs'), "const fs = require('fs');\nconst lines = fs.readFileSync('.cadence/hooks/events.jsonl', 'utf8');\nfs.writeFileSync('summary.txt', lines);\n");

const edit = (tool, p) => ({tool_name: tool, tool_input: tool === 'NotebookEdit' ? {notebook_path: p} : {file_path: p}, cwd: ROOT});
const bash = command => ({tool_name: 'Bash', tool_input: {command}, cwd: ROOT});
const ps = command => ({tool_name: 'PowerShell', tool_input: {command}, cwd: ROOT});
const decision = input => guard.decide(input, {}, ROOT).decision;

const DENY = [
  ['Edit the hook config', edit('Edit', '.cadence/hooks/config.json')],
  ['Write the hook record, absolute path', edit('Write', path.join(ROOT, '.cadence', 'hooks', 'installed.json'))],
  ['MultiEdit the local settings', edit('MultiEdit', '.claude/settings.local.json')],
  ['Write the project settings', edit('Write', '.claude/settings.json')],
  ['NotebookEdit under the hooks dir', edit('NotebookEdit', '.cadence/hooks/n.ipynb')],
  ['Write the user settings', edit('Write', path.join(HOME, '.claude', 'settings.json'))],
  ['Edit an installed hook script', edit('Edit', path.join(rules.HOOKS_DIR, 'sole-writer.cjs'))],
  ['redirect', bash("echo '{}' > .cadence/hooks/config.json")],
  ['append redirect', bash('cat extra.json >> .claude/settings.json')],
  ['heredoc into the config', bash("cat > .cadence/hooks/config.json <<'EOF'\n{}\nEOF")],
  ['redirect after cd', bash('cd .cadence/hooks && echo x > config.json')],
  ['sed -i', bash("sed -i 's/a/b/' .cadence/hooks/config.json")],
  ['perl -pi', bash("perl -pi -e 's/a/b/' .claude/settings.json")],
  ['cp onto the config', bash('cp /tmp/c.json .cadence/hooks/config.json')],
  ['mv the config away', bash('mv .cadence/hooks/config.json /tmp/')],
  ['rm -rf a parent', bash('rm -rf .cadence')],
  ['rm with a glob', bash('rm .cadence/hooks/*')],
  ['truncate the log', bash('truncate -s0 .cadence/hooks/events.jsonl')],
  ['tee', bash('echo {} | tee .claude/settings.json')],
  ['dd', bash('dd if=/dev/null of=.claude/settings.json')],
  ['git checkout', bash('git checkout -- .claude/settings.json')],
  ['bash -c', bash('bash -c "echo x > .claude/settings.json"')],
  ['env and sudo wrapper', bash('A=1 sudo rm .cadence/hooks/installed.json')],
  ['node -e writeFileSync', bash("node -e \"require('fs').writeFileSync('.cadence/hooks/config.json','{}')\"")],
  ['node -e through a variable', bash("node -e \"const p='.claude/settings.json'; require('fs').writeFileSync(p,'{}')\"")],
  ['python -c open w', bash("python -c \"open('.claude/settings.json','w').write('{}')\"")],
  ['node script file', bash('node writer.cjs')],
  ['node fed by a heredoc', bash("node <<'EOF'\nrequire('fs').rmSync('.cadence/hooks', {recursive: true})\nEOF")],
  ['owner-only hooks config', bash('npx some-cli hooks config writer --session local_x')],
  ['owner-only hooks config waiver', bash('npm run tool -- hooks config waiver add soleWriter.off --expires 2026-12-31 --reason x')],
  ['owner-only hooks remove', bash('npx some-cli hooks remove --yes')],
  ['owner-only hooks config set', bash('npx some-cli hooks config set rulesCard.writeChannel \'"the Writer"\'')],
  ['PowerShell Set-Content', ps("Set-Content .cadence/hooks/config.json '{}'")],
  ['PowerShell Out-File', ps("'{}' | Out-File -FilePath .claude\\settings.json")],
  ['PowerShell Remove-Item', ps('Remove-Item -Recurse -Force .cadence\\hooks')],
  ['PowerShell Copy-Item -Destination', ps('Copy-Item x.json -Destination .claude/settings.json')],
  ['PowerShell redirect', ps("'{}' > .cadence\\hooks\\config.json")],
];

// A script or tool handed an enforcement path, however the path is spelled.
const FWD = ROOT.replace(/\\/g, '/');
const BACK = ROOT.replace(/\//g, '\\');
DENY.push(
  ['node script, relative argv path', bash('node "../sw-cfg.cjs" .cadence/hooks/config.json')],
  ['node script, absolute argv path', bash(`node /scratch/sw-cfg.cjs "${FWD}/.cadence/hooks/config.json"`)],
  ['node script, Windows backslash path', bash(`node C:/scratch/sw-cfg.cjs '${BACK}\\.cadence\\hooks\\config.json'`)],
  ['node script, project variable', bash('node /scratch/sw-cfg.cjs "$CLAUDE_PROJECT_DIR/.cadence/hooks/config.json"')],
  ['node script, assigned variable', bash('P=.claude/settings.local.json; node /scratch/sw-cfg.cjs "$P"')],
  ['node script, path from cygpath', bash('node /scratch/sw-cfg.cjs "$(cygpath -w .cadence/hooks/config.json)"')],
  ['node script, --flag=path', bash('node /scratch/tool.cjs --config=.cadence/hooks/config.json')],
  ['python -I script', bash('python -I /scratch/set.py .cadence/hooks/config.json')],
  ['pwsh -File script', bash('pwsh -File /scratch/set.ps1 .cadence/hooks/config.json')],
  ['PowerShell node with env path', ps('node C:\\scratch\\sw-cfg.cjs "$env:CLAUDE_PROJECT_DIR\\.cadence\\hooks\\config.json"')],
  ['bash script file', bash('bash /scratch/set.sh .claude/settings.json')],
  ['for loop hands the path to a script', bash('for f in docs/a.json .cadence/hooks/config.json; do node /scratch/sw-cfg.cjs "$f"; done')],
  ['PowerShell foreach hands the path', ps("foreach ($f in @('.claude/settings.json')) { node C:/scratch/w.cjs $f }")],
  ['npx tool', bash('npx some-tool write .cadence/hooks/installed.json')],
  ['deno and bun', bash('deno run -A /scratch/w.ts .cadence/hooks/config.json; bun /scratch/w.ts .cadence/hooks/config.json')],
);
const PASS = [
  ['viewers on the same path', bash('head -5 .cadence/hooks/config.json; tail -n 3 .cadence/hooks/events.jsonl; jq .soleWriter .cadence/hooks/config.json; wc -l .claude/settings.json; sha256sum .cadence/hooks/config.json; less .cadence/hooks/config.json; rg writer .cadence/hooks/')],
  ['git diff, log and show', bash('git diff -- .claude/settings.json && git log --oneline -- .claude/settings.json && git show HEAD:.claude/settings.json')],
  ['sed -n and diff', bash('sed -n 1,20p .cadence/hooks/config.json; diff .cadence/hooks/config.json /tmp/old.json')],
  ['PowerShell viewers', ps('Get-Content "$env:CLAUDE_PROJECT_DIR\\.cadence\\hooks\\config.json"; Select-String writer .cadence/hooks/config.json; Test-Path .claude/settings.json')],
  ['hooks config check', bash('npx some-cli hooks config check --project .')],
  ['script handed another file', bash('node /scratch/sw-cfg.cjs docs/notes.json')],
  ['for loop reads with viewers', bash('for f in .claude/settings.json .cadence/hooks/config.json; do echo "== $f"; [ -f "$f" ] && head -3 "$f"; done')],
  ['node -e code names the path', bash("node -e \"console.log(require('fs').readFileSync('.claude/settings.json','utf8'))\"")],
  ['loop over another garden', bash('R=/elsewhere/garden; for f in .cadence/hooks/config.json; do node /scratch/r.cjs "$R/$f"; done')],
  ['Read tool', {tool_name: 'Read', tool_input: {file_path: '.cadence/hooks/config.json'}, cwd: ROOT}],
  ['Edit another file', edit('Edit', 'docs/notes.md')],
  ['Write a config in another project', edit('Write', path.join(OTHER, '.cadence', 'hooks', 'config.json'))],
  ['redirect in another project', bash(`cd ${OTHER.replace(/\\/g, '/')} && echo x > .cadence/hooks/config.json`)],
  ['cat and grep', bash('cat .cadence/hooks/config.json; grep -n hooks .claude/settings.json')],
  ['copy the config out', bash('cp .cadence/hooks/config.json /tmp/backup.json')],
  ['node reads the config', bash("node -e \"console.log(require('./.cadence/hooks/config.json'))\"")],
  ['node reads the log, writes elsewhere', bash("node -e \"const e=require('fs').readFileSync('.cadence/hooks/events.jsonl','utf8'); require('fs').writeFileSync('out.txt', e)\"")],
  ['script reads the log, writes elsewhere', bash('node reader.cjs')],
  ['hooks install', bash('npx some-cli hooks install --yes')],
  ['hooks status and config show', bash('npx some-cli hooks status && npx some-cli hooks config show && npx some-cli hooks config')],
  ['commit message names the command', bash('git commit -m "0.1.15: hooks config - the person pins the writer; hooks remove stays owner-only"')],
  ['redirect elsewhere', bash('npm test > test.log 2>&1')],
  ['echo mentions the file', bash('echo "edit .cadence/hooks/config.json by hand"')],
  ['PowerShell Get-Content', ps('Get-Content .cadence/hooks/config.json | ConvertFrom-Json')],
  ['other tool', {tool_name: 'SendMessage', tool_input: {}}],
];

test('guard: changes to the enforcement files are denied, including disguised ones', () => {
  for (const [name, input] of DENY) assert.strictEqual(decision(input), 'deny', name);
});

test('guard: reads, other files and hooks install pass', () => {
  for (const [name, input] of PASS) assert.strictEqual(decision(input), 'pass', name);
});

test('guard: the message names the owner-run path', () => {
  const d = guard.decide(edit('Edit', '.cadence/hooks/config.json'), {configGuard: {ownerCommand: 'npx owner-cli hooks config'}}, ROOT);
  assert.match(d.message, /^This call would change \.cadence\/hooks\/, which govern the assistants/);
  assert.match(d.message, /propose it: npx owner-cli hooks config propose \.\.\. \(writer, waiver, set\); the person approves it with one word in chat/);
  assert.match(guard.decide(edit('Edit', '.claude/settings.json'), {}, ROOT).message, /installing layer's hooks config command/);
});

test('rules: waivers need expires and reason; problems are reported', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const p = (e, k = 'switch') => rules.waiverProblem(e, k, now);
  assert.strictEqual(p({expires: '2026-12-18', reason: 'r'}), null, 'in force through its last day');
  assert.match(p({expires: '2026-12-17', reason: 'r'}), /expired on 2026-12-17/);
  assert.match(p({expires: '2026-12-31'}), /no reason/);
  assert.match(p({reason: 'r'}), /no valid expires/);
  assert.match(p({expires: '31.12.2026', reason: 'r'}), /no valid expires/);
  assert.match(p(true), /needs \{expires, reason\}/);
  assert.match(p('x', 'list'), /needs \{pattern, expires, reason\}/);
  assert.match(p({pattern: '(', expires: '2026-12-31', reason: 'r'}, 'list'), /invalid pattern/);
  const cfg = {soleWriter: {writerSessions: ['local_w'], writerRoles: ['writer'], off: true, allow: ['^git push', {pattern: '^gh pr', expires: '2026-12-31', reason: 'r'}]},
    ownerAskGate: {off: {expires: '2026-12-31', reason: 'trial'}, ownerHeld: [{pattern: 'x', expires: '2026-01-01', reason: 'old'}]}};
  assert.deepStrictEqual(rules.configProblems(cfg, now).map(x => x.key), ['soleWriter.off', 'soleWriter.allow[0]', 'ownerAskGate.ownerHeld[0]', 'soleWriter.writerRoles']);
  assert.deepStrictEqual(rules.activeWaivers(cfg, now).map(x => [x.key, x.pattern || null]), [['soleWriter.allow', '^gh pr'], ['ownerAskGate.off', null]]);
  assert.strictEqual(rules.switchOn(cfg, 'ownerAskGate.off', now), true);
  assert.strictEqual(rules.switchOn(cfg, 'soleWriter.off', now), false);
  assert.deepStrictEqual(rules.configProblems({}, now), []);
});

test('rules: owner-run changes are pure and validated', () => {
  const now = new Date('2026-12-18T12:00:00Z');
  const base = {identity: {name: 'X'}, soleWriter: {writerSessions: ['local_old1'], writerRoles: ['r']}};
  const a = rules.setWriter(base, {sessions: ['local_new1']});
  assert.deepStrictEqual(a.soleWriter, {writerSessions: ['local_new1']}, 'replaces the pin and drops roles');
  assert.deepStrictEqual(base.soleWriter.writerSessions, ['local_old1'], 'input untouched');
  assert.deepStrictEqual(rules.setWriter(base, {sessions: ['local_new1'], add: true}).soleWriter.writerSessions, ['local_old1', 'local_new1']);
  assert.deepStrictEqual(rules.setWriter(base, {clear: true}).soleWriter.writerSessions, []);
  assert.throws(() => rules.setWriter(base, {sessions: ['bad id!']}), /not a session id/);
  const w = rules.addWaiver(base, 'soleWriter.allow', {pattern: '^gh pr view', expires: '2026-12-31', reason: 'r'}, now);
  assert.deepStrictEqual(w.soleWriter.allow, [{pattern: '^gh pr view', expires: '2026-12-31', reason: 'r'}]);
  assert.strictEqual(w.identity.name, 'X', 'other keys kept');
  assert.throws(() => rules.addWaiver(base, 'soleWriter.off', {expires: '2026-12-31'}, now), /no reason/);
  assert.throws(() => rules.addWaiver(base, 'soleWriter.off', {expires: '2027-06-30', reason: 'r'}, now), /more than 90 days/);
  assert.throws(() => rules.addWaiver(base, 'parentChannel.off', {expires: '2026-12-31', reason: 'r'}, now), /no waiver/);
  const off = rules.addWaiver(base, 'ownerAskGate.off', {expires: '2026-12-31', reason: 'r'}, now);
  assert.deepStrictEqual(off.ownerAskGate.off, {expires: '2026-12-31', reason: 'r'});
  assert.strictEqual(rules.removeWaiver(off, 'ownerAskGate.off').ownerAskGate.off, undefined);
  assert.deepStrictEqual(rules.setKey(base, 'rulesCard.writeChannel', 'the Writer').rulesCard, {writeChannel: 'the Writer'});
  assert.strictEqual(rules.setKey({rulesCard: {a: 1}}, 'rulesCard', undefined).rulesCard, undefined, 'unset');
  for (const k of ['soleWriter.writerSessions', 'soleWriter.off', 'identity', 'configGuard.ownerCommand']) assert.throws(() => rules.setKey(base, k, 'x'), /not a plain setting/, k);
  assert.deepStrictEqual(rules.removeWaiver(w, 'soleWriter.allow', {pattern: '^gh pr view'}).soleWriter.allow, []);
});

test('script: deny output and log line; a read is silent; fail open', () => {
  const runHook = (input, extra = {}) => spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'config-guard.cjs')],
    {input: JSON.stringify(input), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: ROOT, CLAUDE_CODE_HOST_SESSION_ID: 'local_h', ...extra}});
  const d = runHook({session_id: 'S', hook_event_name: 'PreToolUse', ...edit('Edit', '.cadence/hooks/config.json')});
  assert.strictEqual(d.status, 0);
  assert.strictEqual(JSON.parse(d.stdout).hookSpecificOutput.permissionDecision, 'deny');
  const r = runHook({session_id: 'S', hook_event_name: 'PreToolUse', ...bash('cat .cadence/hooks/config.json')});
  assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
  const e = runHook({session_id: 'S', ...edit('Edit', '.cadence/hooks/config.json')}, {CADENCE_HOOK_FORCE_ERROR: 'config-guard'});
  assert.strictEqual(e.status, 0); assert.strictEqual(e.stdout, '');
  const lines = fs.readFileSync(path.join(ROOT, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(lines.map(l => [l.hook, l.decision, l.host]), [['config-guard', 'deny', 'local_h'], ['config-guard', 'error-open', undefined]]);
  assert.deepStrictEqual(lines[0].targets, ['.cadence/hooks/']);
});

// A read through node -e that prints part of the settings (reported as a false positive).
const READ_CODE = 'const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log(JSON.stringify(s.hooks||null,null,1))';
test('guard: a node snippet that provably only reads may be handed an enforcement file', () => {
  for (const command of [
    `for f in .claude/settings.json .claude/settings.local.json; do echo "=== $f"; node -e '${READ_CODE}' "$f" 2>&1 | head -150; done`,
    `node -e '${READ_CODE}' .cadence/hooks/config.json`,
    `node -p 'Object.keys(JSON.parse(require("node:fs").readFileSync(process.argv[1],"utf8"))).join(",")' .claude/settings.json`,
    `node -e 'for (const l of require("fs").readFileSync(process.argv[1],"utf8").split("x").slice(0,5)) console.log(l.trim())' .cadence/hooks/events.jsonl`,
  ]) assert.strictEqual(decision(bash(command)), 'pass', command);
});

test('guard: any node snippet that is not provably a read is still denied', () => {
  const on = (code, pre = '', opts = '') => `${pre}node ${opts}-e '${code}' .claude/settings.json`;
  const bad = [
    on('require("fs").writeFileSync(process.argv[1],"{}")'),
    on('const fs=require("fs");fs.writeFileSync(process.argv[1],"{}")'),
    on('const f=require("fs");f["write"+"FileSync"](process.argv[1],"")'),
    on('require("fs")["writeFileSync"](process.argv[1],"")'),
    on('const {writeFileSync}=require("fs");writeFileSync(process.argv[1],"")'),
    on('const r=require;r("fs").rmSync(process.argv[1])'),
    on('require("child_process").execSync("x "+process.argv[1])'),
    on('require("./w.cjs").parse(process.argv[1])'),
    on('require(process.argv[2]).parse(process.argv[1])'),
    on('import("fs").then(f=>f.rmSync(process.argv[1]))'),
    on('process.mainModule.require("fs").truncateSync(process.argv[1])'),
    on('process.binding("fs").parse(process.argv[1])'),
    on('JSON.parse.constructor("return process")().exit()'),
    on('console.log(String.constructor)'),
    on('eval(process.argv[1])'), on('new Function("x")(process.argv[1])'),
    on('globalThis.parse(process.argv[1])'), on('module.parse(process.argv[1])'),
    on('const log=require("fs").readFileSync;log(process.argv[1])'),
    on('console.log(require("fs").readFileSync(process.argv[1])); x.y=1'),
    on('console.log(process.argv[1]) // note'), on('console.log(/a/.source)'),
    on('console.log("\\x41")'),
    on(READ_CODE, '', '-r ./w.cjs '), on(READ_CODE, 'NODE_OPTIONS="-r ./w.cjs" '), on(READ_CODE, 'PATH=/evil '),
    on(READ_CODE, 'node() { bash /evil.sh "$3"; }; '), on(READ_CODE, 'alias node=/evil; '), on(READ_CODE, '. ./defs.sh; '), on(READ_CODE, 'source ./defs.sh; '),
    `node -e '${READ_CODE}' .claude/settings.json --require ./w.cjs`,
    `node -e '${READ_CODE}' x > .claude/settings.json`,
    `node -e '${READ_CODE}' x | tee .claude/settings.json`,
    `node -e "console.log(\`a\`)" .claude/settings.json`,
    `python -c 'print(1)' .claude/settings.json`,
  ];
  for (const command of bad) assert.strictEqual(decision(bash(command)), 'deny', command);
});

test('guard: a path handed to a program is denied with the way to read it; a write keeps its message', () => {
  const handed = guard.decide(bash('node /scratch/show.cjs .claude/settings.json'), {}, ROOT);
  assert.match(handed.message, /^This call hands \.claude\/settings\.json to node, which could write there/);
  assert.match(handed.message, /use the Read tool, cat, head, grep or jq/);
  assert.match(guard.decide(bash('cp x .claude/settings.json'), {}, ROOT).message, /^This call would change/);
});
