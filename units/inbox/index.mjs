// Work arrives, one result goes back.
// Each request has a folder `<number>-<request ID>` with a chain of events; the number is the order of arrival.
// One call adds at most one event to a request, so a stop leaves it before or after the step, never between.
// The state is always worked out from the events; nothing else is saved.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { alone, chain } from '../store.mjs';

const DEFAULTS = { attempts: 2, rounds: 3 };
const BOUND = ['requestId', 'correlationId', 'recipient', 'revision', 'assignment', 'returnRoute', 'ticketDigest'];
const ALWAYS = ['outcome', 'criteria', 'authority'];
// Whoever derives one of these gives themselves rights.
const NEVER_DERIVED = ['authority', 'returnRoute', 'criteria', 'limits', 'attempts', 'rounds', 'maxHandoffs'];
const RESULT = ['outcome', 'values', 'evidence', 'uncertainties', 'nextAction', 'nextOwner'];

const need = (ok, why) => { if (!ok) throw new Error(why); };
const sha = data => createHash('sha256').update(data).digest('hex');
const text = v => typeof v === 'string' && v.trim() !== '';
const texts = v => Array.isArray(v) && v.every(text);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, name) => (record(v) && Object.hasOwn(v, name) ? v[name] : undefined);
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v) && !v.endsWith('\n');
const isDigest = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) && v.length === 64;
const isTime = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

function form(input, names, optional = []) {
  need(record(input), 'input: not a record');
  for (const name of names) need(Object.hasOwn(input, name), `input: ${name} is missing`);
  for (const name of Object.keys(input)) need(names.includes(name) || optional.includes(name), `input: unknown field ${name}`);
}

// ---- files of the project ----

// The absolute place of a relative path, if it stays inside the project, also behind links.
function inside(root, relative) {
  need(text(relative) && !path.isAbsolute(relative) && !/[\\:\0]/.test(relative) && !relative.split('/').some(part => ['', '.', '..'].includes(part)), `not a path inside the project: ${relative}`);
  const base = fs.realpathSync(root), place = path.join(base, relative);
  let there = place;
  while (!fs.existsSync(there)) there = path.dirname(there);
  const real = fs.realpathSync(there);
  need(real === base || real.startsWith(base + path.sep), `leads out of the project: ${relative}`);
  return place;
}

function receiptAt(file) {
  if (!fs.existsSync(file)) return null;
  need(fs.lstatSync(file).isFile(), 'receipt: something else lies at its place');
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error('receipt: a damaged one lies at its place'); }
}

const bound = packet => Object.fromEntries(BOUND.map(name => [name, packet[name]]));

function checkReceipt(file, packet) {
  const found = receiptAt(file);
  if (!found) return false;
  const { confirmedAt, ...rest } = found;
  need(isTime(confirmedAt) && isDeepStrictEqual(rest, bound(packet)), 'receipt: one for another order lies at its place');
  return true;
}

