'use strict';
// Hook config rules (.cadence/hooks/config.json), shared by the hooks and by the installing layer's
// owner-run CLI. Dependency-free.
//
// Waivers. A switch that turns a hook off, or a list entry that lets something through, is a
// waiver: it carries `expires` (YYYY-MM-DD, at most MAX_DAYS ahead when set) and `reason`. A
// waiver without them, or past its date, is ignored by the hooks and reported as a problem:
//   soleWriter.off        {expires, reason}
//   soleWriter.allow      [{pattern, expires, reason}]
//   ownerAskGate.off      {expires, reason}
//   ownerAskGate.ownerHeld [{pattern, expires, reason}]
// The writer is the session that runs in a writer folder (soleWriter.writerDirs: the host sets
// CLAUDE_PROJECT_DIR when the session starts and no tool call changes it, so a restart needs no
// re-pin) or a pinned session id (soleWriter.writerSessions). soleWriter.writerRoles is ignored
// and reported: a role comes from the session's own first prompt, so any session could claim it.
//
// Enforcement files. The hook config and records (.cadence/hooks/), the project's Claude settings
// (.claude/settings.json, .claude/settings.local.json), the user's Claude settings and the
// installed hook scripts govern the assistants; no assistant tool call may change them. The person
// changes them by approving a proposed change with one word in chat (owner-approval.cjs), or from
// their own terminal through the installing layer's CLI. The session transcripts, which carry the
// host's record of who typed a prompt, and the writer folders' instructions are protected too.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const MAX_DAYS = 90;
const WAIVERS = {
  'soleWriter.off': 'switch', 'soleWriter.allow': 'list',
  'ownerAskGate.off': 'switch', 'ownerAskGate.ownerHeld': 'list',
  // the tab guard: assistants never close the person's browser tabs or windows (config-guard)
  'tabGuard.off': 'switch',
  // runners that may start a model session: pattern = sha256 of the file that runs the claude CLI
  'claudeRunners.allow': 'list',
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY = 24 * 3600 * 1000;
const endOf = date => Date.parse(date + 'T23:59:59.999Z');

const get = (cfg, key) => key.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), cfg);

// Why a waiver entry is not in force, or null when it is.
function waiverProblem(entry, kind, now = new Date()) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return 'needs {' + (kind === 'list' ? 'pattern, ' : '') + 'expires, reason}';
  if (kind === 'list') {
    if (typeof entry.pattern !== 'string' || !entry.pattern) return 'no pattern';
    try { new RegExp(entry.pattern, 'i'); } catch { return 'invalid pattern'; }
  }
  if (typeof entry.reason !== 'string' || !entry.reason.trim()) return 'no reason';
  if (typeof entry.expires !== 'string' || !DATE.test(entry.expires) || Number.isNaN(endOf(entry.expires))) return 'no valid expires (YYYY-MM-DD)';
  if (endOf(entry.expires) < now.getTime()) return `expired on ${entry.expires}`;
  return null;
}

// Is the switch waiver at key (soleWriter.off, ownerAskGate.off) in force?
function switchOn(cfg, key, now = new Date()) {
  const v = get(cfg, key);
  return v !== undefined && v !== null && v !== false && !waiverProblem(v, 'switch', now);
}

// The regular expressions of the list waiver at key that are in force.
function patterns(cfg, key, now = new Date()) {
  const v = get(cfg, key);
  return (Array.isArray(v) ? v : []).filter(e => !waiverProblem(e, 'list', now)).map(e => new RegExp(e.pattern, 'i'));
}

// The guard on starting model sessions (config-guard) when the project says nothing about it. The owner of
// a garden sets claudeRunners.guard to "off" or "on" by hand in .cadence/hooks/config.json. It has no end
// date, and no change that an assistant can propose reaches it. Anything but these two words counts as "on".
const LAUNCH_GUARD_DEFAULT = 'on';
const launchGuard = cfg => get(cfg || {}, 'claudeRunners.guard');
const launchGuardOn = cfg => (launchGuard(cfg) === undefined ? LAUNCH_GUARD_DEFAULT : launchGuard(cfg)) !== 'off';

