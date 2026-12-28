// The command that calls `adopt` and `releaseFor`.
// release <operation> <file.json>, in the folder of the project. To the rules of the unit it adds only which parts and places
// are never touched, and it saves the full list of files beside the copy.
import fs from 'node:fs';
import path from 'node:path';
import { need, readInput, record } from './station.mjs';
import { adopt, releaseFor } from '../release/index.mjs';

const GUARDED = ['.claude', '.cadence', '.git']; // the settings of the protections, the records, the history
const text = v => typeof v === 'string' && v.trim() !== '';

function only(input, names) {
  need(record(input), 'the input is no record');
  for (const name of Object.keys(input)) need(names.includes(name), `${name}: this field does not belong in the file`);
  for (const name of names) need(Object.hasOwn(input, name), `${name}: this field is missing`);
}

// ---- names and places ----

// Windows knows no capitals in names, drops dots and blanks at their end, and reads what follows a colon as a stream.
const plain = name => name.toLowerCase().replace(/:.*$/s, '').replace(/[. ]+$/, '');
const isGuarded = name => GUARDED.includes(plain(name));
const key = place => place.split(/[\\/]/).map(plain).join('/').replace(/\/+$/, '');
const inside = (place, folder) => key(place) === key(folder) || key(place).startsWith(`${key(folder)}/`);

// The usual rule for names of packages; capitals too, because old packages have them.
const isPackage = name => typeof name === 'string' && name.length <= 214 && /^(@[a-z0-9~-][\w.~-]*\/)?[a-z0-9~-][\w.~-]*$/i.test(name) && name.toLowerCase() !== 'node_modules';

// Does the path lead to a package of the project, or into one: node_modules/<name> or node_modules/@scope/<name>?
function inPackage(pieces) {
  const count = pieces[1]?.startsWith('@') ? 3 : 2;
  return pieces[0].toLowerCase() === 'node_modules' && pieces.length >= count && isPackage(pieces.slice(1, count).join('/'));
}

// A name that is too long for the disk is not there; everything else that goes wrong is an error.
function entry(place) {
  try { return fs.lstatSync(place, { throwIfNoEntry: false }); } catch (error) { if (error.code === 'ENAMETOOLONG') return undefined; throw error; }
}

// The real place of a path whose last pieces may not exist yet.
function real(place) {
  let there = place;
  while (!entry(there) && path.dirname(there) !== there) there = path.dirname(there);
  return entry(there) ? path.join(fs.realpathSync.native(there), path.relative(there, place)) : place;
}

function leadsInto(link, folder) {
  try { return inside(fs.realpathSync.native(link), fs.realpathSync.native(folder)); } catch { return false; }
}

// ---- what a release never touches ----

// Short names and links on the way are refused by `partsOf` of the unit.
function checkPart(part, root, stage) {
  const at = path.posix.normalize(part.replaceAll('\\', '/')).replace(/\/$/, ''), pieces = at.split('/');
  need(!pieces.some(isGuarded), `${part}: ${GUARDED.join(', ')} are no part of a release`);
  if (/^(\/|\.\.(\/|$)|\.$)|[:\0]/.test(at)) return; // the unit refuses each of these, in its own words
  const manyPackages = pieces[0].toLowerCase() === 'node_modules' && !inPackage(pieces);

  const look = (home, below) => {
    const place = path.join(home, ...below), stat = entry(place);
    // A package that is a link to somebody's own work is not replaced unseen. In `stage` the unit refuses every link.
    if (manyPackages && home === root && stat?.isSymbolicLink()) need(leadsInto(place, path.join(root, 'node_modules')), `${part}: ${below.join('/')} is a link that leads out of node_modules`);
    if (!stat?.isDirectory()) return;
    for (const name of fs.readdirSync(place)) {
      const next = [...below, name];
      need(!isGuarded(name) || inPackage(next), `${part}: contains ${next.join('/')}, which is no part of a release`);
      look(home, next);
    }
  };
  look(root, pieces);
  look(stage, pieces);
}

function checkPlace(name, place, root) {
  const there = real(place);
  for (const guarded of GUARDED.map(one => path.join(real(root), one))) {
    need(!inside(there, guarded) && !inside(there, real(guarded)), `${name}: ${place} lies in ${path.basename(guarded)} of the project`);
  }
}

// ---- the two operations ----

function save(place, files) {
  const file = fs.openSync(place, 'wx'); // never over another file
  let whole = false;
  try { fs.writeFileSync(file, `${JSON.stringify(files, null, 2)}\n`); whole = true; } finally {
    fs.closeSync(file);
    if (!whole) fs.rmSync(place, { force: true });
  }
}

const OPERATIONS = {
  adopt(root, input) {
    only(input, ['stage', 'copy', 'parts']);
    const { parts } = input;
    for (const name of ['stage', 'copy']) need(text(input[name]), `${name}: a path is needed`);
    need(Array.isArray(parts) && parts.length > 0 && parts.every(text), 'parts: a list of paths is needed');
    const stage = path.resolve(root, input.stage), copy = path.resolve(root, input.copy), list = `${copy}.files.json`;

    checkPlace('stage', stage, root);
    checkPlace('copy', copy, root);
    for (const part of parts) checkPart(part, root, stage);
    need(!entry(list), `copy: ${list} exists already; an earlier list is never overwritten`);
    for (const part of parts) need(!inside(`${real(copy)}.files.json`, path.join(real(root), part)), `copy: the list ${list} would lie inside the part ${part}`);

    const { state, files } = adopt({ project: root, stage, copy, parts });
    // From here on the project is changed: nothing may come out as an error any more.
    const answer = { state, count: files.length, list, copy };
    try { save(list, files); } catch (error) {
      return { ...answer, list: null, warning: `the release is adopted, but the list of its files could not be saved: ${error.message}` };
    }
    return answer;
  },

  which(root, input) {
    only(input, ['package', 'started', 'available']);
    const { package: name, started, available } = input;
    need(isPackage(name), `package: ${JSON.stringify(name)} is no name of a package`);
    let present;
    try { present = readInput(root, `node_modules/${name}/package.json`)?.version; } catch (error) { throw new Error(`${name}: not installed in this project, or not readable: ${error.message}`); }
    need(text(present), `${name}: the installed package names no version`);
    return releaseFor({ started, present, available });
  },
};

// Called like `question`: the start file has read the words, and turns an error into { ok: false, error }.
export function release({ root, operation, file, station = null }) {
  need(station === null, '--station: release does not have this option, because it does not ask who calls');
  need(Object.hasOwn(OPERATIONS, operation ?? ''), `unknown operation ${operation ?? '(none)'}; use one of ${Object.keys(OPERATIONS).join(', ')}`);
  need(file !== null, `release ${operation}: a file is needed`);
  return OPERATIONS[operation](root, readInput(root, file));
}
