'use strict';
// A Publisher write that replaces existing text needs a guard expecting that text's live hash, so a
// text changed since the caller read it is refused (live_text_mismatch) instead of overwritten.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const py = require('../lib/python-runtime.cjs');

const ROOT = path.join(__dirname, '..');
const VALIDATOR = path.join(ROOT, 'payload', 'scripts', 'validate-publication-package.py');
const EXECUTE = path.join(ROOT, 'toolshed', 'payload', 'skills', 'publisher', 'publication-execute');
const H = 'a'.repeat(64);
const found = py.findPython();

// Calls live_text_gaps(action, arguments, target, guards) in the validator module itself.
function gaps(action, args, guards, target = 't') {
  const code = 'import importlib.util,json,sys\n' +
    's=importlib.util.spec_from_file_location("v",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)\n' +
    'a=json.loads(sys.argv[2]);print(json.dumps(m.live_text_gaps(*a)))';
  const r = spawnSync(found.argv[0], [...found.argv.slice(1), '-c', code, VALIDATOR, JSON.stringify([action, args, target, guards])], {encoding: 'utf8', windowsHide: true});
  assert.strictEqual(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}
const read = (action, expect, args = {}, target = 't') => ({action, target, target_id: '1', arguments: args, expect});

test('the validator refuses a text-replacing write without a live-text guard', {skip: !found.ok && found.problem}, () => {
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'b'}, [read('item.get', {state: 'open'})]), ['body_sha256']);
  assert.deepStrictEqual(gaps('item.update', {title_payload: 'x', body_payload: 'b'}, [read('item.get', {body_sha256: H})]), ['title_sha256']);
  assert.deepStrictEqual(gaps('change.update', {title_payload: 'x'}, [read('change.get', {head_sha: 'c'.repeat(40), body_sha256: H})]), ['title_sha256']);
  assert.deepStrictEqual(gaps('comment.update', {comment_id: '7', body_payload: 'b'}, [read('comment.list', {count: 1})]), ['body_sha256']);
  assert.deepStrictEqual(gaps('change.comment_update', {comment_id: '7', body_payload: 'b'}, [read('change.get', {body_sha256: H})]), ['body_sha256']);
});

test('the guard must read the same target and the same comment, with an exact hash', {skip: !found.ok && found.problem}, () => {
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'b'}, [read('item.get', {body_sha256: H}, {}, 'other')]), ['body_sha256']);
  assert.deepStrictEqual(gaps('comment.update', {comment_id: '7', body_payload: 'b'}, [read('comment.list', {body_sha256: H}, {comment_id: '8'})]), ['body_sha256']);
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'b'}, [read('item.get', {body_sha256: 'TODO'})]), ['body_sha256']);
  // Only an earlier verified output of the same hash field stands for a live hash: never the new text's hash or an id.
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'p'}, [read('item.get', {body_sha256: {rendered_payload_sha256: 'p'}})]), ['body_sha256']);
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'p'}, [read('item.get', {body_sha256: {from_operation: 'o1', field: 'id'}})]), ['body_sha256']);
});

test('with the live-text guard the same writes pass; writes that replace no text need none', {skip: !found.ok && found.problem}, () => {
  assert.deepStrictEqual(gaps('item.update', {title_payload: 'x', body_payload: 'b'}, [read('item.get', {body_sha256: H, title_sha256: H})]), []);
  assert.deepStrictEqual(gaps('item.update', {body_payload: 'b'}, [read('item.get', {body_sha256: {from_operation: 'op1', field: 'body_sha256'}})]), []);
  assert.deepStrictEqual(gaps('comment.update', {comment_id: '7', body_payload: 'b'}, [read('comment.list', {body_sha256: H}, {comment_id: '7'})]), []);
  assert.deepStrictEqual(gaps('change.comment_update', {comment_id: '7', body_payload: 'b'}, [read('change.feedback.comments', {complete: true, body_sha256: H}, {comment_id: '7'})]), []);
  assert.deepStrictEqual(gaps('item.update', {fields: {k: 'v'}}, []), []);
  for (const action of ['item.create', 'comment.add', 'change.comment', 'change.review', 'release.create'])
    assert.deepStrictEqual(gaps(action, {body_payload: 'b'}, []), [], action);
});