// Every waiver in force: [{key, pattern?, expires, reason}].
function activeWaivers(cfg, now = new Date()) {
  const out = [];
  if (!launchGuardOn(cfg)) out.push({key: 'claudeRunners.guard', expires: null, reason: 'the guard is off in this project: scripts and commands may start new model sessions'});
  for (const [key, kind] of Object.entries(WAIVERS)) {
    const v = get(cfg, key);
    if (kind === 'switch') { if (switchOn(cfg, key, now)) out.push({key, expires: v.expires, reason: v.reason}); continue; }
    for (const e of Array.isArray(v) ? v : []) if (!waiverProblem(e, 'list', now)) out.push({key, pattern: e.pattern, expires: e.expires, reason: e.reason});
  }
  return out;
}

// Config entries the hooks ignore, with why: [{key, problem}].
function configProblems(cfg, now = new Date()) {
  const out = [];
  for (const [key, kind] of Object.entries(WAIVERS)) {
    const v = get(cfg, key);
    if (v === undefined || v === null || v === false) continue;
    if (kind === 'switch') { const p = waiverProblem(v, 'switch', now); if (p) out.push({key, problem: `ignored: ${p}`}); continue; }
    if (!Array.isArray(v)) { out.push({key, problem: 'ignored: not a list'}); continue; }
    v.forEach((e, i) => { const p = waiverProblem(e, 'list', now); if (p) out.push({key: `${key}[${i}]`, problem: `ignored: ${p}`}); });
  }
  if (![undefined, 'on', 'off'].includes(launchGuard(cfg))) out.push({key: 'claudeRunners.guard', problem: 'ignored: "on" or "off"; the guard stays on'});
  const win = get(cfg, 'ownerApproval.windowHours');
  if (win !== undefined && !validWindow(win)) out.push({key: 'ownerApproval.windowHours', problem: `ignored: a whole number of hours from 1 to ${APPROVAL_WINDOW.max}; ${APPROVAL_WINDOW.default} is used`});
  const roles = get(cfg, 'soleWriter.writerRoles');
  if (Array.isArray(roles) && roles.length) out.push({key: 'soleWriter.writerRoles', problem: 'ignored: a role is declared by the session itself; pin the writer by session id (soleWriter.writerSessions)'});
  return out;
}

// ---- Changes, for the owner-run CLI. Each returns a new config; invalid input throws.
const clone = cfg => JSON.parse(JSON.stringify(cfg || {}));
const section = (cfg, key) => { const [s] = key.split('.'); cfg[s] = cfg[s] && typeof cfg[s] === 'object' ? cfg[s] : {}; return cfg[s]; };

function setWriter(cfg, {sessions = [], add = false, remove = [], clear = false} = {}) {
  const next = clone(cfg);
  const sw = section(next, 'soleWriter.writerSessions');
  let list = clear ? [] : Array.isArray(sw.writerSessions) ? sw.writerSessions.slice() : [];
  if (sessions.length) list = add ? [...new Set([...list, ...sessions])] : sessions.slice();
  list = list.filter(id => !remove.includes(id));
  for (const id of list) if (typeof id !== 'string' || !/^[\w-]{6,}$/.test(id)) throw new Error(`not a session id: ${id}`);
  sw.writerSessions = list;
  delete sw.writerRoles;
  return next;
}