// The whole receipt gets its name in one step, so that the sender never sees half of one.
function writeReceipt(file, packet, now) {
  if (checkReceipt(file, packet)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const aside = path.join(path.dirname(file), `${randomUUID()}.tmp`);
  try {
    const fd = fs.openSync(aside, 'wx', 0o600);
    try { fs.writeFileSync(fd, JSON.stringify({ ...bound(packet), confirmedAt: now })); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.linkSync(aside, file);
  } finally { fs.rmSync(aside, { force: true }); }
}

// ---- the order ----

function checkPacket(packet, me) {
  need(record(packet) && record(packet.ticket), 'packet: not a packet with a ticket');
  const { ticket } = packet;
  for (const name of [...BOUND, 'receiptFile']) need(text(packet[name]), `packet: ${name} is missing`);
  need(isId(packet.requestId), 'packet: not a request ID');
  need(isDigest(packet.ticketDigest) && sha(JSON.stringify(ticket)) === packet.ticketDigest, 'packet: the ticket does not fit its digest');
  for (const name of ['requestId', 'correlationId', 'recipient', 'returnRoute']) need(own(ticket, name) === packet[name], `packet: ${name} differs from the ticket`);
  for (const name of ['revision', 'assignment']) need(own(ticket.workOrder, name) === packet[name], `packet: ${name} differs from the ticket`);
  need(packet.recipient === me.owner && packet.assignment === me.address, 'packet: for another receiver');
}

// Who may order stands in a list of the assistant itself. Without the list nobody looks, and every answer says so.
const listed = me => Object.hasOwn(me, 'mayOrder');
// A damaged list lets no new order in; the work that is here already goes on, and every answer names the damage.
const damageOf = me => (listed(me) && !texts(me.mayOrder) ? 'mayOrder is no list of addresses: new orders are refused until it is mended' : null);
// Somebody who may not order learns nothing about an order that is here, except that it is. The one whose own order was returned gets that answer again.
function mayHear(entry, { me, listProblem }, sender) {
  if (!listed(me)) return true;
  const onList = !listProblem && me.mayOrder.includes(sender);
  if (entry.stranger) return onList || (sender ?? null) === entry.sender;
  return listProblem ? text(sender) && sender === entry.sender : onList;
}

const given = v => !(v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length) || (record(v) && !Object.keys(v).length));

// null if the limits of the order cannot be used.
function limitsOf(ticket) {
  const limits = own(ticket.workOrder, 'limits') ?? {};
  if (!record(limits) || Object.keys(limits).some(name => !Object.hasOwn(DEFAULTS, name))) return null;
  const all = Object.fromEntries(Object.entries(DEFAULTS).map(([name, value]) => [name, limits[name] ?? value]));
  return Object.values(all).every(value => Number.isSafeInteger(value) && value >= 1) ? all : null;
}

function missingIn(ticket, required) {
  const { workOrder } = ticket;
  const places = [own(workOrder, 'fields'), own(workOrder, 'limits'), workOrder, ticket];
  return [...new Set([...ALWAYS, ...required, 'limits'])].filter(name => {
    if (name === 'limits') return !limitsOf(ticket) || (required.includes(name) && !given(own(workOrder, name)));
    if (name === 'criteria') return !given(ticket.criteria) || !texts(ticket.criteria);
    if (ALWAYS.includes(name)) return !text(own(ticket, name));
    return !places.some(place => given(own(place, name)));
  });
}

const attachmentsOf = ticket => (Array.isArray(own(ticket.workOrder, 'attachments')) ? ticket.workOrder.attachments : []).filter(one => text(own(one, 'path')) && isDigest(own(one, 'sha256')));

function questionFor({ packet }, fields) {
  const files = attachmentsOf(packet.ticket);
  return { inputDigest: sha(JSON.stringify([packet.requestId, packet.ticketDigest, fields, files.map(one => [one.path, one.sha256])])), fields, sources: ['order', ...files.map(one => one.path)] };
}

const wordsIn = value => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(wordsIn) : []);

// Whether these words stand in this source, exactly as quoted. What cannot be read does not count.
function stands({ packet, root }, source, quote) {
  if (source === 'order') return wordsIn(packet.ticket).some(words => words.includes(quote));
  const file = attachmentsOf(packet.ticket).find(one => one.path === source);
  if (!file) return false;
  try {
    const bytes = fs.readFileSync(inside(root, file.path));
    return sha(bytes) === file.sha256 && new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).includes(quote);
  } catch { return false; }
}

// ---- saved entries ----

const NAME = /^(\d{6,})-([a-z0-9][a-z0-9-]{0,79})$/;

function box(dir) {
  const folders = () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).map(name => NAME.exec(name)).filter(Boolean)
    .map(([name, number, requestId]) => ({ name, number: Number(number), requestId })).sort((a, b) => a.number - b.number);
  const load = folder => {
    const saved = chain(path.join(dir, folder.name)), list = saved.list();
    return list.length ? replay(saved, list) : null; // empty: stopped before its first event, so it never arrived
  };
  return {
    all: () => folders().map(load).filter(Boolean),
    find(requestId) { const folder = folders().find(one => one.requestId === requestId); return folder ? load(folder) : null; },
    add(requestId, event) {
      const all = folders();
      const name = all.find(one => one.requestId === requestId)?.name ?? `${String((all.at(-1)?.number ?? 0) + 1).padStart(6, '0')}-${requestId}`;
      const saved = chain(path.join(dir, name));
      saved.append({ previous: null, value: event });
      return replay(saved, saved.list());
    },
  };
}

