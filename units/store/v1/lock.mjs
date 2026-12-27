// One writer at a time: a lock file `{pid, at}`, made only if it is not there.
// The lock of a dead process is removed, every other one counts as held. Taken from gardener/v2/lock.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const busy = file => new Error(`writer busy: ${file}`);

// Windows refuses a file for a moment while another process still has it open.
async function patient(run) {
  for (let left = 20; ; left--) {
    try { return run(); } catch (error) {
      if (!left || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await wait(5);
    }
  }
}

// Gives the file number of the new lock, or false if there is one already.
// The lock is written whole under a name of its own and then linked into place. So it never stands there empty or half:
// such a lock would count as held for ever, also the second one of a takeover, if its process died just then.
function take(file) {
  const own = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(own, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx', mode: 0o600 });
    const { ino } = fs.lstatSync(own, { bigint: true });
    try { fs.linkSync(own, file); } catch (error) { if (error.code === 'EEXIST') return false; throw error; }
    return ino;
  } finally { try { fs.rmSync(own, { force: true, maxRetries: 20, retryDelay: 5 }); } catch { /* it stays, and nobody reads it: an error here would hide that the lock is held */ } }
}

// Only one's own lock is given back: somebody may have cleared it meanwhile, and another process may hold a new one.
async function giveBack(file, mine) {
  await patient(() => {
    let there = null;
    try { there = fs.lstatSync(file, { bigint: true }).ino; } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (there === mine) fs.unlinkSync(file);
  });
}

// The text of the lock if its process is certainly gone; otherwise null.
function dead(file) {
  let written;
  try {
    written = fs.readFileSync(file, 'utf8');
    const { pid } = JSON.parse(written);
    if (!Number.isSafeInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return null;
  } catch (error) { return error.code === 'ESRCH' ? written : null; }
}

// Whoever removes a dead lock first holds a second lock for just that, and looks again under it.
// Without it, a slow second call would remove the new lock of the first one.
async function acquire(file) {
  const free = await patient(() => take(file));
  if (free) return free;
  const found = dead(file);
  if (found === null) throw busy(file);
  const second = `${file}.takeover`;
  const held = await acquire(second);
  try {
    if (dead(file) !== found) throw busy(file);
    await patient(() => fs.unlinkSync(file));
    const mine = await patient(() => take(file));
    if (!mine) throw busy(file);
    return mine;
  } finally { await giveBack(second, held); }
}

export async function alone(file, run) {
  assert(typeof file === 'string' && path.isAbsolute(file), 'not an absolute file');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mine = await acquire(file);
  try { return await run(); } finally { await giveBack(file, mine); }
}
