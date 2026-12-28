// A helper starts with its role.
// Each work has a folder with a chain of events; the state is worked out from them. The host starts the helper, not this program:
// `start: true` is given out once for each allowed `begin`, and saved before it is given out.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { check, seal } from '../attachments.mjs';
import { alone, chain } from '../store.mjs';

const COMPUTE = { mechanical: 'compact/low', drafting: 'standard/medium', judgment: 'advanced/high', implementation: 'advanced/very-high', adversarial: 'advanced/very-high' };
const WORK = ['workId', 'role', 'task', 'inputs', 'outputs', 'tools', 'effects', 'budget', 'retries', 'returnRoute', 'operation', 'workClass', 'exception'];
const MAY_BE_NULL = ['role', 'operation', 'workClass', 'exception'];
const IN_BRIEF = ['workId', 'task', 'inputs', 'outputs', 'tools', 'effects', 'budget', 'retries', 'returnRoute'];
const RESULT = ['executor', 'observed', 'result', 'evidence', 'limits', 'gaps'];
const STARTS = 2; // the first one, and one more after a start that certainly failed
const NOBODY_SAW = { model: 'unknown', effort: 'unknown' };

const need = (ok, why) => { if (!ok) throw new Error(why); };
const text = v => typeof v === 'string' && v.trim() !== '';
const texts = v => Array.isArray(v) && v.every(text);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (v, name) => (record(v) && Object.hasOwn(v, name) ? v[name] : undefined);
const oneWord = v => typeof v === 'string' && /^\S+$/.test(v);
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v);
const isTime = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
const whole = (v, min) => Number.isSafeInteger(v) && v >= min;

function form(input, names, optional = []) {
  need(record(input), 'input: not a record');
  for (const name of names) need(Object.hasOwn(input, name), `input: ${name} is missing`);
  for (const name of Object.keys(input)) need(names.includes(name) || optional.includes(name), `input: unknown field ${name}`);
}

// ---- the work that is asked for ----

function rights(work, me) {
  for (const name of ['tools', 'effects']) for (const one of work[name]) need(me[name].includes(one), `${name}: the caller itself does not have ${one}`);
}

function workOf(input, me) {
  form(input, WORK.filter(name => !MAY_BE_NULL.includes(name)), MAY_BE_NULL);
  const work = Object.fromEntries(WORK.map(name => [name, input[name] ?? null]));
  need(isId(work.workId), 'workId: not an ID');
  need(work.role === null || text(work.role), 'role: neither a name nor null');
  need(text(work.task), 'task: missing');
  for (const name of ['inputs', 'outputs', 'tools', 'effects']) need(texts(work[name]), `${name}: not a list of texts`);
  need(whole(work.budget, 1), 'budget: missing or not a whole number from 1 up');
  need(whole(work.retries, 0), 'retries: missing or not a whole number');
  need(text(work.returnRoute), 'returnRoute: missing');
  need(work.operation === null || oneWord(work.operation), 'operation: neither one word nor null');
  need(work.workClass === null || (typeof work.workClass === 'string' && Object.hasOwn(COMPUTE, work.workClass)), `workClass: unknown, ${work.workClass}`);
  if (work.exception !== null) {
    const { exception } = work;
    form(exception, ['value', 'authority', 'budget', 'retries', 'stop']);
    for (const name of ['value', 'authority', 'stop']) need(text(exception[name]), `exception: ${name} is missing`);
    need(whole(exception.retries, 0), 'exception: retries is missing');
    need(exception.budget === work.budget, `exception: its budget ${exception.budget} is not the budget of the work, ${work.budget}`);
  }
  rights(work, me);
  return work;
}

// ---- role, compute, brief ----

