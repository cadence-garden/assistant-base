#!/usr/bin/env node
'use strict';
// Hook - Role return (Stop). A delegate whose rules card named the command that loads its role is sent back
// once when it ends without having run it, or without every part of the answer that holds steps of its
// task. Nothing is lost: it keeps its work and corrects its answer.
// - The card's command is recorded when the card is given (rules-card calls `remember`): only before the
//   session's first reply, and only when the recorder was registered by then. A session that is older than
//   this hook or than the person's agreement to it has no command on record and is never sent back.
// - Whether the role was loaded: a command ran, and the delegate was shown an answer with "ok": true and
//   this role, as whole JSON. role-record.cjs notes it when the command has run. Where it noted no load,
//   the host's transcript is read, if there is one: a resumed session keeps its history there.
// - Nobody demands a command again that was declined: that delegate ends. When the declined call held other
//   commands too, it says nothing about this one, and counts as if it had not been made.
// - Every doubt lets the delegate end: role not certainly installed, a recorder that failed, a damaged
//   transcript, an error.
// - The first end of a turn decides for the whole session. The decision is written before the delegate is
//   sent back; without it nobody is sent back, so it cannot happen twice.
// Files beside the session state, apart from it because several hooks write that state at once:
//   <session>.role (the command, and the decision), .role-notes (what the recorder saw, one line each) and
//   .role-run-<call> (a command that stood alone and has no result yet, or a recorder that has not finished).
const fs = require('node:fs');
const path = require('node:path');
const {StringDecoder} = require('node:string_decoder');
const {run, log, config, delegateOf, statePath, projectRoot} = require('./hook-lib.cjs');
const HOOK = 'role-return';

const file = (session, kind) => statePath(session).replace(/json$/, kind);
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } };
const readRecord = session => JSON.parse(read(file(session, 'role')));
const writeRecord = (session, r) => { fs.mkdirSync(path.dirname(file(session, 'role')), {recursive: true}); fs.writeFileSync(file(session, 'role'), JSON.stringify(r)); };
const marks = session => { const f = file(session, 'role-run-'); return fs.readdirSync(path.dirname(f)).filter(n => n.startsWith(path.basename(f))).map(n => path.join(path.dirname(f), n)); };