// Writer folders, relative to the project (or absolute); never the project itself.
function setWriterDirs(cfg, {dirs = [], add = false, remove = [], clear = false} = {}) {
  const next = clone(cfg);
  const sw = section(next, 'soleWriter.writerDirs');
  let list = clear ? [] : Array.isArray(sw.writerDirs) ? sw.writerDirs.slice() : [];
  const n = d => String(d).replace(/\\/g, '/').replace(/\/+$/, '');
  if (dirs.length) list = add ? [...new Set([...list, ...dirs.map(n)])] : dirs.map(n);
  list = list.filter(d => !remove.map(n).includes(d));
  for (const d of list) if (!d || d === '.' || d === './' || /(^|\/)\.\.(\/|$)/.test(d)) throw new Error(`not a writer folder: ${d || '(empty)'} (a folder inside the project)`);
  sw.writerDirs = list;
  return next;
}
const writerDirs = (cfg, root) => ((cfg.soleWriter && Array.isArray(cfg.soleWriter.writerDirs)) ? cfg.soleWriter.writerDirs : []).map(d => path.resolve(root, String(d)));

// Plain settings the person may set: the delegate card lines and channel settings, the redirect
// target and governed MCP servers. Waivers, the writer pin and layer-registered keys have their own paths.
const SETTABLE = /^(rulesCard|parentChannel|ticketChannel)(\.\w+)?$|^soleWriter\.(channel|mcpServers)$|^ownerApproval\.windowHours$/;

// How long a proposed hook change waits for the person's word: ownerApproval.windowHours, a whole
// number of hours from 1 to 168 (a week); 24 when unset or invalid. A person may answer hours later:
// the change's code and the summary bound to it, not a short window, keep an approval from being misread.
const APPROVAL_WINDOW = {default: 24, max: 168};
const validWindow = v => Number.isInteger(v) && v >= 1 && v <= APPROVAL_WINDOW.max;
function approvalWindowHours(cfg) {
  const v = get(cfg || {}, 'ownerApproval.windowHours');
  return validWindow(v) ? v : APPROVAL_WINDOW.default;
}

function setKey(cfg, key, value) {
  if (!SETTABLE.test(key)) throw new Error(`${key} is not a plain setting; settable: rulesCard[.x], parentChannel[.x], ticketChannel[.x], soleWriter.channel, soleWriter.mcpServers, ownerApproval.windowHours (waivers and the writer have their own subcommands)`);
  if (key === 'ownerApproval.windowHours' && value !== undefined && !validWindow(value)) throw new Error(`ownerApproval.windowHours is a whole number of hours from 1 to ${APPROVAL_WINDOW.max}`);
  const next = clone(cfg);
  const parts = key.split('.');
  if (parts.length === 1) { if (value === undefined) delete next[key]; else next[key] = value; return next; }
  const s = section(next, key);
  if (value === undefined) delete s[parts[1]]; else s[parts[1]] = value;
  return next;
}

function addWaiver(cfg, key, {pattern, expires, reason} = {}, now = new Date()) {
  const kind = WAIVERS[key];
  if (!kind) throw new Error(`no waiver ${key}; waivers: ${Object.keys(WAIVERS).join(', ')}`);
  const entry = kind === 'list' ? {pattern, expires, reason} : {expires, reason};
  const problem = waiverProblem(entry, kind, now);
  if (problem) throw new Error(`${key}: ${problem}`);
  if (endOf(expires) - now.getTime() > MAX_DAYS * DAY) throw new Error(`${key}: expires more than ${MAX_DAYS} days ahead`);
  const next = clone(cfg);
  const s = section(next, key);
  const leaf = key.split('.')[1];
  if (kind === 'switch') s[leaf] = entry;
  else s[leaf] = [...(Array.isArray(s[leaf]) ? s[leaf] : []).filter(e => !(e && e.pattern === pattern)), entry];
  return next;
}

function removeWaiver(cfg, key, {pattern} = {}) {
  const kind = WAIVERS[key];
  if (!kind) throw new Error(`no waiver ${key}`);
  const next = clone(cfg);
  const s = section(next, key);
  const leaf = key.split('.')[1];
  if (kind === 'switch' || pattern === undefined) delete s[leaf];
  else s[leaf] = (Array.isArray(s[leaf]) ? s[leaf] : []).filter(e => !(e && (e === pattern || e.pattern === pattern)));
  return next;
}

