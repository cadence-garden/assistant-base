// Who calls: the stations of a project, and the small things every command needs. Card: card-question-command.md.
// All of it lies below `.cadence/questions/`: one folder for each station, and `messages/` for what goes from chat to chat.
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { alone } from '../store/v1/index.mjs';

export const PLACE = '.cadence/questions';
export const need = (ok, why) => { if (!ok) throw new Error(why); };
export const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
export const sha = v => createHash('sha256').update(v).digest('hex');
const oneLine = v => typeof v === 'string' && v.trim() !== '' && !/[\u0000-\u001f\u007f]/.test(v);

// Whole or not at all: a stop leaves the old file or the new one.
export function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const beside = `${file}.${randomUUID()}.tmp`;
  try { fs.writeFileSync(beside, text); fs.renameSync(beside, file); } finally { fs.rmSync(beside, { force: true }); }
}

export function readInput(root, name) {
  let text;
  try { text = fs.readFileSync(path.resolve(root, name), 'utf8'); } catch { throw new Error(`${name}: this file cannot be read`); }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); } catch { throw new Error(`${name}: this file is no JSON`); }
}

// The address is no name for a folder. Its sum keeps two addresses apart that look alike.
const folderOf = (root, address) => path.join(root, PLACE, `${address.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${sha(address).slice(0, 16)}`);

function check(station) {
  need(record(station), 'station: not a record');
  for (const name of ['owner', 'address', 'up', 'down']) need(Object.hasOwn(station, name), `station: ${name} is missing`);
  const { owner, address, up, down, ...more } = station;
  need(!Object.keys(more).length, `station: unknown field ${Object.keys(more)[0]}`);
  need(oneLine(owner) && oneLine(address), 'station: owner and address are needed, each in one line');
  need(up === null || (oneLine(up) && up !== address), 'station: up is neither another address nor null');
  need(Array.isArray(down) && down.every(one => oneLine(one) && one !== address && one !== up), 'station: down is not a list of addresses of other chats');
  return { owner, address, up, down: [...new Set(down)] };
}

function load(folder) {
  const file = path.join(folder, 'station.json');
  if (!fs.existsSync(file)) return null;
  try { return check(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { throw new Error(`the saved station cannot be read: ${file}`); }
}

// Saves a station. Later only chats below can be added; nothing else changes, and nobody is taken away.
export async function saveStation(root, input) {
  const wanted = check(input), folder = folderOf(root, wanted.address);
  return alone(path.join(folder, 'station.lock'), () => {
    const old = load(folder);
    if (old) for (const name of ['owner', 'address', 'up']) need(old[name] === wanted[name], `station: ${name} of ${wanted.address} is ${old[name]} and never changes`);
    const station = { ...wanted, down: [...new Set([...(old?.down ?? []), ...wanted.down])] };
    if (!old || old.down.length !== station.down.length) write(path.join(folder, 'station.json'), `${JSON.stringify(station, null, 2)}\n`);
    return station;
  });
}

// The station that calls, with its own folder. Never a guess.
export function findStation(root, address) {
  const first = 'call the operation `station` first: it saves who you are and who started you';
  if (address !== null) {
    const folder = folderOf(root, address), station = load(folder);
    need(station, `no station ${address} is known here; ${first}`);
    return { ...station, folder };
  }
  const home = path.join(root, PLACE);
  const all = (fs.existsSync(home) ? fs.readdirSync(home, { withFileTypes: true }) : []).filter(one => one.isDirectory() && one.name !== 'messages')
    .map(one => path.join(home, one.name)).map(folder => ({ ...load(folder), folder })).filter(one => one.address);
  need(all.length, `no station is known here; ${first}`);
  need(all.length === 1, `say with --station which one you are: ${all.map(one => one.address).sort().join(', ')}`);
  return all[0];
}
