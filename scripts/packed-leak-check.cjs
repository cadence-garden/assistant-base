#!/usr/bin/env node
'use strict';
// Packed-content leak class: the files `npm pack` would publish must not contain a GitHub
// noreply address, a GitHub account id, a GitHub account URL other than cadence-garden, an
// npm scope other than @cadence-garden, or an account name from .github/identity.json.
// Only the exact strings in .github/packed-allowlist.json are exempt. Holds no names itself.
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
function scan(text, {identity, allow}) {
  for (const a of allow) text = text.split(a).join(' ');
  const hits = [];
  const add = (rule, re) => { for (const m of text.matchAll(re)) hits.push(rule + ': ' + m[0]); };
  add('noreply address', /[\w.+-]+@users\.noreply\.github\.com/gi);
  add('account id', /\b\d{5,}\+[\w-]+@/g);
  for (const m of text.matchAll(/(?<![\w.-])github\.com\/([A-Za-z0-9-]+)/gi)) if (m[1].toLowerCase() !== 'cadence-garden') hits.push('GitHub account URL: ' + m[0]);
  for (const m of text.matchAll(/(?<![\w@.\/-])@([a-z0-9][\w.-]*)\/[a-z0-9]/gi)) if (m[1].toLowerCase() !== 'cadence-garden') hits.push('npm scope: @' + m[1]);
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
  const config = {identity: read('identity.json'), allow: read('packed-allowlist.json').exact};
  if (!Array.isArray(config.allow) || config.allow.some(a => typeof a !== 'string' || a.length < 8)) throw Error('.github/packed-allowlist.json: exact must be a list of strings of at least 8 characters');
  const problems = [];
  for (const f of packedFiles(root)) {
    let t; try { t = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    for (const h of scan(t, config)) problems.push(f + ': ' + h);
  }
  return problems;
}
module.exports = {scan, check};
if (require.main === module) {
  const problems = check(process.cwd());
  if (problems.length) { for (const p of problems) console.error('FAIL ' + p); process.exit(1); }
  console.log('packed content ok: no account identifiers outside the exact allowlist');
}