// Each role once. If it is installed and in the project, the installed one counts.
function rolesOf(catalog) {
  need(Array.isArray(catalog) && catalog.every(one => record(one) && oneWord(one.id) && ['installed', 'project'].includes(one.from)), 'catalog: the list of roles cannot be read');
  const roles = new Map();
  for (const from of ['installed', 'project']) for (const one of catalog.filter(role => role.from === from)) {
    need(roles.get(one.id)?.from !== from, `catalog: the role ${one.id} stands twice among the ${from} ones`);
    if (!roles.has(one.id)) roles.set(one.id, one);
  }
  return roles;
}

function definition(role) {
  const { id, from, files, loadCommand = null } = role;
  need(texts(files) && files.length, `role ${id}: its definition names no files`);
  need(loadCommand === null || (text(loadCommand) && !/[\r\n]/.test(loadCommand)), `role ${id}: its load command is not one line`);
  return { id, from, files: [...files], loadCommand };
}

const modelFor = (binding, setting) => { const name = own(own(binding, 'models'), setting); return text(name) ? name : null; };

// Setting of the project and requirement of the Skill arrive as `workClass` of the task.
function computeFor(work, role, binding) {
  const source = work.exception ? 'exception' : work.workClass ? 'task' : 'role';
  need(source !== 'role' || (typeof role.workClass === 'string' && Object.hasOwn(COMPUTE, role.workClass)), `workClass: neither the task nor the role ${role.id} says it`);
  const setting = source === 'exception' ? work.exception.value : COMPUTE[source === 'task' ? work.workClass : role.workClass];
  const [modelClass, effort = null] = setting.split('/');
  return { setting, class: modelClass, effort, model: modelFor(binding, setting), host: own(binding, 'host') ?? null, source };
}

const cell = value => (typeof value === 'string' ? value : value.length === undefined ? String(value) : value.join('; ')).replaceAll('|', '\\|').replace(/\r?\n/g, '<br>');

function briefFor(work, role, me) {
  return [
    `Cadence delegate: role=${role.id} parent=${me.address}${work.operation ? ` operation=${work.operation}` : ''}`,
    ...(role.loadCommand ? [`Before your first action run: ${role.loadCommand}`] : ['Before your first action read:', ...role.files.map(file => `- ${file}`)]),
    '', '| Field | Value |', '|---|---|', ...IN_BRIEF.map(name => `| ${name} | ${cell(work[name])} |`),
    '', 'The budget is an estimate, not a limit: when it is passed, go on and say so in your result.',
    '', 'Before the work, name every file of your role that you loaded, with the SHA-256 that you computed yourself.', '',
  ].join('\n');
}

const firstSentence = words => String(words ?? '').split(/(?<=[.!?])\s/)[0];

function questionFor(work, roles) {
  const question = {
    task: work.task, outputs: work.outputs, effects: work.effects,
    roles: [...roles.values()].map(({ id, from, area = null, about }) => ({ id, from, area, about: firstSentence(about) })),
    answers: ['none', ...(work.effects.length ? [] : ['no-role-needed'])],
  };
  return { inputDigest: createHash('sha256').update(JSON.stringify([work, question])).digest('hex'), ...question };
}

// Role, compute, versions and brief of a work, as the event that saves them.
function settle(work, id, { root, me, catalog, binding, now }) {
  const found = rolesOf(catalog).get(id);
  if (!found) return { kind: 'role-missing', at: now, work, gap: { what: `role ${id}`, where: 'catalog', reason: 'no role of this name has a definition' } };
  const role = definition(found), compute = computeFor(work, found, binding);
  if (!compute.model) return { kind: 'unconfigured', at: now, work, role: role.id, compute, gap: { what: compute.setting, where: `binding of the project for ${compute.host ?? 'this host'}`, reason: 'no model is named for it; a lower one is not taken' } };
  return { kind: 'prepared', at: now, work, role, compute, frozen: seal(root, role.files), brief: briefFor(work, role, me) };
}

// ---- what is saved ----