// ---- Proposed changes: one shape for the CLI, the approval and the log.
//   {op: 'writer', sessions, add, remove, clear}       {op: 'writer-dirs', dirs, add, remove, clear}
//   {op: 'waiver-add', key, pattern, expires, reason}  {op: 'waiver-remove', key, pattern}
//   {op: 'set', key, value}                            {op: 'unset', key}
// The fields each change takes. A change is checked strictly before it applies: an unknown field,
// a wrong type or a change that names nothing to do is refused, never read as "clear".
const FIELDS = {
  writer: ['sessions', 'add', 'remove', 'clear'], 'writer-dirs': ['dirs', 'add', 'remove', 'clear'],
  'waiver-add': ['key', 'pattern', 'expires', 'reason'], 'waiver-remove': ['key', 'pattern'],
  set: ['key', 'value'], unset: ['key'],
};
function checkChange(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error('a change is an object with an op');
  const allowed = FIELDS[c.op];
  if (!allowed) throw new Error(`unknown change ${JSON.stringify(c.op)}`);
  const extra = Object.keys(c).filter(k => k !== 'op' && !allowed.includes(k));
  if (extra.length) throw new Error(`change ${c.op}: unknown field ${extra.join(', ')} (takes ${allowed.join(', ')})`);
  const strings = k => { if (c[k] !== undefined && !(Array.isArray(c[k]) && c[k].every(x => typeof x === 'string' && x.trim()))) throw new Error(`change ${c.op}: ${k} is a list of non-empty strings`); return (c[k] || []).length; };
  const flag = k => { if (c[k] !== undefined && typeof c[k] !== 'boolean') throw new Error(`change ${c.op}: ${k} is true or false`); return c[k] === true; };
  if (c.op === 'writer' || c.op === 'writer-dirs') {
    const what = c.op === 'writer' ? 'sessions' : 'dirs';
    const named = strings(what), removed = strings('remove'), add = flag('add'), clear = flag('clear');
    if (!named && !removed && !clear) throw new Error(`change ${c.op}: names no ${what}, remove or clear; nothing to do`);
    if (add && !named) throw new Error(`change ${c.op}: add needs ${what}`);
    if (add && clear) throw new Error(`change ${c.op}: add and clear together`);
    return;
  }
  if (typeof c.key !== 'string' || !c.key.trim()) throw new Error(`change ${c.op}: needs a key`);
  for (const k of ['pattern', 'expires', 'reason']) if (c[k] !== undefined && typeof c[k] !== 'string') throw new Error(`change ${c.op}: ${k} is text`);
  if (c.op === 'set' && c.value === undefined) throw new Error('change set: needs a value (use unset to remove a key)');
}

// What the person must know before approving: a writer that loses write access, a check turned
// off or let through. '' when the change takes nothing away.
function changeWarnings(before, after, c) {
  const out = [];
  const lost = (key, what) => {
    const a = get(before, key), b = get(after, key);
    const gone = (Array.isArray(a) ? a : []).filter(x => !(Array.isArray(b) ? b : []).includes(x));
    if (gone.length) out.push(`${what(gone)} loses write access${(Array.isArray(b) ? b : []).length ? '' : '; no writer of this kind remains'}`);
  };
  lost('soleWriter.writerSessions', g => `writer session ${list(g)}`);
  lost('soleWriter.writerDirs', g => `the session started in ${list(g)}`);
  if (c.op === 'waiver-add' && WAIVERS[c.key] === 'switch') out.push(`turns the ${c.key.split('.')[0]} check off until ${c.expires}`);
  if (c.op === 'waiver-add' && WAIVERS[c.key] === 'list') out.push(c.key === 'claudeRunners.allow' ? 'this file may start new model sessions' : `lets matching calls through the ${c.key.split('.')[0]} check until ${c.expires}`);
  return out.length ? `(WARNING: ${out.join('; ')})` : '';
}