// A whole execute package through validate(): item.update replacing title and body. Its guard holds the
// body hash (the older rule) and, in the second run, the title hash (the live-text rule alone).
function runPackage(withTitleGuard) {
  const os = require('node:os');
  const crypto = require('node:crypto');
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-text-')).replace(/\\/g, '/');
  assert.strictEqual(spawnSync('git', ['init', '-q', dir], {windowsHide: true}).status, 0);
  fs.writeFileSync(dir + '/.gitignore', 'art/\n');
  fs.mkdirSync(dir + '/art');
  const deployment = 'tracker: {provider: github, account: bot, organization: o, repository: r}\nprovider_actions: {env.check_auth: x, item.get: x, item.update: x}\n';
  fs.writeFileSync(dir + '/deployment.yaml', deployment);
  fs.writeFileSync(dir + '/art/title.md', 'New title\n');
  fs.writeFileSync(dir + '/art/body.md', 'New body\n');
  const r = (action, expect) => ({action, target: 't', target_id: 5, arguments: {}, expect});
  const pkg = {
    schema_version: 1, package_id: 'p1', package_sha256: null, mode: 'execute', profile: 'publisher',
    caller: {role: 'coordinator', run_id: 'r1', assignment_id: 'a1', authorization_ref: 'auth', readiness_ref: 'ready', permitted_actions: ['item.update']},
    bindings: {deployment: {path: dir + '/deployment.yaml', sha256: sha(deployment)}, provider: 'github', account: 'bot', tracker_repository: 'o/r',
      target_repository: 'o/r', target_binding: null, actions: ['env.check_auth', 'item.get', 'item.update'], attachment_hosts: []},
    targets: {t: {scope: 'tracker', kind: 'item', repository: 'o/r', id: 5, selector: {}}},
    artifact_root: dir + '/art',
    payloads: {title: {path: dir + '/art/title.md', sha256: sha('New title\n'), content_type: 'text/markdown', slots: {}},
      body: {path: dir + '/art/body.md', sha256: sha('New body\n'), content_type: 'text/markdown', slots: {}}},
    policy: {evidence: 'none', branch_media: 'forbid', allowed_media_paths: [], body_format_ref: 'fmt', acceptance_refs: ['acc']},
    lease: {path: dir + '/lease.json', owner: 'coordinator', grant_id: 'g1', target_keys: ['t'], expires_at: '2099-01-01T00:00:00Z'},
    outputs: {checkpoint: dir + '/art/checkpoint.json', result: dir + '/art/result.json'},
    limits: {max_retries: 1}, draft: null,
    operations: [{id: 'op1', action: 'item.update', target: 't', target_id: 5, arguments: {title_payload: 'title', body_payload: 'body'}, depends_on: [],
      guards: [r('env.check_auth', {account: 'bot'}), r('item.get', {state: 'open', body_sha256: H, ...(withTitleGuard ? {title_sha256: 'b'.repeat(64)} : {})})],
      dedupe: {key: 'k1', reads: [r('item.get', {state: 'open'})]},
      verify: [r('item.get', {body_sha256: {rendered_payload_sha256: 'body'}, title_sha256: {rendered_payload_sha256: 'title'}})]}],
  };
  const file = dir + '/art/package.json';
  const py_ = (...a) => spawnSync(found.argv[0], [...found.argv.slice(1), VALIDATOR, file, ...a], {encoding: 'utf8', windowsHide: true});
  fs.writeFileSync(file, JSON.stringify(pkg));
  const digest = py_('--print-hash').stdout.trim();
  fs.writeFileSync(file, JSON.stringify({...pkg, package_sha256: digest}));
  return py_('--expected-sha256', digest);
}

test('validate() refuses a whole package without the title live hash and accepts it with', {skip: !found.ok && found.problem}, () => {
  const refused = runPackage(false);
  assert.strictEqual(refused.status, 1, refused.stdout + refused.stderr);
  assert.match(refused.stderr, /live_text_guard_missing: item\.update requires a live-text guard on its own target expecting title_sha256/);
  const passed = runPackage(true);
  assert.strictEqual(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /Valid execute publication package p1 \(offline only\)/);
});

test('the contract, the Skill and the result template name the refusal live_text_mismatch', () => {
  for (const file of ['references/package-contract.md', 'SKILL.md', 'templates/result.template.yaml'])
    assert.match(fs.readFileSync(path.join(EXECUTE, file), 'utf8'), /live_text_mismatch/, file);
  assert.match(fs.readFileSync(path.join(EXECUTE, 'references/package-contract.md'), 'utf8'), /\*\*Live-text guard:\*\*/);
});
