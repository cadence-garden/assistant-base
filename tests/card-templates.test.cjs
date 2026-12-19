'use strict';
// The ticket-channel hook names its templates in its own refusal. A card written from any of them
// must pass, so the templates and the hook cannot drift apart.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const ticket = require('../hooks/ticket-channel.cjs');

const ROOT = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const fill = t => t.replace(/<[^>]+>/g, 'three risks, listed in the issue');
// A card template given as a table of fields: the filled card keeps the field names.
const rows = (t, values) => t.split('\n').flatMap(l => {
  const name = (/^\|\s*([^|]+?)\s*\|/.exec(l) || [])[1];
  return name && !/^(Field|-+|:?-+:?)$/.test(name) ? [`| ${name} | ${values[name] || 'as agreed'} |`] : [];
}).join('\n');

const CARDS = {
  'payload/docs/process/standards/agent-communication.md': t => {
    const part = t.slice(t.indexOf('## Request card'), t.indexOf('**Receiver returns**'));
    return '## Request card\n| Field | Value |\n|---|---|\n' + rows(part, {'Reply required': 'Yes, the list', Request: 'List the risks.'});
  },
  'payload/cadence-patterns/templates/callback-ticket.md': fill,
  'payload/cards/question-card.md': t => t.split('\n')[0] + '\n| Field | Value |\n|---|---|\n' + rows(t.slice(0, t.indexOf('## Reply')), {question: 'Which browsers?', sources_checked: 'handoff (read): no list'}),
};

test('a card written from each template the refusal names is accepted', () => {
  const said = ticket.decide({tool_name: 'SendMessage', tool_input: {to: 'x', message: 'just a note'}}, null);
  assert.strictEqual(said.decision, 'redirect', 'free text stays refused');
  const named = said.message.split('Templates: ')[1].replace(/\.$/, '').split(', ').map(p => p.slice(p.indexOf('payload/')));
  assert.deepStrictEqual([...named].sort(), Object.keys(CARDS).sort(), 'a template named in the refusal has a case here');
  for (const f of named) assert.deepStrictEqual([f, ticket.check(CARDS[f](read(f))).ok], [f, true]);
});

test('a Callback with its answers under headings: the template text or nothing there is not an answer', () => {
  const t = read('payload/cadence-patterns/templates/callback-ticket.md');
  assert.match(ticket.check(t).why, /template text/);
  const cb = (result, outcome) => `# Callback: resume planner\n**Return to:** planner\n\n## Result of the delegated work\n${result}\n\n## Outcome and limitations\n${outcome}\n`;
  assert.strictEqual(ticket.check(cb('Three risks.', 'Complete.')).ok, true);
  assert.strictEqual(ticket.check(cb('<https://example.com/1>', 'Complete.')).ok, true);
  assert.strictEqual(ticket.check(cb('Three risks.', '`<Actual observed outcome>`')).ok, false);
  assert.match(ticket.check(cb('', '')).why, /no Result or Outcome/);
  assert.strictEqual(ticket.check('Some results are ready.\n## Result\nthree risks').ok, false, 'a heading alone makes no Callback');
});
