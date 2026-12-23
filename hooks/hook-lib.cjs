'use strict';
// Shared runtime for the communication-contract hooks (Claude Code hook protocol). Dependency-free.
// Redirect, don't wall: a hook tells the model the correct route and never drops work. Every hook
// fails open on its own error and logs it. Each firing is one line in
// <project>/.cadence/hooks/events.jsonl: time, hook, session, decision, reason.
//
// Delegate detection, in order:
//   1. the session's recorded state (.cadence/hooks/sessions/<session>.json), written when the marker
//      is first seen, so sessions without a stored transcript stay recognised;
//   2. the marker line `Cadence delegate: role=<role> parent=<id>` opening the session's first prompt
//      (optionally followed by ` operation=<id>`; after host wrappers: <system-reminder> blocks, then a "Background ... Task:" or "Task (...)" header).
//      Behind such a header, which only a chat that another chat started has, a brief that opens with
//      `Cadence delegate:` in other words is a delegate too: role `delegate`, no named parent;
//   3. the environment: CADENCE_DELEGATE=1 (role from CADENCE_ROLE, parent from CADENCE_PARENT).
// A session with none of these is the top assistant, whose parent is the person.
const fs = require('node:fs');
const path = require('node:path');

// A placeholder that nobody filled in (`role=<role>`) is no value.
const MARKER = /^Cadence delegate: role=([^\s<>]+) parent=([^\s<>]+)(?=\s|$)(?: operation=([^\s<>]+)(?=\s|$))?/;
const PREAMBLE = /^(?:Background \(from the session that started this one\):[\s\S]*?\nTask:|Task \(from the session that started this one\):)[ \t]*\r?\n/;
const truthy = v => typeof v === 'string' && /^(1|true|yes)$/i.test(v.trim());

// The project whose .cadence/hooks/ governs this session. A session that runs in a folder of the
// project (the sole writer's folder) has the hooks registered there with `--garden <project>`.
function projectRoot(env = process.env, argv = process.argv) {
  const i = argv.indexOf('--garden');
  if (i >= 0 && argv[i + 1]) return require('node:path').resolve(env.CLAUDE_PROJECT_DIR || process.cwd(), argv[i + 1]);
  return env.CLAUDE_PROJECT_DIR || process.cwd();
}
const hooksDir = (env = process.env) => path.join(projectRoot(env), '.cadence', 'hooks');

