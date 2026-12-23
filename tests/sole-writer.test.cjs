'use strict';
// Sole writer: outward writes from any session but the configured writer are denied and redirected.
// Positive, exclusion and obfuscation cases (spacing, env prefixes, chains, substitutions, nested
// shells, heredocs, path-qualified programs, PowerShell forms), config and the script protocol.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const sw = require('../hooks/sole-writer.cjs');

const CFG = {soleWriter: {writerSessions: ['local_writer']}, rulesCard: {writeChannel: 'the Writer (session local_writer)'}};
const ENV = {CLAUDE_CODE_HOST_SESSION_ID: 'local_other'};
// Commands run in an empty directory, so a named remote resolves to nothing (the checkout's own remotes differ by host).
const NO_REPO = fs.mkdtempSync(path.join(os.tmpdir(), 'sole-writer-norepo-'));
const bash = (command, extra = {}) => ({session_id: 'S1', tool_name: 'Bash', tool_input: {command}, cwd: NO_REPO, ...extra});
const ps = command => ({session_id: 'S1', tool_name: 'PowerShell', tool_input: {command}, cwd: NO_REPO});
const mcp = name => ({session_id: 'S1', tool_name: name, tool_input: {}});
const NOW = new Date('2026-12-18T12:00:00Z');
const W8 = (extra = {}) => ({expires: '2026-12-31', reason: 'test waiver', ...extra});
const decision = (input, cfg = CFG, env = ENV) => sw.decide(input, cfg, env, NOW).decision;
const enc = s => Buffer.from(s, 'utf16le').toString('base64');

const DENY = [
  ['delegate edits an issue (acceptance)', bash('gh issue edit 12 -R owner/repo --add-label ready')],
  ['extra spaces', bash('gh  pr   merge 5 --squash')],
  ['env prefix', bash('GH_TOKEN=x GH_HOST=github.com gh pr create --fill')],
  ['env wrapper', bash('env -u FOO GH_HOST=github.com gh release create v1.0.0 --notes x')],
  ['&& chain', bash('cd repo && npm test && git push origin main')],
  ['|| and ; chain', bash('false || echo a; gh pr comment 3 --body done')],
  ['git -C and -c', bash('git -C ../x -c credential.helper= push -u origin feat/y')],
  ['push to a URL', bash('git push https://github.com/owner/repo.git HEAD:main')],
  ['npm publish', bash('npm publish --access public')],
  ['yarn npm publish', bash('yarn npm publish')],
  ['npm dist-tag add', bash('npm dist-tag add pkg@1.0.0 latest')],
  ['gh api PATCH', bash('gh api -X PATCH repos/o/r -f name=x')],
  ['gh api -XPOST', bash('gh api -XPOST repos/o/r/labels -f name=x')],
  ['gh api --method=DELETE', bash('gh api --method=DELETE repos/o/r/labels/x')],
  ['gh api implicit POST', bash('gh api repos/o/r/issues -f title=t -f body=b')],
  ['graphql mutation', bash("gh api graphql -f query='mutation { addProjectV2ItemById(input:{projectId:\"P\" contentId:\"C\"}) { item { id } } }'")],
  ['graphql query file not readable', bash('gh api graphql -F query=@missing-file.graphql')],
  ['bash -c', bash('bash -c "gh pr merge 3 --squash"')],
  ['bash -lc nested twice', bash("bash -lc \"sh -c 'gh issue close 4'\"")],
  ['$() substitution', bash('url=$(gh issue create -R o/r --title t --body b); echo $url')],
  ['backtick substitution', bash('echo `gh pr comment 1 -b hi`')],
  ['substitution in double quotes', bash('echo "done: $(gh pr merge 9)"')],
  ['quoted path-qualified program', bash('"/c/Program Files/GitHub CLI/gh.exe" pr merge 1')],
  ['escaped program name', bash('g\\h pr merge 1')],
  ['for loop body', bash('for n in 1 2; do gh issue close $n -R o/r; done')],
  ['xargs', bash('cat ids.txt | xargs -n1 gh issue close')],
  ['sudo, nohup, timeout', bash('sudo -u me nohup timeout 30 git push origin main')],
  ['heredoc fed to a shell', bash("bash <<'EOF'\ngh pr merge 1\nEOF")],
  ['herestring fed to a shell', bash('bash <<< "gh pr merge 1"')],
  ['subshell', bash('(cd x && gh pr ready 4)')],
  ['global -R before the group', bash('gh -R o/r pr merge 2')],
  ['project item-edit', bash('gh project item-edit --id X --field-id Y --project-id P --text t')],
  ['curl POST to the API', bash('curl -s -X POST -H "Authorization: token x" https://api.github.com/repos/o/r/issues -d \'{"title":"t"}\'')],
  ['curl implicit POST', bash('curl https://api.github.com/repos/o/r/issues --data @body.json')],
  ['PowerShell assignment', ps('$u = gh issue create -R o/r --title t --body b')],
  ['PowerShell call operator', ps('& "C:\\Program Files\\GitHub CLI\\gh.exe" pr merge 1')],
  ['PowerShell encoded command', bash(`pwsh -NoProfile -EncodedCommand ${enc('gh pr merge 1')}`)],
  ['PowerShell -Command', bash('powershell -NoProfile -Command "gh release upload v1 a.tgz"')],
  ['Invoke-RestMethod', ps("Invoke-RestMethod -Method Patch -Uri https://api.github.com/repos/o/r -Body '{}'")],
  ['cmd /c', bash('cmd /c gh pr merge 1')],
  ['eval', bash('eval "gh pr merge 1"')],
  ['wsl', bash('wsl.exe -d Ubuntu -- git push origin main')],
  ['GitHub MCP create', mcp('mcp__github__create_issue')],
  ['plugin GitHub MCP merge', mcp('mcp__plugin_engineering_github__merge_pull_request')],
  ['GitHub MCP issue_write', mcp('mcp__github__issue_write')],
];

