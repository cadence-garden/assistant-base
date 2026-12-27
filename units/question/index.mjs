// A question goes out, its answer comes back. Card: card-question.md, version 7.
// The pattern is a call stack with return addresses. This program decides and saves; the chat sends the messages.
//
// Saving: each call of `step` that changes something writes one event into the folder of the question it is about. The event
// holds the new state of every question it touched, a nested or a linked one too. So a stop leaves all of it or nothing.
//
// Words used here. A question is `own` where it was asked. Its `lead` is the question that does the work for all that are the
// same (its `group`); the others hang on it. `work` of a lead: `beyond` (a call is out), `nested` (it waits for an own nested
// question) or null. A lead that is closed keeps its work as long as somebody hangs on it.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual as same } from 'node:util';
import { alone, chain } from '../store/v1/index.mjs';

const LIVE = ['asked', 'needs-judgment', 'passed-on', 'waiting', 'ask-person', 'linked'];
const DEPTH = 8, NESTED = 3;
const QUESTION = ['requestId', 'correlationId', 'upstreamRequestId', 'question', 'kind', 'item', 'area', 'options', 'recommendation', 'holding', 'sourcesChecked', 'redReason'];
const CARD = ['question', 'callback', 'chain', 'additions', 'about', 'skipped', 'limit', 'answer', 'withdrawn', 'otherAnswers', 'correction'];

const need = (ok, why) => { if (!ok) throw new Error(why); };
const text = v => typeof v === 'string' && v.trim() !== '';
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v);
const isTime = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
const sha = v => createHash('sha256').update(v).digest('hex');
const addNew = (list, more) => { for (const one of more) if (!list.some(old => same(old, one))) list.push(one); };

function form(v, names, what, optional = []) {
  need(record(v), `${what}: not a record`);
  for (const name of names) need(Object.hasOwn(v, name), `${what}: ${name} is missing`);
  for (const name of Object.keys(v)) need(names.includes(name) || optional.includes(name), `${what}: unknown field ${name}`);
}

// ---- the forms ----

function checkQuestion(q) {
  form(q, QUESTION, 'question');
  need(isId(q.requestId), 'question: requestId is not an ID');
  for (const name of ['correlationId', 'question', 'item', 'area']) need(text(q[name]), `question: ${name} is missing`);
  need(q.upstreamRequestId === null || text(q.upstreamRequestId), 'question: upstreamRequestId is neither a text nor null');
  need(q.redReason === null || text(q.redReason), 'question: redReason is neither a word nor null');
  form(q.holding, ['blockedStep', 'checkpointRef'], 'holding');
  need(text(q.holding.blockedStep) && text(q.holding.checkpointRef), 'holding: the step and the place of the work are needed');
  need(Array.isArray(q.sourcesChecked) && q.sourcesChecked.length, 'sourcesChecked: first look, then ask');
  for (const one of q.sourcesChecked) {
    form(one, ['source', 'state', 'finding'], 'sourcesChecked');
    need(text(one.source) && ['read', 'absent', 'inaccessible', 'unread'].includes(one.state) && text(one.finding), 'sourcesChecked: source, state and finding are needed');
  }
  const { kind, options, recommendation } = q, choice = ['decision', 'preference'].includes(kind);
  need(choice || ['fact', 'access'].includes(kind), `question: unknown kind ${kind}`);
  need(Array.isArray(options) && (choice ? options.length >= 2 : !options.length), `options: a ${kind} has ${choice ? 'two or more' : 'none'}`);
  for (const one of options) { form(one, ['option', 'consequence'], 'options'); need(text(one.option) && text(one.consequence), 'options: option and consequence are needed'); }
  if (kind === 'fact') { need(recommendation === null, 'recommendation: a fact has none'); return; }
  form(recommendation, ['answer', 'reason', 'reversible'], 'recommendation');
  need(text(recommendation.answer) && text(recommendation.reason) && typeof recommendation.reversible === 'boolean', 'recommendation: answer, reason and reversible are needed');
  need(!choice || options.some(one => one.option === recommendation.answer), 'recommendation: its answer is not one of the options');
}

