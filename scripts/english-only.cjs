#!/usr/bin/env node
'use strict';
// English-only gate: no tracked text file contains Cyrillic (U+0400-U+04FF). There is no
// allowlist. Binary files (a NUL byte in the first 8 KB) are skipped. Reports file, line and
// column only, never the text itself.
// Usage: node scripts/english-only.cjs [--root <git work tree>]
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CYRILLIC = /[\u0400-\u04ff]/g;

// [{line, column}] for every Cyrillic character in a text.
function findCyrillic(text) {
  const hits = [];
  text.split('\n').forEach((l, i) => { for (const m of l.matchAll(CYRILLIC)) hits.push({line: i + 1, column: m.index + 1}); });
  return hits;
}

function trackedFiles(root) {
  return execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024}).split('\0').filter(Boolean);
}

function check(root) {
  const problems = [];
  for (const f of trackedFiles(root)) {
    let buf; try { buf = fs.readFileSync(path.join(root, f)); } catch { continue; }
    if (buf.subarray(0, 8192).includes(0)) continue;
    for (const h of findCyrillic(buf.toString('utf8'))) problems.push(`${f}:${h.line}:${h.column}: Cyrillic character`);
  }
  return problems;
}

module.exports = {findCyrillic, check, CYRILLIC};
if (require.main === module) {
  const i = process.argv.indexOf('--root');
  const root = path.resolve(i > 0 ? process.argv[i + 1] : process.cwd());
  const problems = check(root);
  if (problems.length) { for (const p of problems) console.error('FAIL ' + p); process.exit(1); }
  console.log('english only: no Cyrillic in tracked text files');
}
