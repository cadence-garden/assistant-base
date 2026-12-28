// The commands that call `inbox`, `helper` and `effect`. Card: card.md. They decide nothing: they bring what a unit wants with
// every call, each value from its own place, and give its answer back unchanged.
// Saved below `.cadence/units/<unit>/<station>/`: what the unit saves, and for `effect` the paths of each order.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { findStation, need, readInput, record } from './station.mjs';
import { step as effectStep } from '../effect/index.mjs';
import { step as helperStep } from '../helper/index.mjs';
import { step as inboxStep } from '../inbox/index.mjs';
import { chain } from '../store.mjs';

const HOME = '.cadence/units';
const RIGHTS = '.cadence/units.json';
const LIVE = ['asked', 'needs-judgment', 'passed-on', 'waiting', 'ask-person', 'linked']; // as in the unit `question`

const text = v => typeof v === 'string' && v.trim() !== '';
const isId = v => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(v);
const own = (v, name) => (record(v) && Object.hasOwn(v, name) ? v[name] : undefined);

// ---- where the values come from ----

// The input names a value that has a place of its own. It is never taken, and never dropped in silence.
function refuse(input, names) {
  need(record(input), 'the input is no record');
  for (const name of names) need(!Object.hasOwn(input, name), `${name}: this value never stands in the file; it has a place of its own`);
}

function readRights(root, address) {
  const rights = readInput(root, RIGHTS);
  need(record(rights) && rights.version === 1 && record(rights.stations), `${RIGHTS}: this file cannot be read as version 1 with stations`);
  const mine = own(rights.stations, address);
  need(record(mine), `${RIGHTS}: no entry for the station ${address}; only the Gardener writes it`);
  const from = (place, name, where) => { need(Object.hasOwn(place, name), `${RIGHTS}: ${name} is missing${where}; only the Gardener writes it`); return place[name]; };
  return { rights, mine: name => from(mine, name, ` for ${address}`), all: name => from(rights, name, '') };
}

function readList(root, place, isGood) {
  let list;
  try { list = readInput(root, place); } catch { /* the message below names the place */ }
  need(isGood(list), `${place}: this list is missing or cannot be read, so nothing is allowed`);
  return list;
}

// ---- open questions ----

// The unit counts every open question that this station asked itself and that belongs to the order: by the ID in
// `upstreamRequestId`, also over questions in between. Where nobody named an order, it counts for each one.
function openQuestions(folder) {
  const home = path.join(folder, 'questions'), saved = new Map();
  const events = (fs.existsSync(home) ? fs.readdirSync(home, { withFileTypes: true }) : []).filter(one => one.isDirectory() && isId(one.name))
    .flatMap(one => chain(path.join(home, one.name)).list().map(entry => entry.value)).sort((a, b) => a.n - b.n);
  for (const { changed } of events) for (const [id, one] of Object.entries(changed)) saved.set(id, one);
  const above = one => one.card.question.upstreamRequestId ?? null;
  function belongs(one, requestId) {
    const seen = new Set();
    for (let id = above(one), last = one; ; id = above(last)) {
      if (id === null) return last.own;
      if (id === requestId) return true;
      if (seen.has(id) || !saved.has(id)) return false;
      seen.add(id);
      last = saved.get(id);
    }
  }
  return requestId => [...saved].filter(([, one]) => one.own && LIVE.includes(one.state) && belongs(one, requestId)).map(([id]) => id);
}

// ---- places ----

// One name for one place, as the disk sees it: capitals, dots and blanks at the end, short names and links make no difference.
function placeOf(root, name) {
  const parts = name.replaceAll('\\', '/').split('/').map(part => (/^\.{1,2}$/.test(part) ? part : part.replace(/[. ]+$/, '')));
  const place = path.resolve(root, parts.join('/'));
  let there = place;
  while (!fs.existsSync(there) && path.dirname(there) !== there) there = path.dirname(there);
  return path.join(fs.realpathSync.native(there), path.relative(there, place)).toLowerCase();
}

// A receipt at one of these places, or below it, would be a file that only the Gardener writes.
function guardReceipt(root, rights, receipt) {
  if (typeof receipt !== 'string') return; // the unit says what is missing
  const lists = own(rights, 'lists'), place = placeOf(root, receipt);
  for (const guarded of [RIGHTS, own(lists, 'permissions'), own(lists, 'owners')].filter(text)) {
    const at = placeOf(root, guarded);
    need(place !== at && !place.startsWith(at + path.sep), `receiptFile ${receipt}: ${guarded} is written only by the Gardener`);
  }
}

// The file of rights belongs to the Gardener, whatever the list says. The unit takes each place only once, so this entry
// stands instead of any other for the same place; `key` spells a place as the unit does.
const key = place => path.posix.normalize(place.replaceAll('\\', '/')).replace(/(.)\/$/, '$1').toLowerCase();
const withRights = (owners, gardener) => ({ ...owners, paths: [{ path: RIGHTS, owner: 'the Gardener', address: gardener }, ...owners.paths.filter(one => !text(own(one, 'path')) || key(one.path) !== RIGHTS)] });

// ---- the paths of an order ----