function checkAnswer(answer, redReason) {
  need(record(answer) && text(answer.text) && text(answer.by) && isTime(answer.at) && ['assistant', 'person'].includes(answer.decidedBy), 'answer: text, by, decidedBy and at are needed');
  need(!redReason || answer.decidedBy === 'person', 'answer: this question belongs to a person');
}

function checkCard(card) {
  form(card, CARD, 'card');
  checkQuestion(card.question);
  need(record(card.callback) && text(card.callback.address), 'card: callback has no address');
  for (const name of ['chain', 'additions', 'skipped', 'otherAnswers']) need(Array.isArray(card[name]) && card[name].every(record), `card: ${name} is not a list`);
  need(card.chain.every(one => text(one.address) && text(one.to)), 'card: an entry of chain has no address');
  need([null, 'depth', 'nested'].includes(card.limit), 'card: limit is unknown');
  if (card.answer !== null) checkAnswer(card.answer, card.question.redReason);
  for (const one of card.otherAnswers) checkAnswer(one, null);
  if (card.about !== null) checkCard(card.about);
}

// ---- the way ----

const onWay = card => [card.callback.address, ...card.chain.map(one => one.address), ...(card.about ? onWay(card.about) : [])];
const idsBefore = card => (card.about ? [card.about.question.requestId, ...idsBefore(card.about)] : []);
const depth = card => 1 + card.chain.filter(one => !one.used).length + (card.about ? depth(card.about) : 0);
const marked = card => card.limit !== null || (card.about !== null && marked(card.about));
const isSkipped = (card, address) => card.skipped.some(one => one.address === address);
// The one who sent this card as a call or a cancellation.
const lastOf = card => card.chain.at(-1)?.address ?? card.callback.address;
const dedupKey = ({ item, area, question }) => sha(`${item}|${area}|${question.toLowerCase().replace(/\s+/g, ' ').trim()}`);
const sameQuestion = (a, b) => dedupKey(a) === dedupKey(b) && same(a.sourcesChecked, b.sourcesChecked) && a.redReason === b.redReason;

// ---- what is saved ----

function load(dir) {
  const folders = (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).filter(one => one.isDirectory() && isId(one.name));
  const events = folders.flatMap(one => chain(path.join(dir, one.name)).list().map(entry => entry.value)).sort((a, b) => a.n - b.n);
  events.forEach((event, i) => need(event.n === i + 1, `the saved events are damaged: number ${i + 1} is missing`));
  const questions = new Map();
  for (const event of events) for (const [id, saved] of Object.entries(event.changed)) questions.set(id, saved);
  return { count: events.length, questions };
}

class Station {
  constructor({ dir, me, up, down, now }) {
    const { count, questions } = load(dir);
    Object.assign(this, { dir, me, up, down, now, count, questions, before: structuredClone(questions) });
  }

  get(id) { need(isId(id), 'requestId: not an ID'); const q = this.questions.get(id); need(q, `${id}: this station does not have this question`); return q; }
  members(q) { return [...this.questions.values()].filter(one => one.group === q.group).sort((a, b) => a.order - b.order); }
  hanging(q) { return this.members(q).filter(one => one !== q && LIVE.includes(one.state)); }

  add(card, more = {}) {
    const id = card.question.requestId;
    const q = {
      id, order: this.questions.size, group: id, own: false, from: null, receivedAt: this.now, state: null, card,
      hop: null, to: null, called: [], work: null, first: null, nested: null, frames: [], linkedTo: null,
      gone: {}, judged: null, conflict: false, out: [], shows: [], ...more,
    };
    this.questions.set(id, q);
    return q;
  }