const PASS = [
  ['gh pr view', bash('gh pr view 5 --json state,mergeable')],
  ['gh pr list and checks', bash('gh pr list -R o/r && gh pr checks 5 -R o/r')],
  ['gh issue view, run view', bash('gh issue view 3 --json body; gh run view 12 --log-failed')],
  ['gh release view and download', bash('gh release view v1 && gh release download v1 -p "*.tgz"')],
  ['gh api GET', bash('gh api repos/o/r --jq .default_branch')],
  ['gh api -X GET with fields', bash('gh api -X GET search/issues -f q=repo:o/r')],
  ['graphql query', bash("gh api graphql -f query='query { viewer { login } }'")],
  ['markdown render', bash('gh api /markdown --input body.json')],
  ['project item-list', bash('gh project item-list 15 --owner o --format json')],
  ['help', bash('gh pr merge --help')],
  ['dry-run push', bash('git push --dry-run origin main')],
  ['push -n', bash('git push -n origin main')],
  ['push to a local path', bash('git push ../bare.git main')],
  ['push to a Windows path', bash('git push C:/tmp/bare.git main')],
  ['commit message mentions writes', bash('git commit -m "later: gh pr merge and git push"')],
  ['echo and grep mention writes', bash('echo "git push"; grep -n "gh pr merge" notes.md')],
  ['heredoc into a file', bash("cat > note.md <<'EOF'\ngh pr merge 1\ngit push origin main\nEOF\necho saved")],
  ['commit message heredoc in a substitution', bash("git commit -m \"$(cat <<'EOF'\nfix (1) of 2) parsing\n\ngh pr merge\nEOF\n)\" && git log -1")],
  ['npm dry-run publish', bash('npm publish --dry-run')],
  ['npm run and version', bash('npm run publish-check && npm version patch --no-git-tag-version')],
  ['curl GET', bash('curl -s https://api.github.com/repos/o/r')],
  ['curl POST elsewhere', bash('curl -X POST https://example.com/hook -d x')],
  ['git log piped', bash('git log --oneline | grep push')],
  ['PowerShell read', ps('$s = gh pr view 5 --json state | ConvertFrom-Json')],
  ['GitHub MCP read', mcp('mcp__github__get_issue')],
  ['GitHub MCP list', mcp('mcp__github__list_pull_requests')],
  ['other MCP server', mcp('mcp__claude-artifacts__publish_version')],
  ['other tool', {session_id: 'S1', tool_name: 'Read', tool_input: {file_path: 'x'}}],
];

test('non-writer: outward writes are denied, including obfuscated forms', () => {
  for (const [name, input] of DENY) assert.strictEqual(decision(input), 'deny', name);
});

test('non-writer: read-only commands and mentions pass', () => {
  for (const [name, input] of PASS) assert.strictEqual(decision(input), 'pass', name);
});

