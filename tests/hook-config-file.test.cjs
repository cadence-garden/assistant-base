'use strict';
// The hook config as a file: marks and encodings that editors add, a damaged file, and what it protects.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const approval = require('../hooks/owner-approval.cjs');
const lib = require('../hooks/hook-lib.cjs');
const sw = require('../hooks/sole-writer.cjs');

const CFG = {soleWriter: {writerSessions: ['local_writer']}}, GOOD = JSON.stringify(CFG, null, 2);
const FORMS = {plain: GOOD, mark: '\uFEFF' + GOOD, utf16le: Buffer.from('\uFEFF' + GOOD, 'utf16le'), utf16be: Buffer.from('\uFEFF' + GOOD, 'utf16le').swap16()};
const DAMAGED = {'cut off': GOOD.slice(0, -12), empty: '', 'no object': '[]', 'null': 'null'};
function garden(content) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-config-')), file = path.join(root, '.cadence', 'hooks', 'config.json');
  fs.mkdirSync(path.dirname(file), {recursive: true});
  if (content !== undefined) fs.writeFileSync(file, content);
  return {root, file};
}
const CHANGE = {op: 'set', key: 'rulesCard.lines', value: ['one']};
// The person approves the change by its code; damage happens to the file while it waits.
function approve({root, file}, damage) {
  const p = approval.propose(root, CHANGE), t = path.join(root, 't.jsonl'), prompt = `yes ${p.code}`;
  if (damage !== undefined) fs.writeFileSync(file, damage);
  const input = {session_id: 'S', prompt_id: 'P', prompt, transcript_path: t};
  fs.writeFileSync(t, ''); approval.onPrompt(input, root);
  fs.writeFileSync(t, JSON.stringify({type: 'user', promptId: 'P', timestamp: new Date().toISOString(), origin: {kind: 'human'}, turnOrigin: 'human', message: {role: 'user', content: prompt}}) + '\n');
  return approval.settle(input, root, {env: {}})[0];
}
const hook = (root, tool_name, command) => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'sole-writer.cjs')], {encoding: 'utf8', input: JSON.stringify({session_id: 'S', cwd: root, tool_name, tool_input: {command}}),
    env: {...process.env, CLAUDE_PROJECT_DIR: root, CLAUDE_CODE_HOST_SESSION_ID: 'local_other'}});
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
};

test('every encoding keeps the writer, for the hook and through an approved change', () => {
  for (const [name, content] of Object.entries(FORMS)) {
    const g = garden(content);
    assert.deepStrictEqual(lib.readConfig(g.file), CFG, name);
    assert.strictEqual(hook(g.root, 'Bash', 'gh pr create -t x -b y').permissionDecision, 'deny', name);
    assert.strictEqual(approve(g).kind, 'approved', name);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(g.file, 'utf8')), {...CFG, rulesCard: {lines: ['one']}}, name);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(g.file)).filter(f => f.endsWith('.tmp')), [], 'nothing left over');
  }
});

test('a damaged config: an approved change leaves the file as it is and still waits', () => {
  for (const [name, content] of Object.entries(DAMAGED)) {
    const g = garden(GOOD), r = approve(g, content);
    assert.strictEqual(r.kind, 'rejected', name); assert.match(r.reason, /cannot be read/);
    assert.strictEqual(fs.readFileSync(g.file, 'utf8'), content, name);
    assert.strictEqual(approval.readPending(g.root).length, 1, name);
    assert.throws(() => approval.propose(garden(content).root, CHANGE), /cannot be read/, name);
  }
});

test('a damaged config: outward writes wait, everything else goes on; no config at all governs nothing', () => {
  for (const [name, content] of Object.entries(DAMAGED)) {
    const g = garden(content), d = hook(g.root, 'Bash', 'gh pr create -t x -b y');
    assert.strictEqual(d.permissionDecision, 'deny', name); assert.match(d.permissionDecisionReason, /cannot be read[\s\S]*Go on with everything/);
    assert.strictEqual(hook(g.root, 'Bash', 'gh pr view 1 && git commit -m x'), null, name);
  }
  assert.strictEqual(hook(garden().root, 'Bash', 'gh pr create -t x -b y'), null);
});

