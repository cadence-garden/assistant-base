'use strict';
const test = require('node:test');
const assert = require('node:assert');
test('base and tool roles compose and verify', () => {
  const base = require('..');
  assert.strictEqual(base.verify().valid, true);
  assert.deepStrictEqual(base.roles().map(r => r.id), ['base-assistant']);
  const tools = require('../toolshed');
  assert.strictEqual(tools.verify().valid, true);
  for (const id of ['publisher', 'source-reader', 'instance-crud']) assert.ok(tools.roles().some(r => r.id === id), id);
});
test('authoring is not part of the public runtime', () => {
  assert.strictEqual(require('..').agentCreate, undefined);
});