// The hook config as an object; {} when there is none. A file that exists and cannot be read is never
// an empty config: it throws. Windows PowerShell saves UTF-8 with a byte order mark, or UTF-16: both are
// read. A file that another process is writing just now is read again a moment later.
function readConfig(file) {
  for (let k = 0; ; k++) {
    try {
      const b = fs.readFileSync(file);
      const text = b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b[0] === 0xfe && b[1] === 0xff ? Buffer.from(b.subarray(0, b.length & ~1)).swap16().toString('utf16le') : b.toString('utf8');
      const cfg = JSON.parse(text.replace(/^\uFEFF/, ''));
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('it is not a JSON object');
      return cfg;
    } catch (e) {
      if (e.code === 'ENOENT') return {};
      if (k === 2) throw new Error(`the hook config ${file} cannot be read (${e.code || e.message.replace(/["'`].*$/s, '').trim() || 'not JSON'})`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
// Written beside it and then put in its place, so that no reader and no crash meets half a file.
function writeConfig(file, cfg) {
  const text = JSON.stringify(cfg, null, 2) + '\n', tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  try { fs.renameSync(tmp, file); } catch { fs.writeFileSync(file, text); fs.rmSync(tmp, {force: true}); } // Windows: held open
}

// For the hooks: a damaged config gives the defaults, with the reason under DAMAGED, for a hook whose
// protection depends on what the file says (sole-writer).
const DAMAGED = Symbol('damaged');
function config(env = process.env) {
  try { return readConfig(path.join(hooksDir(env), 'config.json')); } catch (e) { return {[DAMAGED]: e.message}; }
}

function log(hook, input, decision, reason, extra = {}, env = process.env) {
  try {
    fs.mkdirSync(hooksDir(env), {recursive: true});
    const line = {time: new Date().toISOString(), hook, session: (input && input.session_id) || null, decision, reason, ...extra};
    fs.appendFileSync(path.join(hooksDir(env), 'events.jsonl'), JSON.stringify(line) + '\n');
  } catch { /* logging never breaks a session */ }
}

function stripWrappers(text) {
  const t = String(text || '').replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, '').trimStart();
  const m = PREAMBLE.exec(t);
  return {started: Boolean(m), text: m ? t.slice(m[0].length).trimStart() : t};
}

function markerOf(text) {
  const brief = stripWrappers(text), m = MARKER.exec(brief.text);
  if (m) return {role: m[1], parent: m[2], ...(m[3] ? {operation: m[3]} : {})};
  return brief.started && brief.text.startsWith('Cadence delegate:') ? {role: 'delegate', parent: null} : null;
}

const textOf = content => typeof content === 'string' ? content
  : Array.isArray(content) ? (content.find(b => b && b.type === 'text' && typeof b.text === 'string') || {}).text : undefined;

// First prompt of a transcript: the first user entry with text that is neither host metadata nor a
// message from another session. Reads in chunks, at most 4 MiB.
function firstPrompt(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath || !fs.existsSync(transcriptPath)) return undefined;
  const fd = fs.openSync(transcriptPath, 'r');
  try {
    const chunk = Buffer.alloc(256 * 1024);
    const dec = new (require('node:string_decoder').StringDecoder)('utf8');
    let pos = 0, rest = '';
    while (pos < 4 * 1024 * 1024) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, pos);
      if (n === 0) break;
      pos += n;
      const lines = (rest + dec.write(chunk.subarray(0, n))).split('\n');
      rest = lines.pop();
      for (const line of lines) {
        if (!line.startsWith('{')) continue;
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.type !== 'user' || o.isMeta || (o.origin && o.origin.kind === 'peer') || !o.message) continue;
        const t = textOf(o.message.content);
        if (t) return t;
      }
    }
  } finally { fs.closeSync(fd); }
  return undefined;
}

const statePath = (session, env) => path.join(hooksDir(env), 'sessions', `${String(session).replace(/[^\w-]/g, '_')}.json`);
function remember(input, d, env) {
  if (!input.session_id) return;
  try { fs.mkdirSync(path.dirname(statePath(input.session_id, env)), {recursive: true}); fs.writeFileSync(statePath(input.session_id, env), JSON.stringify(d)); } catch { /* best effort */ }
}

// {role, parent, operation?, source} for a delegate session, or null for the top assistant.
function delegateOf(input, env = process.env) {
  if (input.session_id) {
    try { const s = JSON.parse(fs.readFileSync(statePath(input.session_id, env), 'utf8')); if (s && s.role) return s; } catch { /* none */ }
  }
  let found = null;
  const fp = firstPrompt(input.transcript_path);
  if (fp !== undefined) found = markerOf(fp);
  else if (input.hook_event_name === 'UserPromptSubmit') found = markerOf(input.prompt);
  if (found) { const d = {...found, source: 'marker'}; remember(input, d, env); return d; }
  if (truthy(env.CADENCE_DELEGATE)) return {role: env.CADENCE_ROLE || 'delegate', parent: env.CADENCE_PARENT || null, source: 'env'};
  return null;
}

const parentName = d => d.parent ? `your parent ${d.parent}` : 'your parent assistant';
const emit = obj => process.stdout.write(JSON.stringify(obj));
const deny = reason => emit({hookSpecificOutput: {hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason}});
const addContext = (event, text) => emit({hookSpecificOutput: {hookEventName: event, additionalContext: text}});

function readInput() {
  try { return JSON.parse(fs.readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

// Hook runs of this session that the host cancelled at their time limit since the last look, from its
// transcript. Such a run checked nothing and could log nothing itself.
function timeouts(input) {
  if (!input.session_id || !input.transcript_path) return [];
  const seen = path.join(hooksDir(), 'sessions', `${String(input.session_id).replace(/[^\w-]/g, '_')}.timeouts`);
  let fd;
  try { fd = fs.openSync(input.transcript_path, 'r'); } catch { return []; }
  let text, end;
  try {
    const size = fs.fstatSync(fd).size;
    let from = 0; try { from = Number(fs.readFileSync(seen, 'utf8')) || 0; } catch { /* first look */ }
    const start = Math.max(from <= size ? from : 0, size - 4 * 1024 * 1024);
    const buf = Buffer.alloc(size - start);
    const n = fs.readSync(fd, buf, 0, buf.length, start);
    const whole = buf.subarray(0, n).lastIndexOf(10) + 1; // an unfinished last line waits for the next look
    text = buf.toString('utf8', 0, whole);
    end = start + whole;
  } finally { fs.closeSync(fd); }
  fs.mkdirSync(path.dirname(seen), {recursive: true});
  fs.writeFileSync(seen, String(end));
  const out = [];
  for (const l of text.split('\n')) {
    if (!l.includes('"hook_cancelled"')) continue;
    let e; try { e = JSON.parse(l); } catch { continue; }
    const a = e.type === 'attachment' && e.attachment;
    if (a && a.type === 'hook_cancelled' && a.timedOut) out.push({name: String(a.hookName || a.hookEvent), command: String(a.command || ''), ms: a.durationMs, at: e.timestamp || null});
  }
  return out;
}
function logTimeouts(hook, input) {
  try { for (const t of timeouts(input)) log(hook, input, 'timed-out', `${t.name}: ${t.ms} ms, the check did not run`, {at: t.at, command: t.command}); } catch (e) { log(hook, input, 'error-open', `timeouts: ${e.message}`); }
}

// Run a hook body; on its own error allow (no output), log, exit 0. `failed` runs after such an error.
function run(hook, fn, failed) {
  const input = readInput();
  try {
    if (process.env.CADENCE_HOOK_FORCE_ERROR === hook) throw new Error('forced test error');
    fn(input);
  } catch (e) { log(hook, input, 'error-open', String((e && e.message) || e)); try { if (failed) failed(input); } catch { /* logged above */ } }
  process.exitCode = 0;
}

module.exports = {MARKER, projectRoot, config, readConfig, writeConfig, DAMAGED, log, stripWrappers, markerOf, firstPrompt, delegateOf, parentName, deny, addContext, run, textOf, hooksDir, logTimeouts, statePath};