test('the writer passes; config gates the hook', () => {
  const write = bash('gh issue edit 12 -R owner/repo --add-label ready');
  assert.strictEqual(decision(write, CFG, {CLAUDE_CODE_HOST_SESSION_ID: 'local_writer'}), 'allow', 'host session id');
  assert.strictEqual(decision({...write, session_id: 'cli-uuid'}, {soleWriter: {writerSessions: ['cli-uuid']}}, {}), 'allow', 'hook session_id');
  assert.strictEqual(decision(write, {soleWriter: {writerSessions: ['local_writer'], writerRoles: ['writer']}}, {}), 'deny', 'a role is never a writer: the session declares it itself');
  assert.strictEqual(decision(write, {soleWriter: {writerRoles: ['writer']}}, {}), 'pass', 'roles alone name no writer');
  assert.strictEqual(decision(bash('gh issue edit 1', {session_id: 'local_writer'}), CFG, {CLAUDE_CODE_HOST_SESSION_ID: 'local_other'}), 'allow', 'pinned id as session_id');
  assert.strictEqual(decision(write, {}, ENV), 'pass', 'no writer configured');
  const sw1 = extra => ({soleWriter: {writerSessions: ['local_writer'], ...extra}});
  assert.strictEqual(decision(write, sw1({off: W8()})), 'pass', 'off by a waiver in force');
  assert.strictEqual(decision(write, sw1({off: true})), 'deny', 'a bare off is ignored');
  assert.strictEqual(decision(write, sw1({off: W8({expires: '2026-12-17'})})), 'deny', 'an expired off is ignored');
  assert.strictEqual(decision(write, sw1({off: {expires: '2026-12-31'}})), 'deny', 'an off without reason is ignored');
  assert.strictEqual(decision(write, sw1({allow: [W8({pattern: '^gh issue edit 12 '})]})), 'allow', 'allowlisted by a waiver');
  assert.strictEqual(decision(write, sw1({allow: ['^gh issue edit 12 ']})), 'deny', 'a bare pattern is ignored');
  assert.strictEqual(decision(write, sw1({allow: [W8({pattern: '^gh issue edit 12 ', expires: '2026-12-01'})]})), 'deny', 'an expired allow is ignored');
  assert.strictEqual(decision(write, sw1({allow: [W8({pattern: '('})]})), 'deny', 'an invalid pattern is ignored');
  assert.strictEqual(decision(mcp('mcp__gitea__create_issue'), {soleWriter: {writerSessions: ['w'], mcpServers: ['gitea']}}, ENV), 'deny', 'configured MCP server');
  const d = sw.decide(write, {...CFG, configGuard: {ownerCommand: 'npx owner-cli hooks config'}}, ENV, NOW);
  assert.match(d.message, /^Outward write \(gh issue edit\)/);
  assert.match(d.message, /External writes go only through the Writer \(session local_writer\)\. Send it a Request card/);
  assert.match(d.message, /Read-only commands/);
  assert.match(d.message, /propose the re-pin for the person.s approval: npx owner-cli hooks config propose writer --session local_other\./);
  assert.strictEqual(sw.decide(write, {soleWriter: {writerSessions: ['w'], channel: 'X'}}, ENV, NOW).message.includes('only through X.'), true, 'own channel');
});

