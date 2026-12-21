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

test('the contract, the Skill and the result template name the refusal live_text_mismatch', () => {
  for (const file of ['references/package-contract.md', 'SKILL.md', 'templates/result.template.yaml'])
    assert.match(fs.readFileSync(path.join(EXECUTE, file), 'utf8'), /live_text_mismatch/, file);
  assert.match(fs.readFileSync(path.join(EXECUTE, 'references/package-contract.md'), 'utf8'), /\*\*Live-text guard:\*\*/);
});
