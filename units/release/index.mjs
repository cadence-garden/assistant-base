// A new release goes into a project whole or not at all, and a call stays with its release.
// Known pattern: prepare beside, check, then swap by renaming, with the way back for every single step.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const BUSY = ['EPERM', 'EBUSY', 'EACCES'], PATIENCE_MS = 2000; // a virus scanner holds a file for a moment
const need = (ok, why) => { if (!ok) throw new Error(why); };
const text = v => typeof v === 'string' && v.trim() !== '';
const only = (v, names) => {
  need(v !== null && typeof v === 'object' && !Array.isArray(v), 'input: not a record');
  need(Object.keys(v).length === names.length && names.every(name => Object.hasOwn(v, name)), `input: exactly ${names.join(', ')} are needed`);
};
const key = place => place.replaceAll('\\', '/').toLowerCase(); // Windows knows no capitals in paths
const inside = (place, folder) => key(place) === key(folder) || key(place).startsWith(`${key(folder).replace(/\/$/, '')}/`);
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function move(from, to) {
  for (const began = Date.now(); ;) {
    try { fs.renameSync(from, to); return; } catch (error) {
      if (!BUSY.includes(error.code) || Date.now() - began > PATIENCE_MS) throw error;
      sleep(50);
    }
  }
}

// Copies a file or a folder. Not fs.cpSync: on Windows it ends the whole process, without an error, when the path
// has a letter that is not ASCII, such as the one in a user name (seen with Node 22.23.3).
function copyAll(from, to) {
  if (!fs.lstatSync(from).isDirectory()) { fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL); return; }
  fs.mkdirSync(to);
  for (const name of fs.readdirSync(from)) copyAll(path.join(from, name), path.join(to, name));
}

// Every file of a part with its sum. A link could show a file that lies somewhere else, so a release has none.
function filesOf(root, part) {
  const out = [], look = at => {
    const place = path.join(root, at), stat = fs.lstatSync(place);
    need(!stat.isSymbolicLink(), `${at}: a link is no part of a release`);
    if (stat.isDirectory()) for (const name of fs.readdirSync(place)) look(`${at}/${name}`);
    else out.push({ path: at, sha256: createHash('sha256').update(fs.readFileSync(place)).digest('hex') });
  };
  look(part);
  return out;
}
const allFiles = (root, parts) => parts.flatMap(part => filesOf(root, part)).sort(byPath);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The real place of a path whose last pieces may not exist yet.
function real(place) {
  if (fs.lstatSync(place, { throwIfNoEntry: false })) return fs.realpathSync.native(place);
  return path.join(real(path.dirname(place)), path.basename(place));
}

function partsOf(parts, { project, stage, copy }) {
  need(Array.isArray(parts) && parts.length > 0 && parts.every(text), 'parts: a list of paths is needed');
  const home = real(project), clean = parts.map(part => {
    const at = path.posix.normalize(part.replaceAll('\\', '/')).replace(/\/$/, '');
    need(!/^(\/|\.\.(\/|$)|\.$)/.test(at) && !/[:\0]/.test(at), `${part}: leads out of the project, or is the project itself`);
    need(key(real(path.join(project, at))) === key(path.join(home, at)), `${part}: leads to another place through a link`);
    return at;
  });
  clean.forEach((part, i) => clean.forEach((other, j) => need(i === j || !inside(part, other), `${part}: stands twice, or inside ${other}`)));
  for (const part of clean) {
    for (const [name, place] of [['stage', stage], ['copy', copy]]) need(!inside(real(place), path.join(home, part)), `${name}: lies inside the part ${part}`);
    need(fs.existsSync(path.join(stage, part)), `${part}: is missing in the new release`);
  }
  return clean;
}

export function adopt(input) {
  only(input, ['project', 'stage', 'copy', 'parts']);
  const { project, stage, copy } = input;
  for (const name of ['project', 'stage', 'copy']) need(text(input[name]) && path.isAbsolute(input[name]), `${name}: not an absolute path`);
  for (const name of ['project', 'stage']) need(fs.statSync(input[name], { throwIfNoEntry: false })?.isDirectory(), `${name}: no such folder`);
  need(!fs.lstatSync(copy, { throwIfNoEntry: false }), `copy: ${copy} exists already; an earlier copy is never overwritten`);
  need(!inside(real(copy), real(stage)) && !inside(real(stage), real(copy)), 'copy and stage: one lies inside the other');
  const parts = partsOf(input.parts, input), wanted = allFiles(stage, parts);

  const undo = [], folder = place => { const first = fs.mkdirSync(place, { recursive: true }); if (first) undo.push(() => dropEmpty(place, first)); };
  const fresh = path.join(copy, `.incoming-${process.pid}`);
  try {
    folder(copy);
    // The new release first lies beside the old one, complete and compared. Until here nothing in use has changed.
    undo.push(() => fs.rmSync(fresh, { recursive: true, force: true }));
    for (const part of parts) {
      fs.mkdirSync(path.dirname(path.join(fresh, part)), { recursive: true });
      copyAll(path.join(stage, part), path.join(fresh, part));
    }
    need(equal(allFiles(fresh, parts), wanted), 'the new release was not copied completely');

    for (const part of parts) {
      const [here, old, next] = [project, copy, fresh].map(root => path.join(root, part));
      if (fs.existsSync(here)) { folder(path.dirname(old)); move(here, old); undo.push(() => move(old, here)); } else folder(path.dirname(here));
      move(next, here); undo.push(() => move(here, next));
    }
    const files = allFiles(project, parts); // read back from the project
    need(equal(files, wanted), 'after the change the project does not hold the new release');
    fs.rmSync(fresh, { recursive: true, force: true });
    return { state: 'adopted', files };
  } catch (error) {
    try { while (undo.length) { undo.at(-1)(); undo.pop(); } } catch (back) {
      throw new Error(`${error.message}; the way back failed too (${back.message}). The old release lies in ${copy}: keep it, it may be the only one`, { cause: error });
    }
    throw error;
  }
}

// Removes the folders that this call made, from the innermost to the first one; a folder with something in it stays.
function dropEmpty(place, first) {
  // mkdirSync gives the first one back in the long form of Windows, `\\?\C:\...`; so both are compared in that form.
  const top = path.toNamespacedPath(first);
  for (let at = path.resolve(place); inside(path.toNamespacedPath(at), top); at = path.dirname(at)) {
    if (!fs.existsSync(at)) continue;
    if (fs.readdirSync(at).length) return;
    fs.rmdirSync(at);
  }
}

export function releaseFor(input) {
  only(input, ['started', 'present', 'available']);
  const { started, present, available } = input;
  need(started === null || text(started), 'started: neither a release nor null');
  need(text(present), 'present: a release is needed');
  need(Array.isArray(available) && available.every(text), 'available: not a list of releases');
  if (started === null) return { release: present, state: 'present' };
  return available.includes(started) ? { release: started, state: 'kept' } : { release: null, state: 'gone' };
}
