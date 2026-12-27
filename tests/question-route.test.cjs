'use strict';
// A question goes up, to the one who started the asker, never sideways to the owner of another area.
// One text holds the whole rule; no other text may send a question another way.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', 'payload');
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\s+/g, ' ');
const RULE = 'agents/base-assistant/modules/cards-and-callbacks.md';

test('the module for sending a question holds the whole rule', () => {
  const text = read(RULE);
  for (const part of [
    'A question outside your own area goes to the one who started you, the parent chat or parent assistant.',
    'Whoever gets it answers if it lies in their area, otherwise passes it on upwards.',
    'Only the Gardener, as the top assistant, asks a person, by its own rules.',
    'The question carries where was looked, a recommendation and what goes on meanwhile; it is passed on unchanged, with additions beside it.',
    'The answer comes down the same way and is written down, so that nobody asks it again.',
  ]) assert.ok(text.includes(part), part);
  const map = JSON.parse(fs.readFileSync(path.join(root, 'agents/base-assistant/context-map.json'), 'utf8'));
  assert.ok(map.modules.some(m => m.triggers.includes('question.send') && m.resources.includes(RULE)), 'loaded when a question is sent');
});

test('the texts that say where a question goes name the one who started the asker', () => {
  for (const p of ['agents/base-assistant/core.md', 'agents/base-assistant/modules/senior-mindset.md', 'instructions/delegation-status.md', 'cadence-patterns/patterns/19-ask-only-what-the-human-holds.md']) assert.match(read(p), /the one who started (you|it)/i, p);
  assert.match(read('instructions/human-questions.md'), /Then ask the assistant that started you; the top assistant asks the one whose area it is, by Request card/, 'before a person');
  assert.match(read('cadence-patterns/patterns/20-question-climbs-the-owner-chain.md'), /Nobody sends it sideways/);
});

test('no text sends a question sideways again', () => {
  const SIDEWAYS = [/area hop/i, /goes to that area's owner/i, /nearest owner/i, /or the owner of the area/i, /or to the owner of the question's area/i, /up \/ area/i];
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : /\.md$/.test(e.name) ? [path.join(d, e.name)] : []);
  for (const f of walk(root)) for (const s of SIDEWAYS) assert.doesNotMatch(fs.readFileSync(f, 'utf8').replace(/\s+/g, ' '), s, path.relative(root, f));
});