function replay(saved, list) {
  const [{ value: first }] = list;
  const entry = {
    ...first, senderChecked: first.senderChecked === true, requestId: first.packet.requestId, ticket: first.packet.ticket, arrivedAt: first.at, state: first.state, derived: [], judged: null,
    rounds: 0, steps: new Map(), effects: [], links: new Set(), limit: null, callback: null, callbackAt: null, last: list.at(-1).digest,
  };
  entry.limits = limitsOf(entry.ticket) ?? DEFAULTS;
  entry.add = event => { entry.last = saved.append({ previous: entry.last, value: event }).digest; apply(entry, event); };
  for (const { value } of list) apply(entry, value);
  return entry;
}

function apply(entry, event) {
  if (event.kind === 'judged') { entry.judged = event.fields; entry.derived = event.derived; entry.state = 'waiting'; }
  if (event.kind === 'started') entry.state = 'working';
  if (event.kind === 'attempt') { if (event.of === 'rounds') entry.rounds += 1; else entry.steps.set(event.step, (entry.steps.get(event.step) ?? 0) + 1); }
  if (event.kind === 'effect') entry.effects.push(event);
  if (event.kind === 'linked') entry.links.add(event.to);
  if (event.kind === 'limit') entry.limit = { of: event.of, step: event.step };
  if (event.kind === 'delivered') entry.state = 'closed';
  if (event.card) { entry.callback = event.card; entry.callbackAt = event.at; entry.state = 'ready'; }
}

const tries = (entry, effectId) => entry.effects.filter(one => one.effectId === effectId && one.phase === 'begin').length;
const countsOf = entry => ({
  rounds: entry.rounds, steps: [...entry.steps].map(([step, count]) => ({ step, count })),
  effects: [...new Set(entry.effects.map(one => one.effectId))].map(effectId => ({ effectId, count: tries(entry, effectId) })),
});

function cardOf(entry, result, missing = []) {
  const { requestId, correlationId } = entry.packet;
  return { requestId, correlationId, deliveryId: `${requestId}/d1`, ...result, derived: entry.derived ?? [], missing, counts: countsOf(entry) };
}

function returned(entry, missing, reason, nextAction) {
  return cardOf(entry, { outcome: 'returned', values: { reason }, evidence: [], uncertainties: [], nextAction, nextOwner: entry.packet.returnRoute }, missing);
}
const incomplete = (entry, missing) => returned(entry, missing, 'missing-fields', `Send the order again with a new request ID and with: ${missing.join(', ')}`);

function answer(entry, { next = null, heldBy = [] } = {}) {
  return {
    requestId: entry.requestId, state: entry.state, senderChecked: entry.senderChecked, order: entry.ticket, derived: entry.derived,
    judgment: entry.state === 'needs-judgment' ? questionFor(entry, entry.asked) : null,
    messages: entry.state === 'ready' ? [{ to: entry.packet.returnRoute, kind: 'callback', deliveryId: entry.callback.deliveryId, card: entry.callback }] : [],
    counts: countsOf(entry), next, limit: entry.limit && entry.state === 'working' ? { ...entry.limit, heldBy } : null, callbackAt: entry.callbackAt,
  };
}

// ---- effects, also shared between linked requests ----

function groupOf(files, entry) {
  const group = new Map([[entry.requestId, entry]]);
  for (const member of group.values()) for (const id of member.links) if (!group.has(id)) { const other = files.find(id); if (other) group.set(id, other); }
  return [...group.values()];
}

// `order` counts through all linked requests. A `failed` clears only the tries of requests it knew of:
// what somebody else tried before the link stays open until somebody looks.
function effectState(group, effectId) {
  const events = group.flatMap(member => member.effects.filter(one => one.effectId === effectId).map(one => ({ ...one, by: member.requestId })));
  const open = events.some(one => one.phase !== 'failed' && one.phase !== 'done' && !events.some(other => other.phase === 'failed' && other.order > one.order && other.knew.includes(one.by)));
  return {
    begun: events.length > 0, done: events.some(one => one.phase === 'done'), open,
    contents: [...new Set(events.filter(one => one.phase === 'begin').map(one => one.content))],
  };
}
const unclearIn = group => [...new Set(group.flatMap(member => member.effects.map(one => one.effectId)))].filter(id => { const found = effectState(group, id); return found.open && !found.done; });

// ---- the operations ----