test('git push: a remote that the same script points at a local folder passes, an unknown one does not', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sole-writer-script-')), R = root.replace(/\\/g, '/');
  const gh = path.join(root, 'gh');
  fs.mkdirSync(path.join(gh, '.git'), {recursive: true});
  fs.writeFileSync(path.join(gh, '.git', 'config'), '[remote "origin"]\n\turl = https://github.com/o/r.git\n');
  const at = (command, cwd = root) => sw.writesOf({tool_name: 'Bash', tool_input: {command}, cwd}).length;
  const pass = [
    'git init -q --bare r.git; git init -q w; cd w; git remote add origin ../r.git; git push origin HEAD:main',
    'git init -q --bare r.git; git init -q w; cd w; git remote add origin ../r.git\ntry(){ git push origin HEAD:main 2>&1 | head -4; }\ntry',
    'git init --bare r.git && git clone r.git w && cd w && git push',
    'git clone -o up ./r.git w && git -C w push up main',
    'git init w && cd w && git config remote.origin.url ../r.git && git push origin main',
    `SP="${R}"; mkdir -p "$SP/a" && cd "$SP/a"; git init -q; git remote add origin "$SP/r.git"; git push origin main`,
    `export B=${R}/r.git\ngit init w; cd w; git push "\${B}" main`,
    `SP="${R}"; B="$SP/x"; G="$B/#a garden"; git init -q --bare "$B/r.git"; git init -q "$B/w"; cd "$B/w"; git remote add origin "$B/r.git"; git push -q origin main; echo "$?"; git push -q origin main`,
    `A=${R}; B=$A/b; C=$B/c.git; git push "$C" main`,
    // A loop that pushes to local bare copies named by the loop variable (a reported false refusal), also in a
    // folder whose name holds a space.
    `D="${R}/a garden/02.1"; git push -q "$D/x.git" main`,
    `D='${R}/a garden'; for c in a b; do git push "$D/$c.git" main; done`,
    `D="${R}/#a garden/es-1/02.1"; cd "$D"; L=${R}/line; A=8f68; B=ffb3\nfor c in copy-same copy-moved; do git -C $L push -q "$D/$c.git" $A:refs/heads/main $B:refs/pull/2/head || exit 1; done`,
  ];
  const deny = [
    'git init w; cd w; git remote add origin https://github.com/o/r.git; git push origin main',
    'git init w; cd w; git remote add origin ../r.git; git remote set-url origin git@github.com:o/r.git; git push origin main',
    'git init w; cd w; git remote add origin ../r.git; p(){ git push origin main; }; git remote set-url --push origin https://github.com/o/r.git; p',
    'git init w; cd w; git remote add origin ../r.git; git push other main',
    'git init w; cd w; git remote add origin "$URL"; git push origin main',
    'git remote add origin ../r.git; cd "$W"; git push origin main',
    'git remote add origin ../r.git; git config url.https://github.com/.insteadOf ../; git push origin main',
    'git remote add old ../r.git; git remote rename old origin; git push origin main',
    `B=${R}/r.git; B=https://github.com/o/r.git; git push "$B" main`,
    `read B; B=${R}/r.git; git push "$B" main`,
    'U=https://github.com/o/r.git; git push "$U" main',
    'H=https://github.com; U="$H/o/r.git"; git remote add origin "$U"; git push origin main',
    `A=${R}; A=https://github.com/o; B="$A/r.git"; git push "$B" main`,
    `B="$A/r.git"; git push "$B" main`,
    `cd "${R}/gh"; git remote add origin ../r.git; git push origin main`,
    'for c in a b; do git push "$NOPE/$c.git" main; done',
    'for r in origin up; do git push $r main; done',
    `D="${R}/a b"; D="https://github.com/o"; git push "$D/r.git" main`,
    'D="https://github.com/o/r.git x"; git push $D main',
  ];
  for (const c of pass) assert.strictEqual(at(c), 0, c);
  for (const c of deny) assert.strictEqual(at(c), 1, c);
  assert.strictEqual(at(`B=${R}/r.git; git push "$B" main; gh pr merge 1`), 1, 'another write in the script still counts');
  // A value that would read as a comment or a quote once put in is not put in, so nothing after it is hidden.
  for (const c of [`C="${R}/r.git #"; git push $C main; gh pr merge 1`, `C=#x; git push ${R}/r.git $C; gh pr merge 1`, `C="${R}/r'x"; git push $C main; gh pr merge 1`])
    assert.ok(at(c) >= 1, c);
  assert.strictEqual(at(`D="${R}/#a/02.1"; git push "$D/r.git" main`), 0, '# inside a word stays plain text');
});

