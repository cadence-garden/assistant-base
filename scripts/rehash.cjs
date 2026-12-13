'use strict';
// Recompute (default) or check (--check) the sha256 file list of each package manifest.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const check = process.argv.includes('--check');
const walk = (dir, base = dir) => fs.readdirSync(dir, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replaceAll('\\', '/')]);
let stale = 0;
for (const dir of [".","toolshed"].map(d => path.join(root, d))) {
  const mf = path.join(dir, 'package-manifest.json');
  const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const files = walk(path.join(dir, 'payload')).sort().map(p => ({path: p, owner: meta.name, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, 'payload', p))).digest('hex')}));
  if (JSON.stringify(files) !== JSON.stringify(m.files) || m.name !== meta.name || m.version !== meta.version) {
    stale++;
    if (!check) { m.name = meta.name; m.version = meta.version; m.files = files; fs.writeFileSync(mf, JSON.stringify(m, null, 2) + '\n'); }
  }
}
if (check && stale) { console.error(stale + ' manifest(s) out of date; run npm run build'); process.exit(1); }
console.log(check ? 'manifests current' : 'manifests written');
