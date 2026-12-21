'use strict';
// Config guard, compared with itself: config-guard.decisions.json holds a fixed list of commands with the
// answers the guard gave before its check of variables was made faster. A command that was denied and now
// passes fails here, and so does the reverse. Where an old answer was wrong, the command stands in CHANGED
// with the reason; the list itself stays as it was recorded. The commands come from the guard's own tests
// (here without the files those tests create) and from variables that are set, changed, appended, swapped,
// used before they are set, set in loops and subshells, or named twice in one word.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const LIST = require('./config-guard.decisions.json');

const CHANGED = {
  // Bash copies to settings.json/settings.json here. The old check paired .claude with settings.json,
  // two values that $b never has at the same time.
  'b=.claude; b=settings.json; cp "/kit/$b" "$b/$b"': 'pass'
};

// In the list, {T} is the temporary folder, {P} the project's name in it and {H} this package; b, d and
// m after the letter give the same path with \, with \\ and in the /c/ form.
function evaluate(file) {
  const guard = require(file), temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'guard-decisions-'));
  for (const d of ['.cadence/hooks', '.claude', 'docs']) fs.mkdirSync(path.join(root, d), {recursive: true});
  fs.writeFileSync(path.join(root, '.claude', 'settings.json'), '{}');
  const forms = {b: p => p, d: p => p.replace(/\\/g, '\\\\'), m: p => p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (x, d) => '/' + d.toLowerCase()), '': p => p.replace(/\\/g, '/')};
  const fill = c => c.replace(/\{([THP])([bdm]?)\}/g, (x, k, f) => k === 'P' ? path.basename(root) : forms[f](k === 'T' ? temp : path.resolve(path.dirname(file), '..')));
  // The clock stands still: a busy computer changes no answer.
  return (tool, command) => guard.decide({tool_name: tool, tool_input: {command: fill(command)}, cwd: root}, {}, root, new Date(), {time: () => 0}).decision;
}
module.exports = {evaluate};

test('guard: every command of the recorded list gets the recorded answer, except the named ones', () => {
  const answer = evaluate(path.join(__dirname, '..', 'hooks', 'config-guard.cjs')), other = [], named = new Set();
  let count = 0;
  for (const [group, sets] of Object.entries(LIST)) for (const [key, commands] of Object.entries(sets)) {
    const [shell, recorded, system] = key.split(' ');
    if (system === 'windows' && process.platform !== 'win32') continue; // drive letters and \ paths
    for (const c of commands) {
      count++;
      if (CHANGED[c]) named.add(c);
      const expected = CHANGED[c] || recorded, now = answer(shell === 'bash' ? 'Bash' : 'PowerShell', c);
      if (now !== expected) other.push(`${group}: ${expected} -> ${now}: ${c}`);
    }
  }
  assert.deepStrictEqual(other, []);
  assert.deepStrictEqual([...named], Object.keys(CHANGED), 'each named command stands in the list');
  assert.ok(count > 550, count + ' commands compared');
});