test('git push resolves a named remote: a local URL passes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sole-writer-git-'));
  const work = path.join(root, 'w');
  fs.mkdirSync(path.join(work, '.git'), {recursive: true});
  fs.writeFileSync(path.join(work, '.git', 'config'), '[core]\n\tbare = false\n[remote "origin"]\n\turl = ../r.git\n[remote "gh"]\n\turl = git@github.com:o/r.git\n[remote "mixed"]\n\turl = ../r.git\n\tpushurl = https://github.com/o/r.git\n');
  const at = command => sw.writesOf({tool_name: 'Bash', tool_input: {command}, cwd: work}).length;
  assert.strictEqual(at('git push origin main'), 0, 'origin is a local path');
  assert.strictEqual(at('git push'), 0, 'no remote: origin');
  assert.strictEqual(at('git push gh main'), 1, 'GitHub remote');
  assert.strictEqual(at('git push mixed main'), 1, 'pushurl wins');
  assert.strictEqual(at(`cd ${root} && git -C w push origin main`), 0, 'cd and -C are followed');
  assert.strictEqual(sw.writesOf({tool_name: 'Bash', tool_input: {command: 'git push origin main'}, cwd: root}).length, 1, 'no repository: denied');
  // A worktree's .git file points at the common directory.
  const wt = path.join(root, 'wt');
  fs.mkdirSync(path.join(work, '.git', 'worktrees', 'wt'), {recursive: true});
  fs.writeFileSync(path.join(work, '.git', 'worktrees', 'wt', 'commondir'), '../..\n');
  fs.mkdirSync(wt);
  fs.writeFileSync(path.join(wt, '.git'), `gitdir: ${path.join(work, '.git', 'worktrees', 'wt')}\n`);
  assert.strictEqual(sw.writesOf({tool_name: 'Bash', tool_input: {command: 'git push origin x'}, cwd: wt}).length, 0, 'worktree');
  // A readable GraphQL query file is checked for a mutation.
  fs.writeFileSync(path.join(root, 'q.graphql'), 'query { viewer { login } }');
  fs.writeFileSync(path.join(root, 'm.graphql'), 'mutation { closeIssue(input:{issueId:"I"}) { issue { id } } }');
  assert.strictEqual(sw.writesOf({tool_name: 'Bash', tool_input: {command: 'gh api graphql -F query=@q.graphql'}, cwd: root}).length, 0);
  assert.strictEqual(sw.writesOf({tool_name: 'Bash', tool_input: {command: 'gh api graphql -F query=@m.graphql'}, cwd: root}).length, 1);
  assert.strictEqual(sw.writesOf({tool_name: 'Bash', tool_input: {command: "gh api graphql --input - <<'EOF'\n{\"query\":\"mutation { x }\"}\nEOF"}, cwd: root}).length, 1, 'stdin heredoc');
});

test('parser: words, chains, substitutions and heredoc bodies', () => {
  const cmds = sw.parseScript("A=1 gh  pr 'merge' \"1\" && echo $(git push) | cat <<'E'\nbody\nE\nnext");
  assert.deepStrictEqual(cmds.map(c => c.words), [['A=1', 'gh', 'pr', 'merge', '1'], ['git', 'push'], ['echo', '$()'], ['cat'], ['next']]);
  assert.deepStrictEqual(cmds[3].bodies, ['body\n']);
  assert.deepStrictEqual(sw.parseScript('echo `a b` 2>&1 > out.txt').map(c => c.words), [['a', 'b'], ['echo', '$()']]);
  assert.deepStrictEqual(sw.parseScript("Write-Host 'it''s' `\n  done", 'pwsh').map(c => c.words), [['Write-Host', "it's", 'done']]);
});

test('script: deny output, writer allowed and logged, reads silent, fail open', () => {
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'sole-writer-project-'));
  fs.mkdirSync(path.join(project, '.cadence', 'hooks'), {recursive: true});
  fs.writeFileSync(path.join(project, '.cadence', 'hooks', 'config.json'), JSON.stringify(CFG));
  const runHook = (input, extra = {}) => spawnSync(process.execPath, [path.join(__dirname, '..', 'hooks', 'sole-writer.cjs')],
    {input: JSON.stringify(input), encoding: 'utf8', env: {...process.env, CLAUDE_PROJECT_DIR: project, CLAUDE_CODE_HOST_SESSION_ID: 'local_other', CADENCE_DELEGATE: '', ...extra}});
  const write = {session_id: 'S', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: {command: 'gh issue edit 1 --add-label x'}};
  const d = runHook(write);
  assert.strictEqual(d.status, 0);
  const out = JSON.parse(d.stdout).hookSpecificOutput;
  assert.strictEqual(out.permissionDecision, 'deny');
  assert.match(out.permissionDecisionReason, /Request card/);
  const w = runHook(write, {CLAUDE_CODE_HOST_SESSION_ID: 'local_writer'});
  assert.strictEqual(w.status, 0); assert.strictEqual(w.stdout, '');
  const r = runHook({...write, tool_input: {command: 'gh pr view 1'}});
  assert.strictEqual(r.status, 0); assert.strictEqual(r.stdout, '');
  const e = runHook(write, {CADENCE_HOOK_FORCE_ERROR: 'sole-writer'});
  assert.strictEqual(e.status, 0); assert.strictEqual(e.stdout, '');
  const lines = fs.readFileSync(path.join(project, '.cadence', 'hooks', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepStrictEqual(lines.map(l => [l.hook, l.decision]), [['sole-writer', 'deny'], ['sole-writer', 'allow'], ['sole-writer', 'error-open']]);
  assert.deepStrictEqual(lines[0].writes, ['gh issue edit']);
  assert.strictEqual(lines[0].host, 'local_other');
  assert.strictEqual(lines[1].host, 'local_writer');
});