export async function step({ dir, me, op, input, now, openQuestions } = {}) {
  need(typeof dir === 'string' && path.isAbsolute(dir), 'dir: not an absolute folder');
  need(record(me) && text(me.owner) && text(me.address) && texts(me.skills), 'me: owner, address and skills are needed');
  need(isTime(now), 'now: not a UTC time with milliseconds');
  need(typeof op === 'string' && Object.hasOwn(OPERATIONS, op), `unknown operation: ${op}`);
  const files = box(dir), listProblem = damageOf(me);
  const call = {
    me, now, files, listProblem,
    entry(requestId) {
      need(isId(requestId), 'input: not a request ID');
      const entry = files.find(requestId);
      need(entry, `no such request: ${requestId}`);
      return entry;
    },
    async questions(requestId) {
      need(typeof openQuestions === 'function', 'openQuestions: missing, so nobody knows whether a question is open');
      const open = await openQuestions(requestId);
      need(texts(open), 'openQuestions: no list of questions');
      return [...open];
    },
  };
  return alone(path.join(dir, 'inbox.lock'), async () => {
    const out = await OPERATIONS[op](call, input);
    return Array.isArray(out) ? out.map(one => ({ ...one, listProblem })) : { ...out, listProblem };
  });
}

const working = entry => need(entry.state === 'working', `${entry.requestId}: ${entry.state}, not working`);

function limitCard(call, entry, { of, step }) {
  const unclear = unclearIn(groupOf(call.files, entry));
  return cardOf(entry, {
    outcome: 'limit', values: { of, step }, evidence: [], uncertainties: unclear.map(id => `Nobody has looked whether the effect ${id} happened.`),
    nextAction: 'Decide whether and how this work goes on', nextOwner: entry.packet.returnRoute,
  });
}

async function reachLimit(call, entry, of, step) {
  const heldBy = await call.questions(entry.requestId);
  if (heldBy.length) entry.add({ kind: 'limit', at: call.now, of, step });
  else entry.add({ kind: 'ready', at: call.now, card: limitCard(call, entry, { of, step }) });
  return answer(entry, { heldBy });
}

// A limit that was held back becomes the callback as soon as no question is open. Gives the open questions.
async function settle(call, entry) {
  if (!entry.limit || entry.state !== 'working') return [];
  const heldBy = await call.questions(entry.requestId);
  if (!heldBy.length) entry.add({ kind: 'ready', at: call.now, card: limitCard(call, entry, entry.limit) });
  return heldBy;
}
// For the calls that would go on with the work: the finished entry if the limit was reached before, otherwise null.
async function stopped(call, entry) {
  working(entry);
  if (!entry.limit) return null;
  const heldBy = await settle(call, entry);
  need(!heldBy.length, `${entry.requestId}: its limit is reached, and these questions are open: ${heldBy.join(', ')}`);
  return answer(entry);
}

