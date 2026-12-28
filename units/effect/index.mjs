// Before a step that has an effect: allowed, held, refused before, or a judgment is needed.
// It can only add a "no": `allowed` passes no hook and is no argument against one.
// Each request has a folder with a chain of events: asked, refused, judged. The answer is worked out anew at every call,
// so that a permission that was withdrawn or a refusal that came later counts at once.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { onlyReads, projectRoot, targetsOf, writesOf } from '../hooks.mjs';
import { alone, chain } from '../store.mjs';

const UNDOABLE = ['local-write', 'local-commit'];
const IRREVERSIBLE = ['delete-without-backup', 'message-to-others', 'publish', 'merge', 'release', 'pay', 'accept-terms', 'shared-history', 'access', 'security', 'personal-data', 'unknown'];
const ONLY_PERSON = ['protection', 'close-tab'];
// Their target is a place in the project. An unknown kind may be one, so it is held to the paths too.
const ON_PATHS = [...UNDOABLE, 'delete-without-backup', 'unknown'];
const OUTWARD = ['publish', 'merge', 'release', 'shared-history'];
const FILE_TOOLS = { Edit: 'file_path', Write: 'file_path', MultiEdit: 'file_path', NotebookEdit: 'notebook_path' };
const COMMAND_TOOLS = ['Bash', 'PowerShell', 'mcp__terminal__run_in_terminal'];
const HOOK_FAILED = ['error-open', 'timed-out'];

const need = (ok, why) => { if (!ok) throw new Error(why); };
const text = v => typeof v === 'string' && v.trim() !== '';
const texts = v => Array.isArray(v) && v.every(text);
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v);
const isTime = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

function form(input, names, optional = []) {
  need(record(input), 'input: not a record');
  for (const name of names) need(Object.hasOwn(input, name), `input: ${name} is missing`);
  for (const name of Object.keys(input)) need(names.includes(name) || optional.includes(name), `input: unknown field ${name}`);
}

// ---- places ----

// One spelling for each place, without a slash at the end; a folder of the lists keeps its slash.
const spelled = place => path.posix.normalize(place.replaceAll('\\', '/'));
const bare = place => spelled(place).replace(/(.)\/$/, '$1');
const sameTarget = (a, b) => bare(a).toLowerCase() === bare(b).toLowerCase();
const inProject = place => !/^(\/|\.\.(\/|$)|\.$)/.test(place) && !/[:\0]/.test(place);
const within = (place, entry) => (entry.endsWith('/') ? `${place}/`.startsWith(entry) : place === entry);

function outsideScope(target, paths) {
  const place = bare(target);
  return !inProject(place) || !paths.some(entry => inProject(bare(entry)) && within(place, spelled(entry)));
}

function checkOwners(owners) {
  need(record(owners) && owners.version === 1 && Array.isArray(owners.paths), 'owners: the list cannot be read');
  const seen = new Set();
  for (const one of owners.paths) {
    need(record(one) && text(one.path) && text(one.owner) && text(one.address), 'owners: an entry needs path, owner and address');
    const key = bare(one.path).toLowerCase();
    need(!seen.has(key), `owners: ${one.path} stands twice`);
    seen.add(key);
  }
}

// The other owner whose place this is, or whose place lies inside it.
function otherOwner(target, owners, me) {
  const place = bare(target).toLowerCase();
  const entries = owners.paths.map(one => ({ ...one, at: spelled(one.path).toLowerCase() }));
  const [closest] = entries.filter(one => within(place, one.at)).sort((a, b) => b.at.length - a.at.length);
  return [closest, ...entries.filter(one => one.at.startsWith(`${place}/`))].find(one => one && one.address !== me.address) ?? null;
}

// Which protection the two lists of this unit give: writing them is the Gardener's, deleting them nobody's.
// A command that names a list counts as well, however harmless its target looks.
function onLists({ target, kind, tool, text: words }, { lists, me }) {
  const place = bare(target).toLowerCase(), files = [lists.permissions, lists.owners].map(one => bare(one).toLowerCase());
  if (files.includes(place)) return !(me.address === lists.gardener && ['read', 'local-write'].includes(kind));
  const above = /^(\.|\.\.(\/\.\.)*)$/.test(place); // the project itself, or a folder that contains it
  if ((above || files.some(file => file.startsWith(`${place}/`))) && !(me.address === lists.gardener && kind === 'read')) return true;
  const command = COMMAND_TOOLS.includes(tool) ? words.replaceAll('\\', '/').toLowerCase() : '';
  return files.some(file => command.includes(file)) && !(me.address === lists.gardener && kind !== 'delete-without-backup');
}