  // One event with everything that changed; nothing changed, nothing is written.
  save(op, id) {
    const changed = () => [...this.questions.values()].filter(q => !same(q, this.before.get(q.id)));
    if (!changed().length) return;
    const q = this.questions.get(id);
    q.shows = changed().filter(one => one !== q && one.out.length && !same(one.out, this.before.get(one.id)?.out)).map(one => one.id);
    const saved = chain(path.join(this.dir, id));
    saved.append({ previous: saved.list().at(-1)?.digest ?? null, value: { n: this.count + 1, at: this.now, op, changed: Object.fromEntries(changed().map(one => [one.id, one])) } });
  }

  answer(q) {
    const { holding } = q.card.question;
    return structuredClone({
      requestId: q.id, state: q.state, messages: [q, ...q.shows.map(id => this.questions.get(id))].flatMap(one => one.out), judgment: q.state === 'needs-judgment' ? this.judgment(q) : null,
      goesOn: q.own && q.state === 'answered' ? { ...holding, answer: q.card.answer, correction: q.card.correction } : null, conflict: q.conflict, linkedTo: q.linkedTo,
    });
  }

  // ---- the judgment ----

  targets(q) {
    const busy = [...onWay(q.card), ...q.card.skipped.map(one => one.address), ...q.frames.flatMap(id => this.questions.get(id).card.skipped.map(one => one.address)), this.me.address];
    // The ninth entry on the way goes up to the top with its mark; it cannot go down.
    const deep = !marked(q.card) && depth(q.card) >= DEPTH;
    return [...(this.up ? [{ owner: null, address: this.up, area: null }] : []), ...(deep ? [] : this.down)].filter(one => !busy.includes(one.address));
  }

  judgment(q) {
    const { card } = q, targets = q.frames.length < NESTED ? this.targets(q) : [];
    const nested = q.frames.map(id => this.questions.get(id).card).map(one => ({ requestId: one.question.requestId, question: one.question.question, answer: one.answer, additions: one.additions }));
    return {
      inputDigest: sha(JSON.stringify([card, nested])), permitted: [...(card.question.redReason ? [] : ['mine']), 'not-mine', ...(targets.length ? ['missing'] : [])],
      targets, unread: card.question.sourcesChecked.filter(one => ['unread', 'inaccessible'].includes(one.state)).map(one => one.source), card, nested,
    };
  }

  // ---- a question starts here ----

  // The same question at this station: one with an answer, or the lead of an open one.
  twin(q) {
    const before = idsBefore(q.card);
    const others = [...this.questions.values()].filter(one => one !== q && !before.includes(one.id) && sameQuestion(one.card.question, q.card.question));
    const known = others.filter(one => one.card.answer).sort((a, b) => (b.card.answer.decidedBy === 'person') - (a.card.answer.decidedBy === 'person') || (a.card.answer.at < b.card.answer.at ? 1 : -1))[0];
    if (known) return known;
    const lead = others.filter(one => LIVE.includes(one.state)).map(one => this.questions.get(one.group)).find(one => !before.includes(one.id) && !this.waitsFor(one, q));
    return lead ?? null;
  }

  // Whether an open lead here waits, in the end, for `q` itself. Then `q` may not hang on it. A lead with an own nested question
  // waits for the lead that one hangs on. A lead whose call is out waits for that station, and a station waits for every open
  // question here that it put or passed on. The end is a station on the way of `q`, or the lead of the question `q` is asked for.
  waitsFor(lead, q) {
    const way = onWay(q.card), goal = q.first && this.questions.get(q.first).group;
    const open = [...this.questions.values()].filter(one => one !== q && LIVE.includes(one.state));
    const groups = new Set([lead.group]); // grows while it is walked
    for (const group of groups) {
      if (group === goal) return true;
      const { work, nested, to } = this.questions.get(group);
      if (work === 'nested') groups.add(this.questions.get(nested).group);
      if (work !== 'beyond') continue;
      if (way.includes(to)) return true;
      for (const one of open) if (onWay(one.card).includes(to)) groups.add(one.group);
    }
    return false;
  }