function applyChange(cfg, c, now = new Date()) {
  checkChange(c);
  switch (c && c.op) {
    case 'writer': return setWriter(cfg, {sessions: c.sessions || [], add: !!c.add, remove: c.remove || [], clear: !!c.clear});
    case 'writer-dirs': return setWriterDirs(cfg, {dirs: c.dirs || [], add: !!c.add, remove: c.remove || [], clear: !!c.clear});
    case 'waiver-add': return addWaiver(cfg, c.key, {pattern: c.pattern, expires: c.expires, reason: c.reason}, now);
    case 'waiver-remove': return removeWaiver(cfg, c.key, {pattern: c.pattern});
    case 'set': return setKey(cfg, c.key, c.value);
    case 'unset': return setKey(cfg, c.key, undefined);
    default: throw new Error(`unknown change ${JSON.stringify(c && c.op)}`);
  }
}
const list = a => (a || []).join(', ');
// One plain line the person reads before approving; the approval is bound to it.
function describe(c) {
  switch (c.op) {
    case 'writer': return c.clear && !(c.sessions || []).length ? 'clear the pinned writer sessions'
      : [(c.sessions || []).length ? `${c.add ? 'add' : 'pin'} writer session ${list(c.sessions)}` : '', (c.remove || []).length ? `remove writer session ${list(c.remove)}` : ''].filter(Boolean).join('; ');
    case 'writer-dirs': return c.clear && !(c.dirs || []).length ? 'clear the writer folders'
      : [(c.dirs || []).length ? `${c.add ? 'add' : 'set'} writer folder ${list(c.dirs)}` : '', (c.remove || []).length ? `remove writer folder ${list(c.remove)}` : ''].filter(Boolean).join('; ');
    case 'waiver-add': return `waiver ${c.key}${c.pattern ? ' for ' + c.pattern : ''} until ${c.expires} (reason: ${c.reason})`;
    case 'waiver-remove': return `remove waiver ${c.key}${c.pattern ? ' for ' + c.pattern : ''}`;
    case 'set': return `set ${c.key} to ${JSON.stringify(c.value)}`;
    case 'unset': return `unset ${c.key}`;
    default: return JSON.stringify(c);
  }
}

// ---- Enforcement files.
const HOOKS_DIR = __dirname;
const norm = p => { const r = path.resolve(p); return process.platform === 'win32' ? r.toLowerCase() : r; };
// Windows opens the same file through other spellings: a \\?\ prefix, a data stream (name::$DATA), a
// trailing dot or space.
const usual = p => process.platform !== 'win32' ? String(p) : String(p).replace(/^[\\/]{2}[?.][\\/](?=[a-zA-Z]:)/, '')
  .replace(/^([a-zA-Z]:)?([^]*)$/, (m, drive, rest) => (drive || '') + rest.replace(/:[^\\/]*/g, '').replace(/([^\\/. ])[. ]+(?=[\\/]|$)/g, '$1'));
// Where a path really leads: links and short (8.3) names resolved as far as the path exists. A network
// path is not looked up.
const led = new Map(), guarded = new Map(); // forgotten before each decision (forgetPaths)
function real(p) {
  const full = path.resolve(p);
  if (/^[\\/]{2}/.test(full)) return full;
  const tail = [];
  for (let d = full; ; d = path.dirname(d)) {
    if (!led.has(d)) { let r = null; try { r = fs.realpathSync.native(d); } catch { /* not there */ } led.set(d, r); }
    if (led.get(d)) return path.join(led.get(d), ...tail);
    if (path.dirname(d) === d) return full;
    tail.unshift(path.basename(d));
  }
}
const isLink = p => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const under = (c, p) => c === p || c.startsWith(p.endsWith(path.sep) ? p : p + path.sep); // both normalised
const inside = (child, parent) => under(norm(child), norm(parent));