function load(dir, workId) {
  const saved = chain(path.join(dir, workId)), list = saved.list();
  const entry = { workId, state: null, work: null, question: null, judged: null, role: null, compute: null, frozen: null, brief: null, gap: null, begins: 0, failures: 0, unclear: false, starts: [], lastWordAt: null, closed: null, signalled: 0, last: null };
  const apply = event => {
    const { kind } = event;
    if (event.work) Object.assign(entry, { work: event.work, state: kind, role: event.role ?? null, compute: event.compute ?? null, frozen: event.frozen ?? null, brief: event.brief ?? null, gap: event.gap ?? null });
    if (kind === 'needs-judgment') entry.question = event.question;
    if (event.judged) entry.judged = event.judged;
    if (kind === 'begin') { entry.begins += 1; entry.unclear = false; entry.state = 'starting'; }
    if (kind === 'started') {
      entry.starts.push({ at: event.at, result: event.result, words: event.words });
      entry.unclear = event.result === 'unclear';
      if (event.result === 'failed') entry.failures += 1;
      if (event.result === 'running') entry.state = 'running';
      if (event.result === 'refused' || entry.failures >= STARTS) entry.state = 'refused';
    }
    if (kind === 'signal') entry.signalled = event.doublings;
    if (kind === 'loaded') entry.state = 'at-work';
    if (kind === 'returned') { entry.closed = event.report; entry.state = 'closed'; }
    if (['started', 'loaded', 'returned'].includes(kind)) entry.lastWordAt = event.at;
  };
  for (const { value, digest } of list) { apply(value); entry.last = digest; }
  entry.add = event => { entry.last = saved.append({ previous: entry.last, value: event }).digest; apply(event); };
  return entry;
}

// What the caller has to do next; a start that nobody reported on is looked at, never repeated.
const failedStart = entry => entry.state === 'starting' && entry.failures === entry.begins;
const nextOf = entry => (entry.state === 'prepared' || failedStart(entry) ? 'begin' : entry.state === 'starting' ? 'look-first' : null);

function differs({ compute, closed }) {
  if (!closed) return null;
  const pairs = ['model', 'effort'].map(name => [closed.observed[name], compute[name]]);
  if (pairs.some(([seen, wanted]) => seen !== 'unknown' && seen !== wanted)) return true;
  return pairs.some(([seen]) => seen === 'unknown') ? null : false;
}

function answer(entry, { start = false, gap = entry.gap } = {}) {
  const { workId, state, compute, closed } = entry;
  return {
    workId, state, judgment: state === 'needs-judgment' ? entry.question : null, compute, frozen: entry.frozen, brief: entry.brief, start, gap,
    next: start ? null : nextOf(entry), lastWordAt: entry.lastWordAt,
    record: {
      role: entry.role?.id ?? entry.role, judged: entry.judged, starts: entry.starts,
      requested: compute && { class: compute.class, effort: compute.effort, model: compute.model, source: compute.source, exception: entry.work.exception },
      observed: closed ? closed.observed : NOBODY_SAW, enforced: NOBODY_SAW, differs: differs(entry),
      ...Object.fromEntries(RESULT.filter(name => name !== 'observed').map(name => [name, closed ? closed[name] : null])),
    },
  };
}

// ---- the operations ----

