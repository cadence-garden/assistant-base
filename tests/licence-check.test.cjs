'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {check} = require('../scripts/licence-check.cjs');

const root = path.join(__dirname, '..');
const APACHE = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
const NOTICE = 'Example\nCopyright 2026 The Example authors\n';
const OWN = '# Example Licence\n\n' + 'You may use the software for your own work. '.repeat(40);

function problems(license, files, packed = Object.keys(files)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'licence-'));
  try {
    for (const [f, text] of Object.entries({'package.json': JSON.stringify({name: 'example', version: '1.0.0', license}), ...files})) fs.writeFileSync(path.join(dir, f), text);
    return check(dir, {packed: () => packed});
  } finally { fs.rmSync(dir, {recursive: true, force: true}); }
}
const apache = {LICENSE: APACHE, NOTICE, 'README.md': '# Example\n\n## Licence\n\nApache-2.0. See [LICENSE](LICENSE).\n'};
const own = {'LICENSE.md': OWN, 'README.md': '# Example\n\n## Licence\n\nNot open source. See [LICENSE.md](LICENSE.md).\n\n## More\n'};
const SEE = 'SEE LICENSE IN LICENSE.md';

test('this repository passes, with its real packed package', () => assert.deepStrictEqual(check(root), []));

test('a complete Apache package and a complete package with its own licence pass', () => {
  assert.deepStrictEqual(problems('Apache-2.0', apache), []);
  assert.deepStrictEqual(problems('Apache-2.0', {...apache, LICENSE: APACHE.replace(/\r?\n/g, '\r\n')}), []);
  assert.deepStrictEqual(problems(SEE, own), []);
});

test('a missing or undecided licence field fails', () => {
  for (const value of [undefined, 'UNLICENSED', 'MIT', 'SEE LICENSE IN ../LICENSE']) assert.match(problems(value, apache)[0], /"license" is/);
});

test('a missing, changed or unfinished licence file fails', () => {
  const {LICENSE, ...without} = apache;
  assert.match(problems('Apache-2.0', without).join(), /LICENSE is missing/);
  assert.match(problems('Apache-2.0', {...apache, LICENSE: LICENSE.slice(0, 5000)}).join(), /not the complete/);
  assert.match(problems('Apache-2.0', {...apache, NOTICE: 'Copyright [yyyy] [name of copyright owner]\n'}).join(), /NOTICE needs/);
  for (const open of ['[LICENSOR]', '[PLACE OF JURISDICTION]', '[DATE]', '<!-- LAWYER 1 -->', 'TODO']) assert.match(problems(SEE, {...own, 'LICENSE.md': OWN + open}).join(), /not finished/, open);
  assert.match(problems(SEE, {...own, 'LICENSE.md': 'See the website.'}).join(), /too short/);
});

test('a second licence file, a README that disagrees and a package without the text fail', () => {
  assert.match(problems(SEE, {...own, LICENSE: APACHE}).join(), /second licence file/);
  assert.match(problems(SEE, {...own, 'README.md': '## Licence\n\nApache-2.0, see LICENSE.md.\n'}).join(), /another licence/);
  assert.match(problems('Apache-2.0', {...apache, 'README.md': '# Example\n'}).join(), /no Licence section/);
  assert.match(problems('Apache-2.0', apache, ['LICENSE', 'README.md']).join(), /does not contain NOTICE/);
});
