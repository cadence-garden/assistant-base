#!/usr/bin/env node
'use strict';
// Packed-content leak class: the files `npm pack` would publish must not contain a GitHub
// noreply address, a GitHub account id, a GitHub account URL other than cadence-garden, an
// npm scope other than @cadence-garden, an account name from .github/identity.json, or a
// letter of a non-Latin script (the products are English only).
// Only the exact strings listed per file in .github/packed-allowlist.json are exempt, and each
// must occur exactly the listed number of times in that file. Holds no names itself.
// Usage: node scripts/packed-leak-check.cjs
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function accounts(identity) {
  const ids = [identity.expected, identity.historical?.identity].filter(Boolean);
  return ids.map(i => {
    const m = /^(.+?) <([^>]+)>$/.exec(i) || [];
    return {name: m[1], id: (/^(\d+)\+/.exec(m[2] || '') || [])[1] || null};
  });
}
function scan(text, {identity, allow = {}}) {
  const hits = [];
  for (const [a, count] of Object.entries(allow)) {
    const n = text.split(a).length - 1;
    if (n !== count) hits.push(`allowlist count: ${JSON.stringify(a)} occurs ${n} times, expected ${count}`);
    text = text.split(a).join(' ');
  }
  const add = (rule, re) => { for (const m of text.matchAll(re)) hits.push(rule + ': ' + m[0]); };
  add('noreply address', /[\w.+-]+@users\.noreply\.github\.com/gi);
  add('account id', /\b\d{5,}\+[\w-]+@/g);
  for (const m of text.matchAll(/(?<![\w-])(?:[\w-]+\.)?github\.com[/:]([A-Za-z0-9-]+)/gi)) if (m[1].toLowerCase() !== 'cadence-garden' && !/^docs\.|^api\.|^raw\./i.test(m[0].replace(/^[^\w]*/, ''))) hits.push('GitHub account URL: ' + m[0]);
  for (const m of text.matchAll(/(?<![\w@.-])@([a-z0-9][\w.-]*)\/[a-z0-9]/gi)) if (m[1].toLowerCase() !== 'cadence-garden') hits.push('npm scope: @' + m[1]);
  const foreign = [...text.matchAll(/(?![\p{Script=Latin}])\p{L}/gu)];
  if (foreign.length) hits.push(`non-English script: ${foreign.length} letters, first at offset ${foreign[0].index}`);
  for (const {name, id} of accounts(identity)) {
    if (name) for (const m of text.matchAll(new RegExp('(?<![\\w-])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w-])', 'gi'))) hits.push('account name: ' + m[0]);
    if (id) for (const m of text.matchAll(new RegExp('\\b' + id + '\\b', 'g'))) hits.push('account id: ' + m[0]);
  }
  return hits;
}
function packedFiles(root) {
  const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {cwd: root, encoding: 'utf8', shell: process.platform === 'win32'});
  return JSON.parse(out)[0].files.map(f => f.path);
}
function check(root) {
  const read = f => JSON.parse(fs.readFileSync(path.join(root, '.github', f), 'utf8'));
  const identity = read('identity.json'), files = read('packed-allowlist.json').files || {};
  for (const [file, list] of Object.entries(files)) for (const [a, n] of Object.entries(list)) if (a.length < 8 || !Number.isInteger(n) || n < 1) throw Error(`.github/packed-allowlist.json: ${file}: each entry is an exact string of at least 8 characters with a count of at least 1`);
  const packed = packedFiles(root);
  for (const file of Object.keys(files)) if (!packed.includes(file)) throw Error(`.github/packed-allowlist.json: ${file} is not a packed file`);
  const problems = [];
  for (const f of packed) {
    let t; try { t = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const h of scan(t, {identity, allow: files[f]})) problems.push(f + ': ' + h);
  }
  return problems;
}
module.exports = {scan, check};
if (require.main === module) {
  const problems = check(process.cwd());
  if (problems.length) { for (const p of problems) console.error('FAIL ' + p); process.exit(1); }
  console.log('packed content ok: no account identifiers outside the exact allowlist');
}