  begin(q) {
    const twin = this.twin(q);
    if (!twin) return this.work(q);
    q.group = twin.group;
    Object.assign(q, { state: q.own ? 'asked' : 'linked', linkedTo: twin.id, out: [] });
    if (twin.card.answer) this.take(q, twin.card.answer);
  }

  work(q) {
    q.linkedTo = null;
    if (q.own) { q.state = 'asked'; this.call(q); } else if (q.card.limit) this.forward(q); else this.wait(q, 'needs-judgment');
  }

  wait(q, state) { Object.assign(q, { state, out: [] }); }

  call(q) {
    if (!marked(q.card) && depth(q.card) > DEPTH) q.card.limit = 'depth';
    if (!q.called.includes(q.to)) q.called.push(q.to);
    Object.assign(q, { work: 'beyond', out: [{ to: q.to, kind: 'call', card: this.sent(q) }] });
  }

  // The card as it goes beyond: the way up to and with this station.
  sent(q) { return structuredClone({ ...q.card, chain: q.card.chain.slice(0, this.position(q)) }); }
  position(q) { return q.own ? 0 : q.hop === null ? q.card.chain.length : q.hop + 1; }

  // Not mine, without a further judgment: back to the one above who called, to the person at the top, or on up.
  forward(q) {
    if (q.from === this.up && this.up !== null) { q.state = 'returned-not-mine'; this.sendBack(q); this.next(q); return; }
    if (this.up === null) { this.wait(q, 'needs-judgment'); return; }
    this.passOn(q);
  }

  passOn(q) {
    need(!onWay(q.card).includes(this.up), `${q.id}: ${this.up} is already on the way of this question`);
    q.hop = q.card.chain.length;
    q.card.chain.push({ hopId: `${q.id}/h${q.hop + 1}`, owner: this.me.owner, address: this.me.address, up: this.up, direction: 'up', to: this.up, receivedAt: q.receivedAt, used: false });
    Object.assign(q, { state: 'passed-on', to: this.up });
    this.call(q);
  }

  // ---- an answer ----

  // One question gets an answer. `back`: whether the one who called is told about a change.
  take(q, answer, back = true) {
    const { card } = q, now = card.answer, person = answer.decidedBy === 'person';
    if (same(now, answer) || card.otherAnswers.some(one => same(one, answer))) return;
    if (LIVE.includes(q.state) || (q.state === 'returned-not-mine' && person)) {
      Object.assign(card, { answer, correction: false });
      Object.assign(q, { state: 'answered', linkedTo: null });
      this.sendBack(q);
      if (q.first) this.wake(this.questions.get(q.first), q);
      return;
    }
    const later = person && now && (now.decidedBy === 'assistant' || (now.by === answer.by && now.at < answer.at));
    if (!later) {
      card.otherAnswers.push(answer);
      if (person && now?.decidedBy === 'person' && now.by !== answer.by && now.text !== answer.text) q.conflict = true;
      return;
    }
    card.otherAnswers.push(now);
    card.answer = answer;
    if (q.state === 'answered') { card.correction = true; if (back) this.sendBack(q); }
  }

  // An answer for all who asked the same here. Words of a person also close what is still open beyond.
  settle(q, answer) {
    const lead = this.questions.get(q.group);
    for (const one of this.members(q)) this.take(one, answer);
    if (answer.decidedBy === 'person') this.closeBeyond(lead, { answer });
  }

  // The return: to the last address on the way that is not gone. A gone frame is taken over by the one who started that chat.
  sendBack(q) {
    q.out = [];
    if (q.own) return;
    const { card } = q, before = q.hop ?? card.chain.length;
    let at = before - 1;
    while (at >= 0 && isSkipped(card, card.chain[at].address)) at -= 1;
    card.chain.forEach((one, i) => { one.used = i > at; }); // the station that gets it takes its own address off
    let to = at >= 0 ? card.chain[at].address : card.callback.address;
    if (at < 0 && isSkipped(card, to)) {
      const { up } = card.callback, { successor = null } = q.gone[to] ?? {};
      if (!successor && card.about && up === this.me.address) { this.takeOver(q); return; }
      to = successor ?? (card.about && up && !isSkipped(card, up) ? up : null);
    }
    if (to) q.out = [{ to, kind: 'return', card: structuredClone(card) }];
  }

