// Version 1, accepted by reading on 2026-12-27 for level 1. It never changes; a change is a new version.
// What was saved once stays saved: write-once records, a chain with one successor each, a lock.
// Card: card-store.md. Files in a folder: r-<name>.json (record), r-<name>.draft (helper file); the
// beginning keeps names such as `con` from being a device on older Windows;
// first.link and after-<digest>.link (chain), <uuid>.tmp (being written, or left by a stop; never read).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

export { alone } from './lock.mjs';

const LIMIT = 1024 * 1024;
const digest = text => createHash('sha256').update(text).digest('hex');

// Windows refuses a file for a moment while another process still has it open.
function patient(run) {
  for (let left = 20; ; left--) {
    try { return run(); } catch (error) {
      if (!left || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

const look = file => { try { return patient(() => fs.lstatSync(file, { bigint: true })); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };

function folder(dir) {
  assert(typeof dir === 'string' && path.isAbsolute(dir), 'not an absolute folder');
  const base = path.resolve(dir);
  const checked = () => {
    const there = look(base);
    assert(!there || (there.isDirectory() && !there.isSymbolicLink()), `not a real folder: ${base}`);
    return !!there;
  };
  return {
    at: file => path.join(base, file),
    files: () => (checked() ? fs.readdirSync(base) : []),
    has: file => checked() && look(path.join(base, file)) !== null,
    make() { if (!checked()) { fs.mkdirSync(base, { recursive: true }); checked(); } },
  };
}

// The JSON text of a value that JSON gives back unchanged.
function textOf(value, what) {
  let text;
  try { text = JSON.stringify(value); } catch { /* a circle or a BigInt */ }
  assert(text !== undefined && isDeepStrictEqual(JSON.parse(text), value), `${what}: JSON cannot hold this unchanged`);
  assert(Buffer.byteLength(text) < LIMIT, `${what}: 1 MiB or more`);
  return text;
}

// A stop between the two steps of `create` leaves a second name of the record. It is taken away, or passed over if it is busy;
// any other second name is a foreign link. `plain` says that there is none.
function single(space, file) {
  let found = look(space.at(file));
  if (found?.nlink > 1n) {
    let left = 0n;
    for (const other of space.files()) if (other.endsWith('.tmp') && look(space.at(other))?.ino === found.ino) {
      try { patient(() => fs.rmSync(space.at(other), { force: true })); } catch { left += 1n; }
    }
    found = look(space.at(file));
    return found && { found, plain: found.nlink - left <= 1n };
  }
  return found && { found, plain: true };
}

function read(space, file, what) {
  const { found, plain } = (space.has(file) ? single(space, file) : null) ?? {};
  assert(found, `${what}: not there`);
  assert(found.isFile() && plain && found.size < LIMIT, `${what}: not a plain file of its own`);
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(patient(() => fs.readFileSync(space.at(file))));
    return { text, value: JSON.parse(text) };
  } catch (error) { throw new Error(`${what}: cannot be read (${error.message})`, { cause: error }); }
}

// The whole text, on the disk, under a name nobody reads.
function aside(space, text) {
  space.make();
  const tmp = space.at(`${randomUUID()}.tmp`);
  const fd = fs.openSync(tmp, 'wx', 0o600);
  try { fs.writeFileSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  return tmp;
}

// Gives the text its name only if nobody has it: the file system decides, also without a lock.
function create(space, file, text) {
  if (space.has(file)) return false;
  const tmp = aside(space, text);
  try { patient(() => fs.linkSync(tmp, space.at(file))); return true; } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally { try { patient(() => fs.rmSync(tmp, { force: true })); } catch { /* it stays, and nobody reads it: what is saved is saved */ } }
}

export function records(dir) {
  const space = folder(dir);
  const named = name => { assert(typeof name === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(name), `not a name for a record: ${name}`); return name; };
  const get = name => read(space, `r-${named(name)}.json`, name).value;
  return {
    save(name, value) {
      const text = textOf(value, named(name));
      const added = create(space, `r-${name}.json`, text);
      assert(isDeepStrictEqual(get(name), JSON.parse(text)), `${name}: already saved with other content`);
      return added;
    },
    has: name => space.has(`r-${named(name)}.json`),
    get,
    list: () => space.files().filter(file => /^r-[a-z0-9][a-z0-9-]{0,79}\.json$/.test(file)).map(file => file.slice(2, -5)).sort(),
    draft(name, value) {
      const tmp = aside(space, textOf(value, named(name)));
      try { patient(() => fs.renameSync(tmp, space.at(`r-${name}.draft`))); } finally { patient(() => fs.rmSync(tmp, { force: true })); }
    },
    drafted: name => (space.has(`r-${named(name)}.draft`) ? read(space, `r-${name}.draft`, name).value : null),
    drop(name) { if (space.has(`r-${named(name)}.draft`)) patient(() => fs.rmSync(space.at(`r-${name}.draft`), { force: true })); },
  };
}

// The place of a record is named after the one before it. So the file system allows only one successor.
export function chain(dir) {
  const space = folder(dir);
  const place = previous => (previous === null ? 'first.link' : `after-${previous}.link`);
  function link(previous) {
    const file = place(previous);
    if (!space.has(file)) return null;
    const { text, value } = read(space, file, file);
    assert(value?.previous === previous && Object.hasOwn(value, 'value'), `${file}: damaged`);
    return { digest: digest(text), previous, value: value.value };
  }
  function list() {
    const files = space.files().filter(file => file.endsWith('.link')); // before the walk: a new one may be added meanwhile
    const found = [];
    for (let next = link(null); next; next = link(next.digest)) found.push(next);
    const reached = new Set(found.map(entry => place(entry.previous)));
    for (const file of files) assert(reached.has(file), `${file}: damaged chain, the record before it has changed or is missing`);
    return found;
  }
  return {
    list,
    append({ previous, value }) {
      const text = textOf({ previous, value }, 'record of the chain');
      const known = list(); // also for the first record: a chain that lost its beginning gets no new one
      assert(previous === null || known.some(entry => entry.digest === previous), `unknown previous: ${previous}`);
      const added = create(space, place(previous), text);
      const saved = link(previous);
      assert(isDeepStrictEqual(saved.value, JSON.parse(text).value), `${previous ?? 'the beginning'} already has a successor: ${saved.digest}`);
      return { digest: saved.digest, added };
    },
  };
}