// The entries of a transcript, one by one; `null` for a line that cannot be read.
function* entries(transcript) {
  const fd = fs.openSync(transcript, 'r');
  try {
    const chunk = Buffer.alloc(1024 * 1024), dec = new StringDecoder('utf8');
    let rest = '';
    for (let n; (n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0;) {
      const lines = (rest + dec.write(chunk.subarray(0, n))).split('\n');
      rest = lines.pop();
      for (const l of lines) if (l.trim()) yield parse(l);
    }
    if (rest.trim()) yield parse(rest);
  } finally { fs.closeSync(fd); }
}
const parse = text => { try { const v = JSON.parse(text); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const blocks = e => e.message && Array.isArray(e.message.content) ? e.message.content.filter(b => b && typeof b === 'object') : [];

// The project's settings name the recorder: the person agreed to it.
function registered() {
  try { return fs.readFileSync(path.join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), '.claude', 'settings.json'), 'utf8').includes('role-record.cjs'); } catch { return false; }
}

// Called by the rules card when it has named a command. The card of the first prompt may name more than the
// one at the start of the session (the operation), so it counts as long as nothing was decided. A session
// that got its card before the person agreed is marked, so that a later card does not count either.
function remember(input, role, command, where) {
  if (!input.session_id) return;
  const before = readRecord(input.session_id);
  if (before && (before.settled || !before.command)) return;
  const now = registered() ? {role, command, ...(where ? {where} : {})} : {role};
  if (JSON.stringify(before) === JSON.stringify(now)) return;
  if (input.transcript_path && fs.existsSync(input.transcript_path)) for (const e of entries(input.transcript_path)) if (e && e.type === 'assistant') return;
  writeRecord(input.session_id, now);
}

// What a command asks for: 'role' for the first answer, '<n> <id>' for a further part; [] for anything else.
const parts = command => [...command.matchAll(/--from[\s=]+(\d+)\s+--of[\s=]+([0-9a-f]+)/g)].map(m => `${m[1]} ${m[2]}`);
const JOINED = /&&?|\|\|?|;|\n/;
const wants = (command, role) => command.replace(/\d*>&\d/g, '').split(JOINED).filter(c => new RegExp(`\\srole\\s+["']?${escaped(role)}(?![\\w.-])`).test(c) && !/\s--text\b/.test(c)).map(c => parts(c)[0] || 'role');
// The same for a call that held only this command, with or without a `cd <folder> &&` before it; else null.
function alone(command, role) {
  const own = command.trim().replace(/^cd\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*&&\s*/, '').replace(/^&\s+/, '').replace(/\d*>&\d/g, '');
  return JOINED.test(own) || /\$\(|`/.test(own) ? null : wants(own, role)[0] || null;
}

// The part that an answer requires next, as a command; null when it requires nothing. The first answer and
// every further part give this one form only when steps of the task are still missing. It is text out of an answer, so it is never
// repeated as it stands: only these plain options are taken from it and added to the command of the card.
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ID = '[a-z0-9][a-z0-9.-]*';
function required(last, command, role) {
  const asks = `\\srole\\s${escaped(role)}`;
  const options = typeof last === 'string' && new RegExp(`^Before anything else, run: .*${asks}((?: --operation ${ID})?(?: --contexts ${ID}(?:,${ID})*)? --from (\\d+) --of ([0-9a-f]+))$`).exec(last);
  const own = options && new RegExp(`^.*?${asks}(?=\\s|$)`).exec(command);
  return own ? {command: own[0] + options[1], part: `${options[2]} ${options[3]}`} : null;
}

// What the answer of one command shows, as notes in their order: {loaded, required}, {refused} or
// {part, required}.
// Only whole JSON counts, on a line or over several lines.
function judge(text, ran, role, command) {
  const notes = [], named = parts(ran);
  const answers = text.split('\n').map(l => l.slice(Math.max(0, l.indexOf('{'))).trim()).filter(l => l.startsWith('{')).map(parse).filter(Boolean);
  const whole = answers.length ? null : parse(text.slice(Math.max(0, text.indexOf('{')), text.lastIndexOf('}') + 1));
  for (const a of whole ? [whole] : answers) {
    const own = a.role === role || (a.role && a.role.id === role);
    if (a.ok === true && own) notes.push({loaded: true, required: required(a.last, command, role)});
    else if (a.ok === true && a.role === undefined && named.length) { const next = required(a.last, command, role); notes.push({part: named.shift(), ...(next && {required: next})}); }
    else if (a.ok === false && (own || a.error === `Unknown role: ${role}`)) notes.push({refused: true});
  }
  return notes;
}

// What the transcript shows, as the same notes; `declined`: what was asked for alone and has no result, and
// did not run later; `damaged` when a line cannot be read.
function history(transcript, role, command) {
  const commands = new Map(), notes = [], declined = new Map(); // what was asked for -> the last call for it
  let damaged = false;
  if (transcript && fs.existsSync(transcript)) for (const e of entries(transcript)) {
    if (!e) { damaged = true; continue; }
    if (e.isSidechain) continue;
    if (e.type === 'assistant') {
      for (const b of blocks(e)) if (b.type === 'tool_use' && b.input && typeof b.input.command === 'string') {
        commands.set(b.id, b.input.command);
        const one = alone(b.input.command, role);
        if (one) declined.set(b.id, one);
      }
    } else if (e.type === 'user') {
      for (const b of blocks(e)) {
        if (b.type !== 'tool_result' || !commands.has(b.tool_use_id)) continue;
        // What the delegate saw: the host shows only the beginning of a very long output.
        const shown = typeof b.content === 'string' ? b.content : Array.isArray(b.content) ? b.content.map(x => (x && x.text) || '').join('\n') : '';
        if (/^<tool_use_error>/.test(shown)) declined.delete(b.tool_use_id); // not a valid call: nobody declined it
        if (b.is_error && !/^(Error: )?Exit code \d/.test(shown)) continue; // it did not run
        const ran = wants(commands.get(b.tool_use_id), role);
        for (const [id, one] of declined) if (ran.includes(one)) declined.delete(id);
        notes.push(...judge(shown, commands.get(b.tool_use_id), role, command));
      }
    }
  }
  return {notes, damaged, declined: [...declined.values()]};
}

// The required part that was not read: from the first answer on, each part that was read may require the next
// one. Only a later part of the same answer counts, so this always comes to an end.
function unread(first, notes) {
  let open = first.required;
  for (let read; open && (read = notes.filter(n => n.part === open.part).at(-1));) {
    const [at, of] = open.part.split(' '), [next, same] = read.required ? read.required.part.split(' ') : [];
    open = same === of && Number(next) > Number(at) ? read.required : null;
  }
  return open;
}

// `part`: the role was loaded, so only a part can be missing.
// {state: 'loaded' | 'part' (with the missing command) | 'never' | 'refused' | 'declined' | 'damaged' | 'failed'}
function looked(input, role, command) {
  let notes = (read(file(input.session_id, 'role-notes')) || '').split('\n').filter(Boolean).map(l => JSON.parse(l)), damaged = false;
  const left = marks(input.session_id).map(f => parse(read(f) || '') || {}), declined = left.map(m => m.alone).filter(Boolean);
  if (!notes.some(n => n.loaded)) { const h = history(input.transcript_path, role, command); notes = [...notes, ...h.notes]; damaged = h.damaged; declined.push(...h.declined); }
  const first = notes.filter(n => n.loaded).at(-1), open = first && unread(first, notes); // the newest first answer counts
  if (first && !open) return {state: 'loaded'};
  if (!first && notes.some(n => n.refused)) return {state: 'refused'};
  const part = Boolean(first);
  if (damaged) return {state: 'damaged', part};
  if (left.some(m => !m.alone)) return {state: 'failed', part};
  if (declined.includes(first ? open.part : 'role')) return {state: 'declined', part};
  return first ? {state: 'part', part, command: open.command} : {state: 'never', part};
}

const END = 'What you have done stays: do not repeat a write, a message or any other effect. Then check your answer against these texts, correct it, and give your whole answer again. If this command was denied to you, do not run it again: say so in your answer. If you already sent a Callback and your answer changes, send the corrected one once and say that it replaces the first. If you stopped for a good reason, such as an open question or a missing access, and nothing changes, give the same answer again.';
const NEXT = 'If an answer says "Before anything else, run: ...", run that command too, and go on like this until no answer says it: you are not sent back a second time.';
const runThis = (command, where) => `Run this now, alone${where ? `, in ${where}` : ''}: \`${command}\``;
const message = r => `You are ending without having loaded your role. ${runThis(r.command, r.where)}, and then every command that its answer tells you to run. ${NEXT} They only print texts; loading your role is part of a test as well. ${END}`;
const partMessage = (r, command) => `You are ending without having read all the steps of your task. ${runThis(command, r.where)}. ${NEXT} They only print texts; reading them is part of a test as well. ${END}`;

// {decision, reason, text?, record}: what happens at this end of a turn; null when there is nothing to do.
function decide(input, d, cfg, record, garden) {
  if (!d || !input.session_id) return null;
  const done = (decision, reason, extra = {}) => ({decision, reason, record: {...record, settled: decision}, ...extra});
  if (record && record.settled && record.settled !== 'sent-back') return null;
  if (record && record.settled) {
    const {state, part} = looked(input, d.role, record.command);
    return state === 'loaded' ? done('loaded', 'after it was sent back') : done('still-not-loaded', `after it was sent back: ${part ? 'a required part was not read' : 'no command answered with this role'}`);
  }
  if (input.stop_hook_active) return null; // another hook continued this turn
  const no = reason => done('not-applicable', reason);
  if (!record || !record.command) return no('the card named no command at the start of this session, or the hook was not agreed to by then');
  const {uncertain, ownCommand} = require('./rules-card.cjs'), {command} = cfg.roleCommand || {};
  if (ownCommand(cfg) !== undefined) return no('the garden has a command of its own');
  if (!command) return no('no command is registered');
  const why = uncertain(cfg, d.role, garden);
  if (why) return no(why);
  const past = looked(input, d.role, record.command);
  if (past.state === 'loaded') return done('loaded', 'a command answered with this role');
  if (past.state === 'refused') return no('this version does not give the role to this caller');
  if (past.state === 'damaged') return no('the transcript is damaged');
  if (past.state === 'failed') return no('the recorder did not finish');
  if (past.state === 'declined') return no('the command was declined, or no result of it is known');
  if (past.state === 'part') return done('sent-back', 'a required part was not read', {text: partMessage(record, past.command)});
  return done('sent-back', 'no command answered with this role', {text: message(record)});
}

function main() {
  run(HOOK, input => {
    const d = delegateOf(input);
    if (!d || !input.session_id) return;
    const r = decide(input, d, config(), readRecord(input.session_id), projectRoot());
    if (!r) return;
    writeRecord(input.session_id, r.record);
    log(HOOK, input, r.decision, r.reason, {role: d.role});
    if (r.text) return process.stdout.write(JSON.stringify({decision: 'block', reason: r.text}));
    for (const f of [file(input.session_id, 'role-notes'), ...marks(input.session_id)]) fs.rmSync(f, {force: true}); // decided for good
  });
}
if (require.main === module) main();

module.exports = {main, file, read, readRecord, marks, remember, wants, alone, required, decide, history, judge, message, partMessage};