  // The chat that asked `q` is gone: the question it was asked for goes on here.
  takeOver(q) {
    const { callback, about, skipped } = q.card, id = about.question.requestId, there = this.questions.get(id);
    if (there) { if (there.own && there.to === callback.address && LIVE.includes(there.state)) this.lose(there, callback.address); return; }
    const card = structuredClone(about), from = lastOf(card);
    card.chain.push({ hopId: `${id}/h${card.chain.length + 1}`, owner: callback.owner, address: callback.address, up: callback.up, direction: 'up', to: this.me.address, receivedAt: null, used: true }); // nobody here knows when it arrived there
    addNew(card.skipped, skipped.filter(one => one.address === callback.address));
    this.begin(this.add(card, { from, frames: [q.id] }));
  }

  // The nested question `child` is closed: the one it was asked for goes on.
  wake(first, child) {
    if (first.nested !== child.id) return;
    Object.assign(first, { nested: null, work: null });
    if (first.state !== 'waiting') { this.next(first); return; }
    if (child.state === 'returned-not-mine' && child.card.limit) { first.card.limit ??= child.card.limit; this.forward(first); } else this.wait(first, 'needs-judgment');
  }

  // ---- a question closes without an answer ----

  // The first one that hangs on a closed lead takes its place.
  next(lead) {
    const [heir, ...rest] = this.hanging(lead);
    if (!heir) return;
    for (const one of [heir, ...rest]) Object.assign(one, { group: heir.id, linkedTo: one === heir ? null : heir.id });
    heir.frames = [...lead.frames];
    this.work(heir);
  }

  close(q, end) {
    Object.assign(q, { state: 'cancelled', linkedTo: null, out: [] });
    const lead = this.questions.get(q.group);
    if (this.hanging(q).length) { if (lead === q && !q.work) this.next(q); } else this.closeBeyond(lead, end);
  }

  // Nobody waits any more for what this lead has open.
  closeBeyond(lead, { answer = null, withdrawn = null }) {
    const { work, nested } = lead;
    Object.assign(lead, { work: null, nested: null });
    if (work === 'beyond') lead.out.push({ to: lead.to, kind: 'cancel', card: { ...this.sent(lead), answer, withdrawn, otherAnswers: [], correction: false } });
    if (work !== 'nested') return;
    const child = this.questions.get(nested);
    child.card.withdrawn = withdrawn ?? { reason: 'a person has answered the question it was asked for', by: answer.by, at: answer.at };
    this.close(child, { withdrawn: child.card.withdrawn });
  }

  // The chat called for this own question is gone and has no successor.
  lose(q, address) {
    q.card.withdrawn = { reason: `${address} is gone`, by: this.me.address, at: this.now };
    q.work = null;
    this.close(q, { withdrawn: q.card.withdrawn });
    if (q.first) this.wake(this.questions.get(q.first), q);
  }

  // ---- messages that arrive ----

  receiveCall(from, card) {
    this.checkCaller(from, card);
    const id = card.question.requestId, q = this.questions.get(id);
    if (!q) { this.begin(this.add(card, { from })); return id; }
    if (q.from === from) return id;
    // The same question on another way, because a station on the old one is gone: the answer goes back on the new one.
    q.card.chain = [...card.chain, ...q.card.chain.slice(q.hop ?? q.card.chain.length)];
    if (q.hop !== null) q.hop = card.chain.length;
    addNew(q.card.skipped, card.skipped);
    q.from = from;
    if (q.state === 'answered') this.sendBack(q);
    return id;
  }

