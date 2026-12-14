#!/usr/bin/env node
'use strict';
// Commit identity gate. Every commit in the checked range must have author and committer
// equal to the expected identity in .github/identity.json and carry no trailers. Commits
// that are ancestors of (or equal to) `historical.upTo` may instead carry the historical
// identity. The script holds no identity itself. Fails closed.
// Usage: node scripts/identity-check.cjs [<base> | --full]   (default base: origin/main)
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const git = (...args) => execFileSync('git', args, {encoding: 'utf8'}).trim();
const root = git('rev-parse', '--show-toplevel');
const config = JSON.parse(fs.readFileSync(path.join(root, '.github', 'identity.json'), 'utf8'));
if (typeof config.expected !== 'string' || !/^[^<>]+ <[^<>@\s]+@[^<>\s]+>$/.test(config.expected)) throw Error('.github/identity.json: expected must be "Name <email>"');
const hist = config.historical || null;
if (hist && !(typeof hist.identity === 'string' && /^[0-9a-f]{40}$/.test(hist.upTo || ''))) throw Error('.github/identity.json: historical needs identity and a full 40-hex upTo commit');

const arg = process.argv[2] || 'origin/main';
const range = arg === '--full' ? ['HEAD'] : [arg + '..HEAD'];
const commits = git('rev-list', ...range).split('\n').filter(Boolean);
const isHistorical = c => { if (!hist) return false; try { execFileSync('git', ['merge-base', '--is-ancestor', c, hist.upTo], {stdio: 'ignore'}); return true; } catch { return false; } };

const problems = [];
for (const c of commits) {
  const [author, committer] = git('log', '-1', '--format=%an <%ae>%n%cn <%ce>', c).split('\n');
  const trailers = git('log', '-1', '--format=%(trailers:only,unfold)', c);
  const allowed = isHistorical(c) ? [config.expected, hist.identity] : [config.expected];
  if (!allowed.includes(author)) problems.push(`${c} author: ${author}`);
  if (!allowed.includes(committer)) problems.push(`${c} committer: ${committer}`);
  if (trailers) problems.push(`${c} has trailers: ${trailers.replace(/\n/g, ' | ')}`);
}
if (problems.length) { for (const p of problems) console.error('FAIL ' + p); process.exit(1); }
console.log(`identity ok: ${commits.length} commits (${arg})`);