const OPERATIONS = {
  arrive(call, input) {
    form(input, ['packet', 'root', 'skill', 'required'], ['sender']);
    const { packet, root, skill, required } = input, { me, now, files } = call;
    checkPacket(packet, me);
    need(typeof root === 'string' && path.isAbsolute(root) && fs.existsSync(root), 'root: not an absolute folder that is there');
    need(skill === null || text(skill), 'skill: neither a name nor null');
    need(texts(required), 'required: not a list of names');
    const receipt = inside(root, packet.receiptFile);

    let entry = files.find(packet.requestId);
    if (entry) {
      need(mayHear(entry, call, input.sender), 'this order is already taken');
      need(entry.packet.ticketDigest === packet.ticketDigest && entry.packet.receiptFile === packet.receiptFile, `${packet.requestId}: already known with another text; a corrected order needs a new request ID`);
    } else {
      need(!call.listProblem, call.listProblem);
      const senderChecked = listed(me), stranger = senderChecked && !me.mayOrder.includes(input.sender);
      const foreign = skill !== null && !me.skills.includes(skill);
      const owner = foreign && !stranger ? own(me.owners, skill) : undefined;
      if (text(owner)) {
        return { requestId: packet.requestId, state: null, senderChecked, order: packet.ticket, derived: [], judgment: null, messages: [{ to: owner, kind: 'route', deliveryId: `${packet.requestId}/route`, card: packet }], counts: null, next: null, limit: null, callbackAt: null };
      }
      checkReceipt(receipt, packet);
      const missing = missingIn(packet.ticket, required);
      const event = { kind: 'arrived', at: now, packet, root, skill, asked: [], state: 'waiting', senderChecked, stranger, sender: senderChecked ? input.sender ?? null : null };
      const fresh = { packet, derived: [], rounds: 0, steps: new Map(), effects: [] };
      if (stranger) event.card = returned(fresh, [], 'sender-not-allowed', 'Let somebody who may order here send it, with a new request ID');
      else if (foreign) event.card = returned(fresh, [], 'not-mine', `Give this order to the owner of the Skill ${skill}`);
      else if (missing.some(name => NEVER_DERIVED.includes(name))) event.card = incomplete(fresh, missing);
      else if (missing.length) { event.asked = missing; event.state = 'needs-judgment'; }
      entry = files.add(packet.requestId, event);
    }
    // The entry first: a receipt says that the order is known here.
    writeReceipt(receipt, packet, now);
    return answer(entry);
  },

  judge(call, input) {
    form(input, ['requestId', 'inputDigest', 'fields']);
    const entry = call.entry(input.requestId), { fields } = input;
    need(entry.asked.length, `${entry.requestId}: no judgment was asked for`);
    need(input.inputDigest === questionFor(entry, entry.asked).inputDigest, 'judgment: made for another question');
    need(Array.isArray(fields) && fields.every(record), 'judgment: fields is not a list of records');
    if (entry.judged) {
      need(isDeepStrictEqual(entry.judged, fields), `${entry.requestId}: already judged in another way`);
      return answer(entry);
    }
    for (const one of fields) {
      need(entry.asked.includes(one.name), `judgment: nobody asked for ${one.name}`);
      need(one.answer === 'missing' || (one.answer === 'value' && given(one.value) && text(one.source) && text(one.quote)), `judgment: ${one.name} needs value, source and quote, or "missing"`);
    }
    const derived = [], missing = [];
    for (const name of entry.asked) {
      const found = fields.filter(one => one.name === name);
      need(found.length, `judgment: says nothing about ${name}`);
      const [{ answer: word, value, source, quote }] = found;
      if (found.length === 1 && word === 'value' && stands(entry, source, quote)) derived.push({ name, value, source, quote });
      else missing.push(name);
    }
    const card = missing.length ? { card: incomplete({ ...entry, derived }, missing) } : {};
    entry.add({ kind: 'judged', at: call.now, fields, derived, ...card });
    return answer(entry);
  },

  start(call, input) {
    form(input, ['requestId']);
    const entry = call.entry(input.requestId);
    if (entry.state === 'waiting') entry.add({ kind: 'started', at: call.now });
    working(entry);
    return answer(entry);
  },

  async attempt(call, input) {
    form(input, ['requestId', 'step', 'kind']);
    const entry = call.entry(input.requestId);
    need(text(input.step), 'step: missing');
    need(['step', 'round'].includes(input.kind), 'kind: neither step nor round');
    const over = await stopped(call, entry);
    if (over) return over;
    const round = input.kind === 'round', of = round ? 'rounds' : 'attempts';
    if ((round ? entry.rounds : entry.steps.get(input.step) ?? 0) >= entry.limits[of]) return reachLimit(call, entry, of, round ? null : input.step);
    entry.add({ kind: 'attempt', at: call.now, of, step: input.step });
    return answer(entry);
  },

  async effect(call, input) {
    const begin = own(input, 'phase') === 'begin';
    form(input, ['requestId', 'effectId', 'phase', ...(begin ? ['content'] : [])]);
    const entry = call.entry(input.requestId), { effectId, phase, content } = input;
    need(text(effectId), 'effectId: missing');
    need(['begin', 'done', 'failed', 'unclear'].includes(phase), 'phase: unknown');
    need(!begin || isDigest(content), 'content: the SHA-256 of the effect is needed');
    if (begin) { const over = await stopped(call, entry); if (over) return over; } else working(entry);

    const group = groupOf(call.files, entry), state = effectState(group, effectId);
    const other = begin && state.contents.find(one => one !== content);
    need(!other, `${effectId}: already begun with other content, ${other}, now ${content}`);
    const order = 1 + Math.max(0, ...group.flatMap(member => member.effects.map(one => one.order)));
    const save = () => entry.add({ kind: 'effect', at: call.now, effectId, phase, order, knew: group.map(member => member.requestId), ...(begin ? { content } : {}) });
    if (begin) {
      if (state.done) return answer(entry, { next: 'already-done' });
      if (state.open) return answer(entry, { next: 'look-first' });
      if (tries(entry, effectId) >= entry.limits.attempts) return reachLimit(call, entry, 'attempts', effectId);
      save();
      return answer(entry, { next: 'do' });
    }
    need(state.begun, `${effectId}: was never begun`);
    need(state.contents.length === 1, `${effectId}: begun with different contents in linked requests: ${state.contents.join(', ')}`);
    need(!state.done || phase === 'done', `${effectId}: it is known that it happened`);
    if (phase === 'done' ? !state.done : phase === 'unclear' || state.open) save();
    // What happened is saved first, then a limit that was held back may close the request.
    const heldBy = await settle(call, entry);
    return answer(entry, { next: { done: 'already-done', unclear: 'look-first', failed: null }[phase], heldBy });
  },

  link(call, input) {
    form(input, ['requestId', 'to']);
    const entry = call.entry(input.requestId), other = call.entry(input.to);
    need(entry.requestId !== other.requestId, 'link: a request cannot be linked to itself');
    need(['needs-judgment', 'waiting', 'working'].includes(entry.state), `${entry.requestId}: ${entry.state}, nothing left to share`);
    for (const [from, to] of [[entry, other], [other, entry]]) if (!from.links.has(to.requestId)) from.add({ kind: 'linked', at: call.now, to: to.requestId });
    return answer(entry);
  },

  async finish(call, input) {
    form(input, ['requestId', ...RESULT]);
    const entry = call.entry(input.requestId), { requestId, ...result } = input;
    need(['done', 'partial', 'blocked'].includes(result.outcome), 'outcome: neither done, partial nor blocked');
    need(record(result.values), 'values: not a record');
    need(Array.isArray(result.evidence) && result.evidence.every(one => record(one) && text(one.place) && text(one.revision)), 'evidence: each entry names a place and its exact revision');
    need(result.outcome !== 'done' || result.evidence.length, 'evidence: missing for done');
    need(texts(result.uncertainties), 'uncertainties: not a list of texts');
    for (const name of ['nextAction', 'nextOwner']) need(result[name] === null || typeof result[name] === 'string', `${name}: neither a text nor null`);
    if (entry.callback) {
      need(isDeepStrictEqual(Object.fromEntries(RESULT.map(name => [name, entry.callback[name]])), result), `${requestId}: another result was already given`);
      return answer(entry);
    }
    const over = await stopped(call, entry);
    if (over) return over;
    const open = await call.questions(requestId);
    need(!open.length, `${requestId}: these questions are open: ${open.join(', ')}`);
    const unclear = result.outcome === 'done' ? unclearIn(groupOf(call.files, entry)) : [];
    need(!unclear.length, `${requestId}: nobody has looked whether these effects happened: ${unclear.join(', ')}`);
    entry.add({ kind: 'ready', at: call.now, card: cardOf(entry, result) });
    return answer(entry);
  },

  delivered(call, input) {
    form(input, ['requestId', 'deliveryId', 'by', 'at']);
    const entry = call.entry(input.requestId);
    need(entry.callback, `${entry.requestId}: ${entry.state}, no callback was given out`);
    need(input.deliveryId === entry.callback.deliveryId, 'deliveryId: of another callback');
    need(input.by === entry.packet.returnRoute, 'by: not the one who got the callback');
    need(isTime(input.at), 'at: not a UTC time with milliseconds');
    if (entry.state === 'ready') entry.add({ kind: 'delivered', at: call.now, confirmedAt: input.at });
    return answer(entry);
  },

  async status(call, input) {
    need(record(input), 'input: not a record');
    if (Object.keys(input).length) {
      form(input, ['requestId']);
      const entry = call.entry(input.requestId);
      return answer(entry, { heldBy: await settle(call, entry) });
    }
    const list = [];
    // Reads closed requests too; with thousands of them they would need a folder of their own.
    for (const entry of call.files.all()) {
      if (entry.state === 'closed') continue;
      const { requestId, state, senderChecked, counts, limit, callbackAt } = answer(entry, { heldBy: await settle(call, entry) });
      list.push({ requestId, state, senderChecked, returnRoute: entry.packet.returnRoute, arrivedAt: entry.arrivedAt, counts, limit, callbackAt });
    }
    return list;
  },
};
