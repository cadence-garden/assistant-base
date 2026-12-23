'use strict';
// Every contextual module of the package stays within the byte budget the package declares. A host
// refuses a garden whose module is too large ("Contextual module source budget exceeded"), so the
// budget is checked here and not first in a garden.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const size = rel => fs.statSync(path.join(root, 'payload', rel)).size;

test('every contextual module of the manifest fits its budget', () => {
  const conduct = JSON.parse(fs.readFileSync(path.join(root, 'package-manifest.json'), 'utf8')).contextualConduct;
  const limit = conduct.budget.maxModuleBytes;
  assert.ok(Number.isSafeInteger(limit) && limit > 0, 'the manifest declares maxModuleBytes');
  const over = conduct.modules.map(m => ({id: m.id, bytes: m.resources.reduce((sum, r) => sum + size(r), 0)})).filter(m => m.bytes > limit);
  assert.deepStrictEqual(over, [], `modules above ${limit} bytes`);
});
