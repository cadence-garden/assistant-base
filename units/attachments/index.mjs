// Files a task points to: their digests, and whether they are still exactly those files.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const HEX = /^[0-9a-f]{64}$/;
const refuse = (name, why) => { throw new Error(`attachment ${typeof name === 'string' ? name : '(no path)'}: ${why}`); };

// The written form only; the disk is not asked. The block "request" has the same rule.
function checkPath(name) {
  if (typeof name !== 'string' || !name) refuse(name, 'path is not a text');
  if (/[\\\0]/.test(name) || /^[A-Za-z]:/.test(name)) refuse(name, 'not a relative path with /');
  if (name.split('/').some(part => ['', '.', '..'].includes(part))) refuse(name, 'empty, . or .. as a part');
  // On Windows a colon opens a hidden stream of a file, or the file itself under a second name.
  if (process.platform === 'win32' && name.includes(':')) refuse(name, 'colon in the path');
}

function checkRoot(root) {
  if (typeof root !== 'string' || !path.isAbsolute(root)) throw new Error('the project folder is not an absolute path');
  if (!fs.statSync(root).isDirectory()) throw new Error('the project folder is not a folder');
}

// One file. Every step below the root is looked at itself (lstat), never at the target of a link.
function read(root, name) {
  let fd;
  try {
    const parts = name.split('/');
    let at = root;
    let seen;
    for (const [i, part] of parts.entries()) {
      at = path.join(at, part);
      seen = fs.lstatSync(at, { bigint: true });
      if (seen.isSymbolicLink()) refuse(name, 'a link');
      if (i < parts.length - 1 ? !seen.isDirectory() : !seen.isFile()) refuse(name, 'not an ordinary file');
    }
    fd = fs.openSync(at, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    const opened = fs.fstatSync(fd, { bigint: true });
    if (opened.ino !== seen.ino || opened.dev !== seen.dev) refuse(name, 'exchanged while it was read');
    return { sha256: createHash('sha256').update(fs.readFileSync(fd)).digest('hex'), real: fs.realpathSync.native(at) };
  } catch (error) {
    // An error of the file system does not name the path as it was given.
    if (error.code) refuse(name, `cannot be read (${error.code})`);
    throw error;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// All digests in the order given. "real" is the true spelling: A.txt and a.txt are one file where the disk says so.
function digests(root, names) {
  checkRoot(root);
  for (const name of names) checkPath(name);
  const seen = new Set();
  return names.map(name => {
    const { sha256, real } = read(root, name);
    if (seen.has(real)) refuse(name, 'the same file twice');
    seen.add(real);
    return sha256;
  });
}

export function seal(root, paths) {
  if (!Array.isArray(paths)) throw new Error('a list of paths is expected');
  const names = [...paths];
  return digests(root, names).map((sha256, i) => ({ path: names[i], sha256 }));
}

export function check(root, list) {
  if (!Array.isArray(list)) throw new Error('a list of attachments is expected');
  const entries = [...list];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Object.keys(entry).sort().join() !== 'path,sha256') refuse(entry?.path, 'exactly path and sha256 expected');
    if (typeof entry.sha256 !== 'string' || !HEX.test(entry.sha256)) refuse(entry.path, 'sha256 is not 64 small hexadecimal characters');
  }
  digests(root, entries.map(entry => entry.path)).forEach((sha256, i) => {
    if (sha256 !== entries[i].sha256) refuse(entries[i].path, 'not the bytes that were sealed');
  });
  return list;
}