  // A call or a cancellation comes from the last one on its way, and never to a station that is on it.
  checkCaller(from, card) {
    const last = card.chain.at(-1);
    need(from === lastOf(card) && (!last || last.to === this.me.address), `${from} is not the last one on the way of this question`);
    need(!onWay(card).includes(this.me.address), 'this station is already on the way of this question');
  }

  receiveReturn(from, card) {
    const { question: { requestId: id }, answer, callback } = card;
    let q = this.questions.get(id);
    if (!q) {
      // The asker is gone, and this chat started it or is its successor.
      need(isSkipped(card, callback.address), `${id}: nobody here asked this question`);
      q = this.add(card, { own: callback.up !== this.me.address, called: [from], state: answer ? 'answered' : 'returned-not-mine' });
      if (card.about) this.takeOver(q);
      return id;
    }
    this.checkReturn(q, from, card);
    if (!answer) {
      // Withdrawn here, but somebody hangs on it: that one is judged for itself now.
      if (!LIVE.includes(q.state)) { if (q.work === 'beyond') { q.work = null; this.next(q); } return id; }
      need(q.own, `${id}: a question passed on does not come back as "not mine"`);
      need(q.first, `${id}: a first question does not come back as "not mine"`);
      Object.assign(q, { state: 'returned-not-mine', work: null, out: [] });
      this.learn(q, card);
      this.next(q);
      this.wake(this.questions.get(q.first), q);
      return id;
    }
    q.work = null;
    this.learn(q, card);
    this.settle(q, answer);
    addNew(q.card.otherAnswers, card.otherAnswers.filter(one => !same(one, q.card.answer)));
    return id;
  }

  // Only the one called counts, or somebody further on when every station between is recorded as skipped.
  checkReturn(q, from, card) {
    if (q.called.includes(from)) return;
    const beyond = card.chain.slice(this.position(q)), last = beyond.findIndex(one => one.to === from), way = beyond.slice(0, last + 1);
    need(way.length && q.called.includes(way[0].address) && way.every((one, i) => isSkipped(card, one.address) && (i === last || one.to === way[i + 1].address)), `${from} was not called for ${q.id}`);
  }

  // What the stations beyond wrote on the card.
  learn(q, card) {
    const at = this.position(q);
    q.card.chain = [...q.card.chain.slice(0, at), ...card.chain.slice(at)];
    q.card.limit ??= card.limit;
    addNew(q.card.additions, card.additions);
    addNew(q.card.skipped, card.skipped);
  }

  receiveCancel(from, card) {
    const { question: { requestId: id }, answer, withdrawn } = card, end = answer ? { answer } : { withdrawn };
    need(answer ? answer.decidedBy === 'person' : record(withdrawn) && text(withdrawn.reason), 'cancel: neither the words of a person nor a reason');
    const q = this.questions.get(id);
    if (!q) { this.checkCaller(from, card); this.add(card, { from, state: 'cancelled' }); return id; } // it overtook its call
    need(from === q.from, `${from} did not call this station for ${id}`);
    const open = LIVE.includes(q.state);
    if (withdrawn && !answer) {
      q.card.withdrawn ??= withdrawn;
      if (open) this.close(q, end);
      return id;
    }
    if (open) { Object.assign(q, { state: 'cancelled', linkedTo: null, out: [] }); q.card.answer = answer; } else this.take(q, answer, false);
    this.settle(q, answer);
    return id;
  }
}

// ---- the operations ----