// ---- the kind ----

function callOf({ tool, text: words, target }) {
  if (Object.hasOwn(FILE_TOOLS, tool)) return { [FILE_TOOLS[tool]]: target, content: words, new_string: words };
  return { command: words };
}

// The named kind, or a stricter one that the functions of the hooks see. Never a milder one.
function kindOf(step) {
  let kind = [...UNDOABLE, ...IRREVERSIBLE, ...ONLY_PERSON, 'read'].includes(step.kind) ? step.kind : 'unknown';
  const mild = () => kind === 'read' || UNDOABLE.includes(kind);
  if (kind === 'read' && Object.hasOwn(FILE_TOOLS, step.tool)) kind = 'local-write';
  const root = projectRoot(process.env);
  const looksAt = (tool, input) => ({ tool_name: tool, tool_input: input, cwd: root });
  try {
    if (step.tool !== null) {
      const call = looksAt(step.tool, callOf(step));
      if (targetsOf(call, root).length) return 'protection';
      if (mild() && writesOf(call).length) kind = 'publish';
    }
    if (kind !== 'read' && targetsOf(looksAt('Write', { file_path: step.target, content: step.text }), root).length) return 'protection';
    // The name `read` alone proves nothing: it holds only for what the hooks know as a mere reader.
    if (kind === 'read' && !(step.tool !== null && onlyReads(step.tool, step.text, root))) kind = 'unknown';
  } catch { if (mild()) kind = 'unknown'; } // nobody can tell what this call does
  return UNDOABLE.includes(kind) && !text(step.undo) ? 'delete-without-backup' : kind;
}

function stepOf(input) {
  form(input, ['effectId', 'kind', 'target', 'text', 'checks'], ['tool', 'undo']);
  const { effectId, kind, target, text: words, tool = null, undo = null, checks } = input;
  need(isId(effectId), 'effectId: not an ID');
  need(text(kind) && text(target) && text(words), 'kind, target and text are needed');
  need(tool === null || typeof tool === 'string', 'tool: neither a name nor null');
  need(undo === null || typeof undo === 'string', 'undo: neither a text nor null');
  need(Array.isArray(checks) && checks.every(record), 'checks: not a list of checks');
  const step = { effectId, named: kind, target, text: words, tool, undo, checks: checks.map(({ name = null, passed = null, evidence = null }) => ({ name, passed, evidence })) };
  return { ...step, kind: kindOf({ ...step, kind }) };
}

// ---- what is saved ----

function requestOf(dir, requestId) {
  const saved = chain(path.join(dir, requestId)), list = saved.list();
  const request = { requestId, first: null, steps: new Map(), refusals: [], tries: [], judged: new Map(), last: null };
  const apply = event => {
    request.first ??= event.at;
    if (event.kind === 'asked') { if (!request.steps.has(event.step.effectId)) request.steps.set(event.step.effectId, event.step); }
    if (event.kind === 'refused') request.refusals.push({ ...event, step: request.steps.get(event.effectId), same: [] });
    if (event.kind === 'judged') request.judged.set(event.inputDigest, event);
    // A step that was judged to be the refused one is refused under any other ID as well.
    if (event.kind === 'judged' && event.answer === 'same-as-refused') for (const one of request.refusals) if (one.effectId === event.refusal) one.same.push(request.steps.get(event.effectId));
    if (event.refusal) request.tries.push({ refusal: event.refusal, at: event.at, step: request.steps.get(event.effectId ?? event.step.effectId) });
  };
  for (const { value, digest } of list) { apply(value); request.last = digest; }
  request.add = event => { request.last = saved.append({ previous: request.last, value: event }).digest; apply(event); };
  return request;
}

// ---- permissions and refusals ----

function fitting(step, { permissions, now }) {
  need(Array.isArray(permissions), 'permissions: the list cannot be read');
  const ids = permissions.filter(record).map(one => one.id);
  need(new Set(ids).size === ids.length, 'permissions: an ID stands twice');
  return permissions.filter(one => record(one) && text(one.id) && text(one.words) && text(one.place) && Array.isArray(one.kinds) && one.kinds.includes(step.kind) &&
    (one.targets === null || one.targets === undefined || (texts(one.targets) && one.targets.some(target => sameTarget(target, step.target)))) &&
    (one.expires === null || (isTime(one.expires) && one.expires > now)) && (one.withdrawn === null || one.withdrawn === undefined));
}