const OPERATIONS = {
  prepare(call, input) {
    const work = workOf(input, call.me), entry = call.entry(work.workId);
    if (entry.state && isDeepStrictEqual(entry.work, work) && !entry.gap) return answer(entry);
    if (entry.state) {
      // A gap may be closed by another role, class or setting. The work itself and its budget stay.
      need(entry.gap, `${work.workId}: this ID stands for other work; other work or another budget needs a new workId`);
      for (const name of WORK) if (!MAY_BE_NULL.includes(name)) need(isDeepStrictEqual(entry.work[name], work[name]), `${work.workId}: ${name} differs from the first prepare; that needs a new workId`);
      // The answer of the judgment stands: the role is known, and only its setting was missing.
      if (work.role === null && entry.state === 'unconfigured') { entry.add(settle(work, entry.role, call)); return answer(entry); }
    }
    if (work.role !== null) entry.add(settle(work, work.role, call));
    else {
      const question = questionFor(work, rolesOf(call.catalog));
      // The same question again, already answered with "none": the answer stays until the list of roles changes.
      if (entry.question?.inputDigest !== question.inputDigest) entry.add({ kind: 'needs-judgment', at: call.now, work, question });
    }
    return answer(entry);
  },

  judge(call, input) {
    form(input, ['workId', 'inputDigest', 'role'], ['reason']);
    const entry = call.known(input.workId), { inputDigest, role, reason = null } = input;
    need(entry.question && inputDigest === entry.question.inputDigest, `${entry.workId}: no judgment was asked for with this digest`);
    need(text(role) && (entry.question.answers.includes(role) || entry.question.roles.some(one => one.id === role)), `judgment: ${role} was not offered`);
    need(reason === null || typeof reason === 'string', 'judgment: the reason is no text');
    const judged = { inputDigest, role, reason };
    if (entry.judged?.inputDigest === inputDigest) {
      need(isDeepStrictEqual(entry.judged, judged), `${entry.workId}: already judged in another way`);
      return answer(entry);
    }
    need(entry.state === 'needs-judgment', `${entry.workId}: ${entry.state}, no judgment is due`);
    const { work } = entry;
    if (entry.question.answers.includes(role)) {
      need(text(reason), `judgment: ${role} needs a reason`);
      // The installed hooks do not know a helper without a role yet; until they do, this ends here too.
      const why = role === 'none' ? 'no role owns this work' : 'the hooks do not know a helper without a role';
      entry.add({ kind: 'role-missing', at: call.now, work, judged, gap: { what: 'role', where: 'catalog', reason: `${why}: ${reason}` } });
    } else entry.add({ ...settle(work, role, call), judged });
    return answer(entry);
  },

  begin(call, input) {
    form(input, ['workId']);
    const entry = call.known(input.workId), { workId, state, work, role, compute } = entry;
    need(['prepared', 'starting'].includes(state), `${workId}: ${state}, no start`);
    if (nextOf(entry) === 'look-first') return answer(entry);
    // Everything that was fixed in `prepare` still has to hold; otherwise it needs a new workId.
    rights(work, call.me);
    const now = rolesOf(call.catalog).get(role.id);
    need(now && isDeepStrictEqual(definition(now), role), `${workId}: the definition of the role ${role.id} has changed since prepare`);
    need(modelFor(call.binding, compute.setting) === compute.model && (own(call.binding, 'host') ?? null) === compute.host, `${workId}: the binding for ${compute.setting} has changed since prepare`);
    check(call.root, entry.frozen);
    entry.add({ kind: 'begin', at: call.now });
    return answer(entry, { start: true });
  },

  started(call, input) {
    form(input, ['workId', 'result', 'words']);
    const entry = call.known(input.workId), { result, words } = input, { workId, state } = entry;
    need(['running', 'refused', 'failed', 'unclear'].includes(result), 'result: unknown');
    need(text(words), 'words: the exact answer of the host is missing');
    const last = entry.starts.at(-1);
    // The same word again: `begin` clears it, so a second failure is a word of its own.
    const repeated = last?.result === result && (state !== 'starting' || failedStart(entry) || entry.unclear) && (result === 'running' || last.words === words);
    if (repeated) return answer(entry);
    need(state === 'starting' && !failedStart(entry), `${workId}: ${state}, no start is waiting for a word`);
    entry.add({ kind: 'started', at: call.now, result, words });
    return answer(entry);
  },

  loaded(call, input) {
    form(input, ['workId', 'files']);
    const entry = call.known(input.workId), { files } = input;
    need(['running', 'at-work'].includes(entry.state), `${entry.workId}: ${entry.state}, not running`);
    need(Array.isArray(files) && files.every(one => record(one) && text(one.path) && text(one.sha256)), 'files: each entry needs path and sha256');
    const wrong = entry.frozen.filter(({ path: name, sha256 }) => { const named = files.filter(one => one.path === name); return !named.length || named.some(one => one.sha256 !== sha256); });
    if (wrong.length) return answer(entry, { gap: { what: wrong.map(one => one.path).join(', '), where: 'files the helper named', reason: 'missing, or another version than the frozen one' } });
    if (entry.state === 'running') entry.add({ kind: 'loaded', at: call.now });
    return answer(entry);
  },

  returned(call, input) {
    form(input, ['workId', ...RESULT]);
    const entry = call.known(input.workId), { workId, ...report } = input, abandoned = report.result === 'abandoned';
    need(text(report.executor), 'executor: missing');
    need(record(report.observed) && text(report.observed.model) && text(report.observed.effort), 'observed: model and effort, or "unknown"');
    need(text(report.result), 'result: missing');
    for (const name of ['evidence', 'limits', 'gaps']) need(texts(report[name]), `${name}: not a list of texts`);
    need(abandoned || report.evidence.length, 'evidence: missing');
    report.observed = { model: report.observed.model, effort: report.observed.effort };
    if (entry.state === 'closed') {
      need(isDeepStrictEqual(entry.closed, report), `${workId}: already closed with another result`);
      return answer(entry);
    }
    need(entry.state === 'at-work' || (abandoned && entry.state === 'running'), `${workId}: ${entry.state}, no result can be taken`);
    entry.add({ kind: 'returned', at: call.now, report });
    return answer(entry);
  },

  // Tokens are a signal, never a limit: one line at twice the budget and at each further doubling. Nothing else changes.
  spent(call, input) {
    form(input, ['workId', 'step', 'used', 'done', 'all']);
    const entry = call.known(input.workId), { step, used, done, all } = input, { workId, state, work } = entry;
    need(['running', 'at-work', 'closed'].includes(state), `${workId}: ${state}, nothing can be spent yet`);
    need(oneWord(step), 'step: not one word');
    need(whole(used, 0) && whole(all, 1) && whole(done, 0) && done <= all, 'used, done and all: whole numbers, and done is at most all');
    let doublings = 0;
    while (used / work.budget >= 2 ** (doublings + 1)) doublings += 1;
    if (doublings <= entry.signalled) return { ...answer(entry), signal: null };
    entry.add({ kind: 'signal', at: call.now, doublings, used, done, all });
    return { ...answer(entry), signal: `- ${call.now.slice(0, 16).replace('T', ' ')} UTC: SIGNAL ${step} ${workId}: ${used} of ${work.budget} tokens, ${done} of ${all} parts` };
  },

  status(call, input) {
    need(record(input), 'input: not a record');
    if (Object.keys(input).length) { form(input, ['workId']); return answer(call.known(input.workId)); }
    return call.all().filter(entry => entry.state && entry.state !== 'closed').map(entry => ({ workId: entry.workId, state: entry.state, next: nextOf(entry), lastWordAt: entry.lastWordAt, gap: entry.gap }));
  },
};

export async function step({ dir, root, me, catalog, binding, op, input, now } = {}) {
  need(typeof dir === 'string' && path.isAbsolute(dir), 'dir: not an absolute folder');
  need(record(me) && text(me.owner) && oneWord(me.address) && texts(me.tools) && texts(me.effects), 'me: owner, address, tools and effects are needed');
  need(isTime(now), 'now: not a UTC time with milliseconds');
  need(typeof op === 'string' && Object.hasOwn(OPERATIONS, op), `unknown operation: ${op}`);
  const entry = workId => load(dir, workId);
  const call = {
    root, me, catalog, binding, now, entry,
    known(workId) { need(isId(workId), 'workId: not an ID'); const found = entry(workId); need(found.state, `${workId}: nobody prepared this work`); return found; },
    all: () => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).filter(one => one.isDirectory() && isId(one.name)).map(one => entry(one.name)),
  };
  return alone(path.join(dir, 'helper.lock'), () => OPERATIONS[op](call, input));
}