const pathsAt = (folder, requestId) => chain(path.join(folder, 'orders', `o-${requestId}`));

function saveOrder(folder, input) {
  for (const name of ['requestId', 'paths', 'words']) need(Object.hasOwn(input, name), `effect order: ${name} is missing`);
  const { requestId, paths, words, ...more } = input;
  need(!Object.keys(more).length, `effect order: unknown field ${Object.keys(more)[0]}`);
  need(isId(requestId), 'effect order: requestId is not an ID');
  need(Array.isArray(paths) && paths.every(text), 'effect order: paths is not a list of paths');
  need(text(words), 'effect order: words, which name the paths, are needed');
  try { pathsAt(folder, requestId).append({ previous: null, value: { requestId, paths, words } }); } catch (error) {
    if (!/already has a successor/.test(error.message)) throw error;
    throw new Error(`effect order: ${requestId} is already saved with other content; a wider order needs a new request ID`);
  }
  return { requestId, paths };
}

function orderOf(folder, requestId) {
  need(isId(requestId), '--order: not a request ID');
  const [saved] = pathsAt(folder, requestId).list();
  need(saved, `no paths are saved for the order ${requestId}; save them first with: effect order <file.json>`);
  need(saved.value.requestId === requestId && Array.isArray(saved.value.paths) && saved.value.paths.every(text), `the saved paths of ${requestId} are damaged`);
  return { requestId, paths: saved.value.paths };
}

// ---- the three units ----

const ALWAYS = ['me', 'owner', 'address', 'dir', 'now'];

const UNITS = {
  inbox({ root, operation, input, station, folder, options, now }) {
    refuse(input, [...ALWAYS, 'skills', 'mayOrder', 'root', 'sender', 'openQuestions']);
    const { rights, mine } = readRights(root, station.address);
    const me = { owner: station.owner, address: station.address, skills: mine('skills'), mayOrder: mine('mayOrder') };
    if (operation === 'arrive') {
      need(options.sender, 'inbox arrive: --sender <address> is needed, the address that stands on the message');
      guardReceipt(root, rights, own(input.packet, 'receiptFile'));
      input = { ...input, root, sender: options.sender };
    }
    return inboxStep({ dir: folder, me, op: operation, input, now, openQuestions: requestId => openQuestions(station.folder)(requestId) });
  },

  helper({ root, operation, input, station, folder, now }) {
    refuse(input, [...ALWAYS, 'root', 'roles', 'catalog', 'binding', ...(operation === 'prepare' ? [] : ['tools', 'effects'])]);
    const { mine, all } = readRights(root, station.address);
    const me = { owner: station.owner, address: station.address, tools: mine('tools'), effects: mine('effects') };
    return helperStep({ dir: folder, root, me, catalog: all('roles'), binding: all('binding'), op: operation, input, now });
  },

  effect({ root, operation, input, station, folder, options, now }) {
    refuse(input, [...ALWAYS, 'order', 'writer', 'lists', 'permissions', 'owners', 'events']);
    const { all } = readRights(root, station.address);
    if (operation === 'order') return saveOrder(folder, input);
    const writer = all('writer'), lists = all('lists');
    for (const name of ['permissions', 'owners', 'gardener']) need(text(own(lists, name)), `${RIGHTS}: lists has no ${name}; only the Gardener writes it`);
    need(options.order, `effect ${operation}: --order <requestId> is needed`);
    const order = orderOf(folder, options.order);
    const permissions = readList(root, lists.permissions, Array.isArray);
    const owners = readList(root, lists.owners, list => record(list) && list.version === 1 && Array.isArray(list.paths));
    process.env.CLAUDE_PROJECT_DIR = root; // the functions of the hooks look here for the project
    return effectStep({ dir: path.join(folder, 'steps'), me: { owner: station.owner, address: station.address }, order, owners: withRights(owners, lists.gardener), permissions, writer, lists, events: null, op: operation, input, now });
  },
};

// Orders and briefs are saved whole, so they do not belong into the repository.
function warnWhenNotIgnored(root) {
  const { status } = spawnSync('git', ['check-ignore', '--quiet', `${HOME}/inbox/x.json`], { cwd: root, windowsHide: true, timeout: 10_000 });
  if (status === 1) process.stderr.write(`warning: ${HOME}/ is not ignored by git; add this line to .gitignore: ${HOME}/\n`);
}

// Which options a call has, besides --station.
export const optionsOf = (unit, operation) => (unit === 'inbox' && operation === 'arrive' ? ['sender'] : unit === 'effect' && operation !== 'order' ? ['order'] : []);

export const NAMES = Object.keys(UNITS);

export async function call({ root, unit, operation, file, station: address, options }) {
  need(operation !== null, `${unit}: an operation is needed`);
  const station = findStation(root, address);
  const input = file === null ? {} : readInput(root, file);
  const folder = path.join(root, HOME, unit, path.basename(station.folder));
  const answer = await UNITS[unit]({ root, operation, input, station, folder, options, now: new Date().toISOString() });
  if (!['status', 'report'].includes(operation)) warnWhenNotIgnored(root);
  return answer;
}