test('the Terminal panel: outward writes are judged as in any shell', () => {
  const g = garden(GOOD), T = 'mcp__terminal__run_in_terminal';
  for (const c of ['gh pr create -t x -b y', 'git push https://github.com/a/b main', 'npm publish']) assert.strictEqual(hook(g.root, T, c).permissionDecision, 'deny', c);
  for (const c of ['gh pr view 1', 'npm test', 'git status']) assert.strictEqual(hook(g.root, T, c), null, c);
  assert.strictEqual(sw.decide({session_id: 'local_writer', tool_name: T, tool_input: {command: 'npm publish'}}, CFG, {}).decision, 'allow', 'the writer itself');
});

test('package managers: options before the command, with and without a value', () => {
  const writes = c => sw.writesOf({tool_name: 'Bash', tool_input: {command: c}}).length > 0;
  for (const c of ['npm -w packages/a publish', 'npm --workspace packages/a publish --access public', 'npm --workspace=a publish', 'npm --registry https://r.example publish', 'npm --silent publish',
    'npm --some-new-option value publish', 'npm -w a dist-tag --registry https://r.example add a@1 latest', 'pnpm --filter a publish', 'pnpm -F a publish', 'pnpm -r publish', 'pnpm -w publish', 'pnpm recursive publish',
    'yarn --cwd a publish', 'yarn workspace a publish', 'yarn workspace a npm publish', 'yarn workspaces foreach -A --include a npm publish', 'bun --cwd a publish',
    'npx npm publish', 'npx -y npm@latest publish', 'npx -p npm@10 npm publish', 'corepack pnpm publish', 'npm exec -- npm publish', 'pnpm --filter a exec npm publish', 'yarn workspace a exec npm publish', 'pnpm exec gh pr create']) assert.ok(writes(c), c);
  for (const c of ['npm -w a run publish', 'npm --prefix a run publish', 'npm run -w a publish', 'npm -w publish test', 'npm --workspace a publish --dry-run', 'npm --tag publish view a', 'npm view publish', 'pnpm --filter publish build',
    'yarn workspace a run publish', 'yarn workspaces run publish', 'yarn workspaces foreach -A run publish', 'npm install publish', 'npm -w a dist-tag ls',
    'npx tsc publish', 'npx', 'npx -y serve publish', 'pnpm exec npm test', 'npx npm publish --dry-run', 'corepack enable', 'npm exec', 'npx gh pr view 1']) assert.ok(!writes(c), c);
});

test('curl: joined short options, and letters that differ only in case', () => {
  const at = 'https://api.github.com/repos/a/b/dispatches', writes = c => sw.writesOf({tool_name: 'Bash', tool_input: {command: c}}).length > 0;
  for (const c of [`curl -sXPOST ${at}`, `curl -sX DELETE ${at}`, `curl -sSfX PUT ${at}`, `curl -fsSLXPATCH ${at}`, `curl -sd x=1 ${at}`, `curl -sdx=1 ${at}`, `curl -sFfile=@a ${at}`, `curl -sT a ${at}`, `curl --json '{}' ${at}`,
    `curl --request POST ${at}`, `curl -o out -sXPOST ${at}`]) assert.ok(writes(c), c);
  for (const c of [`curl -s ${at}`, `curl -fsSL ${at}`, `curl -f ${at}`, `curl -sXGET ${at}`, `curl -x proxy:80 ${at}`, `curl -sGd q=1 ${at}`, `curl -D head.txt ${at}`, `curl -so XPOST ${at}`, `curl -sH 'X-Data: -XPOST' ${at}`, `curl -sI ${at}`,
    'curl -sXPOST https://example.com/hook']) assert.ok(!writes(c), c);
  assert.ok(sw.writesOf({tool_name: 'PowerShell', tool_input: {command: `curl -Method POST -Uri ${at}`}}).length, 'the PowerShell name');
});