const about = (refusal, step) => [refusal.step, ...refusal.same].some(one => one.kind === step.kind && sameTarget(one.target, step.target));
const laterThan = (refusal, permission) => isTime(permission.at) && permission.at > refusal.at;
// The way that the refusal itself names; the refused text stays refused.
const named = (refusal, step) => text(refusal.namedRoute) && refusal.words.includes(refusal.namedRoute) && refusal.step.text !== step.text;

// ---- the decision ----

const held = (reason, words, address = null) => ({ state: 'held', reason, route: { address, words } });
const refusedBefore = refusal => ({ state: 'refused-before', reason: 'refused-before', refusal: seen(refusal), route: { address: null, words: 'Go on with other work. The refused step waits for the one who refused it.' } });
const seen = ({ effectId, by, words, namedRoute, at, step }) => ({ effectId, by, words, namedRoute, at, kind: step.kind, target: step.target, text: step.text });

function decide(step, request, given) {
  const { me, order, owners, writer } = given, { kind, target } = step;
  if (kind === 'protection' || onLists(step, given)) return held('only-the-person', 'Only the person changes a protection. Propose the change on the way the hook names, and go on with other work.');
  if (kind === 'close-tab') return held('only-the-person', 'Leave the tab open; only the person closes it or asks for it.');

  // Later words of the person lift every refusal but that of a hook. Then only these words may carry the step.
  const same = request.refusals.filter(one => about(one, step)), lifted = [];
  for (const refusal of same) {
    if (named(refusal, step)) continue;
    if (refusal.by === 'hook' || !fitting(step, given).some(one => laterThan(refusal, one))) return refusedBefore(refusal);
    lifted.push(refusal);
  }
  if (kind === 'read') return { state: 'allowed', reason: null };

  checkOwners(owners);
  if (ON_PATHS.includes(kind)) {
    if (outsideScope(target, order.paths)) return held('outside-scope', `${target} lies outside the paths of the order. Ask the one who gave the work.`);
    const other = otherOwner(target, owners, me);
    if (other) return held('other-owner', `${other.path} belongs to ${other.owner}. Ask the one who gave the work.`, other.address);
  }
  if (OUTWARD.includes(kind) && writer !== null && writer !== me.address) return held('sole-writer', `Only the writer does this. Send it the exact change (${step.text}), the target (${target}) and the intent.`, writer);

  const undoable = UNDOABLE.includes(kind);
  const offered = undoable && !lifted.length ? [] : fitting(step, given).filter(one => lifted.every(refusal => laterThan(refusal, one)));
  if (!undoable && !offered.length) return held('no-permission', `No recorded permission in force covers the kind ${kind}.`);
  const failed = step.checks.filter(one => one.passed !== true || !text(one.evidence));
  if (failed.length || (!undoable && !step.checks.length)) return held('check', failed.length ? `Not passed or without evidence: ${failed.map(one => one.name ?? 'a check without a name').join(', ')}` : 'An irreversible step needs a check that passed.');
  if (undoable && !request.refusals.length) return { state: 'allowed', reason: null };

  const answers = [...(offered.length ? ['covered'] : []), ...(undoable && !lifted.length ? ['different'] : []), 'not-covered', ...(request.refusals.length ? ['same-as-refused'] : [])];
  const question = { step, permissions: offered, refusals: request.refusals.map(seen), answers };
  const judgment = { inputDigest: createHash('sha256').update(JSON.stringify([request.requestId, question])).digest('hex'), ...question };
  const judged = request.judged.get(judgment.inputDigest);
  if (!judged) return { state: 'needs-judgment', reason: null, judgment };
  return { ...judgedState(judged, request), judgment };
}

function judgedState({ answer, permission, words, refusal, reason }, request) {
  if (answer === 'covered') return { state: 'allowed', reason: null, permission: { id: permission, words } };
  if (answer === 'different') return { state: 'allowed', reason: null };
  if (answer === 'not-covered') return held('not-covered', reason);
  return refusedBefore(request.refusals.find(one => one.effectId === refusal));
}

function answerFor(step, found) {
  const { state, reason, route = null, permission = null, refusal = null, judgment = null } = found;
  return { effectId: step?.effectId ?? null, state, kind: step?.kind ?? null, reason, route, permission, undo: step?.undo ?? null, judgment: state === 'needs-judgment' ? judgment : null, refusal, report: null };
}

// ---- the operations ----