// [{path, dir, label}] for a project root and its config (for the writer folders).
const TRANSCRIPTS = 'the session transcripts';
const WRITER_TOOLS = "the writer folder's tools";
// Protected from writes only: handing one of them to a program (to read or run it) is not a change.
const WRITE_ONLY = new Set([TRANSCRIPTS, WRITER_TOOLS]);
function protectedPaths(root, env = process.env, cfg = {}) {
  const home = env.CADENCE_HOME_DIR || os.homedir();
  const writer = writerDirs(cfg || {}, root).flatMap(d => [
    {path: path.join(d, 'CLAUDE.md'), dir: false, label: "the writer folder's instructions"},
    {path: path.join(d, 'CLAUDE.local.md'), dir: false, label: "the writer folder's instructions"},
    {path: path.join(d, 'AGENTS.md'), dir: false, label: "the writer folder's instructions"},
    {path: path.join(d, '.claude'), dir: true, label: "the writer folder's Claude settings"},
    // The writer's tooling (such as its write-trail tool): the trail is the record that only the
    // writer wrote outward. Running a tool there is not a write.
    {path: path.join(d, 'tools'), dir: true, label: WRITER_TOOLS},
  ]);
  return [
    ...writer,
    // Each project's memory folder is the assistants' own notes, not the host's record.
    {path: path.join(home, '.claude', 'projects'), dir: true, label: TRANSCRIPTS, except: rel => /^[^\\/]+[\\/]memory(?:[\\/]|$)/i.test(rel)},
    {path: path.join(root, '.cadence', 'hooks'), dir: true, label: '.cadence/hooks/'},
    {path: path.join(root, '.claude', 'settings.json'), dir: false, label: '.claude/settings.json'},
    {path: path.join(root, '.claude', 'settings.local.json'), dir: false, label: '.claude/settings.local.json'},
    {path: path.join(home, '.claude', 'settings.json'), dir: false, label: 'the user Claude settings'},
    {path: HOOKS_DIR, dir: true, label: 'the installed hook scripts'},
  ];
}

// The protected paths, each with its normalised forms: as named, and where it really leads.
function guardedPaths(root, env = process.env, cfg = {}) {
  const key = JSON.stringify([root, env.CADENCE_HOME_DIR || '', writerDirs(cfg || {}, root)]);
  if (!guarded.has(key)) guarded.set(key, protectedPaths(root, env, cfg).map(p => { const there = real(p.path); return {...p, there, named: norm(p.path), leads: norm(there)}; }));
  return guarded.get(key);
}

// The label of the protected path that target touches, or null. Destructive changes (delete,
// move) also count when target contains a protected path.
function protectedLabel(target, root, {destructive = false, contents = false, env = process.env, cfg = {}} = {}) {
  if (!target) return null;
  const named = path.resolve(usual(target)), leads = real(named);
  // Removing a link leaves what it points to: for the folders above a protected path the link counts as
  // itself, unless the call means its contents. Anything else counts under its real name, also when it was named by a short (8.3) name.
  const own = destructive ? norm(!contents && isLink(named) ? path.join(real(path.dirname(named)), path.basename(named)) : leads) : '';
  const n = norm(named), l = norm(leads);
  for (const p of guardedPaths(root, env, cfg)) {
    if (under(n, p.named) && !(p.except && p.except(path.relative(p.path, named)))) return p.label;
    if (under(l, p.leads) && !(p.except && p.except(path.relative(p.there, leads)))) return p.label;
    if (destructive && (under(p.named, n) || under(p.leads, own))) return p.label;
  }
  return null;
}

module.exports = {APPROVAL_WINDOW, approvalWindowHours, FIELDS, checkChange, changeWarnings, MAX_DAYS, WAIVERS, SETTABLE, setKey, waiverProblem, switchOn, patterns, activeWaivers, launchGuardOn, configProblems, setWriter, setWriterDirs, writerDirs, addWaiver, removeWaiver, applyChange, describe, protectedPaths, real, guardedPaths, protectedLabel, forgetPaths: () => { led.clear(); guarded.clear(); }, inside, HOOKS_DIR, TRANSCRIPTS, WRITE_ONLY};