const OPERATIONS = {
  ask(s, input) {
    checkQuestion(input);
    const old = s.questions.get(input.requestId);
    if (old) { need(old.own && same(old.card.question, input), `${input.requestId}: this ID stands for another question`); return input.requestId; }
    need(s.up !== null, 'ask: nobody is above this station');
    s.begin(s.add(newCard(s, input, null), { own: true, to: s.up }));
    return input.requestId;
  },

  receive(s, input) {
    form(input, ['from', 'kind', 'card'], 'input');
    const { from, kind, card } = input;
    need(text(from), 'from: not an address');
    need(['call', 'return', 'cancel'].includes(kind), `unknown kind of message: ${kind}`);
    checkCard(card);
    const old = s.questions.get(card.question.requestId);
    need(!old || same(old.card.question, card.question), `${card.question.requestId}: this ID stands for another question`);
    return { call: () => s.receiveCall(from, card), return: () => s.receiveReturn(from, card), cancel: () => s.receiveCancel(from, card) }[kind]();
  },

  judge(s, input) {
    const { route } = input ?? {};
    need(['mine', 'not-mine', 'missing'].includes(route), `route: unknown, ${route}`);
    form(input, ['requestId', 'inputDigest', 'route', 'reason', ...{ mine: ['answer', 'sources'], 'not-mine': ['addition'], missing: ['question', 'to'] }[route]], 'input');
    const q = s.get(input.requestId);
    if (q.state !== 'needs-judgment' && same(q.judged, input)) return q.id;
    need(q.state === 'needs-judgment', `${q.id}: ${q.state}, no judgment is due`);
    const { inputDigest, permitted, targets, unread } = s.judgment(q);
    need(input.inputDigest === inputDigest, `${q.id}: judged for another state of the question`);
    need(permitted.includes(route), `${q.id}: ${route} is not offered here`);
    need(text(input.reason), 'reason: missing');
    ({ mine: judgedMine, 'not-mine': judgedNotMine, missing: judgedMissing })[route](s, q, input, { targets, unread });
    q.judged = input;
    return q.id;
  },

  person(s, input) {
    form(input, ['requestId', 'words'], 'input');
    const { requestId, words } = input, q = s.get(requestId), by = s.me.address;
    need(text(words), 'words: missing');
    // The same words again change nothing; words said before and taken back since count as new.
    const said = [q.card.answer, ...q.card.otherAnswers].filter(one => one?.decidedBy === 'person' && one.by === by).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    if (said?.text === words) return q.id;
    s.settle(q, { text: words, basis: null, reversible: null, undo: null, sources: [], by, decidedBy: 'person', at: s.now });
    return q.id;
  },

  cancel(s, input) {
    form(input, ['requestId', 'reason'], 'input');
    const q = s.get(input.requestId);
    need(text(input.reason), 'reason: missing');
    need(q.own, `${q.id}: only the one who asked may cancel`);
    if (q.state === 'cancelled') return q.id;
    need(q.state === 'asked', `${q.id}: ${q.state}, there is nothing to cancel`);
    q.card.withdrawn = { reason: input.reason, by: s.me.address, at: s.now };
    s.close(q, { withdrawn: q.card.withdrawn });
    if (q.first) s.wake(s.questions.get(q.first), q);
    return q.id;
  },

  gone(s, input) {
    form(input, ['requestId', 'address', 'seen', 'successor'], 'input');
    const { address, seen, successor } = input, q = s.get(input.requestId), { card } = q;
    need(['archived', 'deleted', 'unknown'].includes(seen), `seen: ${seen} does not mean that the chat is gone`);
    need(successor === null || (text(successor) && successor !== address), 'successor: neither another address nor null');
    if (same(q.gone[address], { seen, successor })) return q.id;
    const back = !q.own && [card.callback, ...card.chain.slice(0, q.hop ?? card.chain.length)].some(one => one.address === address);
    const called = q.to === address && q.called.includes(address);
    need(back || called, `${address} is not on the way of ${q.id} at this station`);
    q.gone[address] = { seen, successor };
    if (!isSkipped(card, address)) card.skipped.push({ address, reason: seen, at: s.now });
    if (back) { if (['answered', 'returned-not-mine'].includes(q.state)) { const cancels = q.out.filter(one => one.kind === 'cancel'); s.sendBack(q); q.out.push(...cancels); } return q.id; }
    if (successor) {
      q.to = successor;
      if (q.hop !== null) card.chain[q.hop].to = successor;
      if (q.work === 'beyond') s.call(q);
      else for (const one of q.out) if (one.kind === 'cancel') { one.to = successor; one.card.chain = s.sent(q).chain; one.card.skipped = structuredClone(card.skipped); }
    } else if (q.work === 'beyond' && q.own && q.first && address !== s.up) s.lose(q, address);
    return q.id;
  },
};