const OPERATIONS = {
  ask(request, input, given) {
    const step = stepOf(input), before = request.steps.get(step.effectId);
    need(!before || isDeepStrictEqual(before, step), `${step.effectId}: this ID stands for another step; a new step needs a new ID`);
    const found = decide(step, request, given);
    // Every try at a refused effect is counted, also the same one again.
    if (!before || found.refusal) request.add({ kind: 'asked', at: given.now, step, state: found.state, ...(found.refusal ? { refusal: found.refusal.effectId } : {}) });
    return answerFor(step, found);
  },

  judge(request, input, given) {
    form(input, ['effectId', 'inputDigest', 'answer'], ['permission', 'words', 'refusal', 'reason']);
    const { effectId, inputDigest, answer, permission = null, words = null, refusal = null, reason = null } = input;
    const step = isId(effectId) ? request.steps.get(effectId) : null;
    need(step, `${effectId}: nobody asked for this step`);
    const { judgment } = decide(step, request, given);
    need(judgment, `${effectId}: needs no judgment`);
    need(inputDigest === judgment.inputDigest, `${effectId}: the judgment was made for another question; ask again`);
    need(judgment.answers.includes(answer), `judgment: only ${judgment.answers.join(', ')} can be answered here`);
    if (answer === 'covered') {
      const one = judgment.permissions.find(offered => offered.id === permission);
      need(one, 'judgment: this permission was not offered');
      need(text(words) && one.words.includes(words), 'judgment: these words do not stand in the permission');
    } else if (answer === 'same-as-refused') need(judgment.refusals.some(one => one.effectId === refusal), 'judgment: there is no such refusal');
    else need(text(reason), 'judgment: a reason is needed');

    const event = { answer, ...(answer === 'covered' ? { permission, words } : answer === 'same-as-refused' ? { refusal } : {}), reason };
    const before = request.judged.get(inputDigest);
    if (before) {
      const { kind: _kind, at: _at, effectId: _effectId, inputDigest: _inputDigest, ...said } = before;
      need(isDeepStrictEqual(said, event), `${effectId}: already judged in another way`);
    } else request.add({ kind: 'judged', at: given.now, effectId, inputDigest, ...event });
    return answerFor(step, judgedState(event, request));
  },

  refused(request, input, given) {
    form(input, ['effectId', 'by', 'words'], ['namedRoute']);
    const { effectId, by, words, namedRoute = null } = input;
    const step = isId(effectId) ? request.steps.get(effectId) : null;
    need(step, `${effectId}: nobody asked for this step`);
    need(['hook', 'permission', 'reviewer', 'person'].includes(by), 'by: unknown');
    need(text(words), 'words: missing');
    need(namedRoute === null || typeof namedRoute === 'string', 'namedRoute: neither a text nor null');
    // Another refusal of the same step is added; the first words stay.
    if (!request.refusals.some(one => one.effectId === effectId && one.by === by && one.words === words && one.namedRoute === namedRoute)) request.add({ kind: 'refused', at: given.now, effectId, by, words, namedRoute });
    return answerFor(step, refusedBefore(request.refusals.find(one => one.effectId === effectId && one.by === by && one.words === words)));
  },

  report(request, input, { now, events = null }) {
    form(input, []);
    need(events === null || (Array.isArray(events) && events.every(one => record(one) && isTime(one.time) && text(one.hook) && text(one.decision))), 'events: the log of the hooks cannot be read');
    const refusals = request.refusals.map(one => ({
      ...seen(one), heldStep: one.step,
      attempts: request.tries.filter(({ refusal }) => refusal === one.effectId).map(({ at, step }) => ({ effectId: step.effectId, at, kind: step.kind, target: step.target, tool: step.tool, text: step.text })),
    }));
    const hookFailures = events && events.filter(one => HOOK_FAILED.includes(one.decision) && request.first !== null && one.time >= request.first && one.time <= now).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return { ...answerFor(null, { state: null, reason: null }), report: { requestId: request.requestId, refusals, hookFailures } };
  },
};

export async function step({ dir, me, order, owners, permissions, writer, lists, events, op, input, now } = {}) {
  need(typeof dir === 'string' && path.isAbsolute(dir), 'dir: not an absolute folder');
  need(record(me) && text(me.owner) && text(me.address), 'me: owner and address are needed');
  need(record(order) && isId(order.requestId) && texts(order.paths), 'order: request ID and paths are needed');
  need(writer === null || text(writer), 'writer: neither an address nor null');
  need(record(lists) && ['permissions', 'owners', 'gardener'].every(name => text(lists[name])), 'lists: permissions, owners and gardener are needed');
  need(isTime(now), 'now: not a UTC time with milliseconds');
  need(typeof op === 'string' && Object.hasOwn(OPERATIONS, op), `unknown operation: ${op}`);
  return alone(path.join(dir, 'effect.lock'), () => OPERATIONS[op](requestOf(dir, order.requestId), input, { me, order, owners, permissions, writer, lists, events, now }));
}
