#!/usr/bin/env node
'use strict';
// Licence gate: the licence file exists and is complete, package.json and the README agree
// with it, and the packed package contains it.
//   "license": "Apache-2.0"               LICENSE is the unchanged Apache text, plus a NOTICE
//   "license": "SEE LICENSE IN <file>"    <file> is a finished text: no placeholder, no draft note
// Any other value fails, so a new package needs a decision before its first merge.
// Usage: node scripts/licence-check.cjs [<package folder>]   (default: the current folder;
// name the build folder when the package is packed from one)
const {execFileSync} = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// SHA-256 of https://www.apache.org/licenses/LICENSE-2.0.txt with LF line ends, trimmed.
const APACHE = '283ea6cc2997a1a70da0049e09adf9317bb60ca1b51279b65196b83a69e1996b';
const digest = text => crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n').trim()).digest('hex');
// [LICENSOR], [PLACE OF JURISDICTION], [yyyy], {name}, TODO, and review notes.
const UNFINISHED = /\[[A-Z][A-Z ,]{2,}\]|\[yyyy\]|\[name of [^\]]*\]|\{[a-z_ -]+\}|\bTODO\b|\bTBD\b|<!--|\bDRAFT\b/;

function packedFiles(root) {
  const out = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {cwd: root, encoding: 'utf8', shell: process.platform === 'win32'}));
  return (Array.isArray(out) ? out[0] : Object.values(out)[0]).files.map(f => f.path.replaceAll('\\', '/'));
}
function check(root, {packed = packedFiles} = {}) {
  const problems = [], read = f => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return null; } };
  const pkg = JSON.parse(read('package.json') ?? '{}'), licence = pkg.license;
  const custom = /^SEE LICENSE IN ([\w.-]+)$/.exec(licence || '');
  let required;
  if (licence === 'Apache-2.0') {
    required = ['LICENSE', 'NOTICE'];
    const text = read('LICENSE'), notice = read('NOTICE');
    if (text === null) problems.push('LICENSE is missing');
    else if (digest(text) !== APACHE) problems.push('LICENSE is not the complete, unchanged Apache-2.0 text');
    if (notice === null) problems.push('NOTICE is missing');
    else if (!/^Copyright \d{4}/m.test(notice) || UNFINISHED.test(notice)) problems.push('NOTICE needs a copyright line and no placeholder');
  } else if (custom) {
    required = [custom[1]];
    const text = read(custom[1]);
    if (text === null) problems.push(custom[1] + ' is missing');
    else {
      const open = UNFINISHED.exec(text);
      if (open) problems.push(`${custom[1]} is not finished: ${JSON.stringify(open[0])}`);
      if (text.trim().length < 1000) problems.push(custom[1] + ' is too short to be a licence');
    }
  } else return [`package.json: "license" is ${JSON.stringify(licence)}; use "Apache-2.0" or "SEE LICENSE IN <file>"`];
  // A second licence file next to the declared one would contradict it.
  for (const f of fs.readdirSync(root)) if (/^(licen[cs]e|copying)([.-].*)?$/i.test(f) && !required.includes(f)) problems.push(`${f} is a second licence file; package.json names ${required[0]}`);
  const section = /^#+ *Licen[cs]e\b[^\n]*\n([\s\S]*?)(?=^#|$(?![\s\S]))/im.exec(read('README.md') || '');
  if (!section) problems.push('README.md has no Licence section');
  else if (!section[1].includes(required[0])) problems.push(`README.md: the Licence section does not name ${required[0]}`);
  else if (custom ? /apache/i.test(section[1]) : !/apache/i.test(section[1])) problems.push('README.md: the Licence section names another licence than package.json');
  const files = packed(root);
  for (const f of required) if (!files.includes(f)) problems.push(`the packed package does not contain ${f}`);
  return problems;
}
module.exports = {check};
if (require.main === module) {
  const problems = check(path.resolve(process.argv[2] || '.'));
  if (problems.length) { for (const p of problems) console.error('FAIL ' + p); process.exit(1); }
  console.log('licence ok: file, package.json, README and packed package agree');
}