const newCard = (s, question, about) => ({ question, callback: { owner: s.me.owner, address: s.me.address, up: s.up }, chain: [], additions: [], about, skipped: [], limit: null, answer: null, withdrawn: null, otherAnswers: [], correction: false });

function judgedMine(s, q, { answer, sources }, { unread }) {
  form(answer, ['text', 'basis', 'reversible', 'undo'], 'answer');
  need(text(answer.text) && text(answer.basis), 'answer: text and basis are needed');
  need(typeof answer.reversible === 'boolean' && typeof answer.undo === 'string' && (!answer.reversible || text(answer.undo)), 'answer: say whether it can be undone, and how');
  need(Array.isArray(sources), 'sources: not a list');
  for (const one of sources) form(one, ['source', 'state', 'finding'], 'sources');
  for (const source of unread) need(sources.some(one => one.source === source), `sources: no word on the unread source ${source}`);
  for (const one of sources) need(unread.includes(one.source) && ['read', 'not-needed'].includes(one.state) && text(one.finding), `sources: ${one.source} needs the state read or not-needed, and a finding`);
  need(new Set(sources.map(one => one.source)).size === sources.length, 'sources: one stands twice');
  s.settle(q, { ...answer, sources, by: s.me.address, decidedBy: 'assistant', at: s.now });
}

function judgedNotMine(s, q, { addition }) {
  need(addition === null || text(addition), 'addition: neither a text nor null');
  if (addition !== null) q.card.additions.push({ by: s.me.address, at: s.now, text: addition });
  if (q.frames.length >= NESTED) q.card.limit ??= 'nested';
  if (s.up === null) s.wait(q, 'ask-person'); else s.forward(q);
}

function judgedMissing(s, q, { question, to }, { targets }) {
  checkQuestion(question);
  need(targets.some(one => one.address === to), `to: ${to} cannot be called here`);
  need(question.upstreamRequestId === q.id && question.correlationId === q.card.question.correlationId, 'question: it does not name the question it is asked for');
  need(!s.questions.has(question.requestId) && !idsBefore(q.card).includes(question.requestId), `${question.requestId}: this ID is already used`);
  s.wait(q, 'waiting');
  const child = s.add(newCard(s, question, structuredClone(q.card)), { own: true, to, first: q.id });
  Object.assign(q, { work: 'nested', nested: child.id, frames: [...q.frames, child.id] });
  s.begin(child);
}

export async function step({ dir, me, up, down, op, input, now } = {}) {
  need(typeof dir === 'string' && path.isAbsolute(dir), 'dir: not an absolute folder');
  need(record(me) && text(me.owner) && text(me.address), 'me: owner and address are needed');
  need(up === null || (text(up) && up !== me.address), 'up: neither another address nor null');
  need(Array.isArray(down) && down.every(one => record(one) && text(one.address)), 'down: not a list of chats');
  need(isTime(now), 'now: not a UTC time with milliseconds');
  need(op === 'status' || (typeof op === 'string' && Object.hasOwn(OPERATIONS, op)), `unknown operation: ${op}`);
  need(record(input), 'input: not a record');
  return alone(path.join(dir, 'question.lock'), () => {
    const s = new Station({ dir, me, up, down, now });
    if (op === 'status') {
      if (!Object.keys(input).length) return [...s.questions.values()].filter(q => LIVE.includes(q.state)).map(({ id, state, linkedTo }) => ({ requestId: id, state, linkedTo }));
      form(input, ['requestId'], 'input');
      return s.answer(s.get(input.requestId));
    }
    const id = OPERATIONS[op](s, structuredClone(input));
    s.save(op, id);
    return s.answer(s.get(id));
  });
}
