'use strict';
// A scratch garden whose chats have host-shaped transcripts; each step runs the real hook process.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const HOOK = path.join(__dirname, '..', '..', 'hooks', 'question-register.cjs');
const SETTLED = 'Shown to you before';

class Garden {
  constructor(config) {
    this.root = fs.mkdtempSync(path.join(os.tmpdir(), 'question-register-'));
    this.t = Date.now() - 3600000; this.n = 0; this.part = {};
    fs.mkdirSync(path.join(this.root, '.cadence', 'hooks'), {recursive: true});
    fs.writeFileSync(path.join(this.root, '.cadence', 'hooks', 'config.json'), JSON.stringify(config || {questionRegister: {on: true}}));
  }
  id(c) { return `local_${c}`; }
  file(c) { return path.join(this.root, `${c}${this.part[c] || ''}.jsonl`); }
  // Entries are stamped with the real clock, as the host does: the register compares them with its own times.
  add(c, e) { this.t = Math.max(this.t + 1, Date.now()); fs.appendFileSync(this.file(c), JSON.stringify({isSidechain: false, uuid: `u${++this.n}`, timestamp: new Date(this.t).toISOString(), ...e}) + '\n'); }
  env(c, extra = {}) {
    const env = {...process.env, CLAUDE_PROJECT_DIR: this.root, CLAUDE_CODE_HOST_SESSION_ID: this.id(c), ...extra};
    for (const k of ['CADENCE_DELEGATE', 'CADENCE_ROLE', 'CADENCE_PARENT']) delete env[k];
    return env;
  }
  hook(c, event, fields = {}, extra = {}) {
    const input = {session_id: c + (this.part[c] || ''), transcript_path: this.file(c), hook_event_name: event, ...fields};
    const r = spawnSync(process.execPath, [HOOK], {input: JSON.stringify(input), encoding: 'utf8', env: this.env(c, extra)});
    return {status: r.status, stdout: r.stdout, context: r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : ''};
  }
  // The host's record of the system prompt; a started session names its parent in it.
  chat(c, parent, title) {
    const systemPrompt = ['Base instructions.', ...(parent ? [`You are a session started from another session. Send one question with \`SendMessage\` (\`to\`: \`${this.id(parent)}\`) and end your turn.`] : [])];
    this.add(c, {type: 'attachment', attachment: {type: 'prompt_snapshot', systemPrompt}});
    if (title) this.add(c, {type: 'custom-title', customTitle: title});
  }
  turn(c, from, text) {
    const shape = {
      human: {origin: {kind: 'human'}, turnOrigin: 'human'},
      peer: {origin: {kind: 'peer', from: 'local_x'}, turnOrigin: 'peer', isMeta: true},
      event: {turnOrigin: 'host_synthetic'},
      task: {origin: {kind: 'task-notification'}, turnOrigin: 'task_notification'},
      compaction: {isCompactSummary: true},
    }[from];
    this.add(c, {type: 'user', promptId: `p${++this.n}`, message: {role: 'user', content: text}, ...shape});
  }
  // The host writes the prompt to the transcript after the hook ran.
  prompt(c, from, text) { const r = this.hook(c, 'UserPromptSubmit', {prompt: text}); assert.strictEqual(r.status, 0); this.turn(c, from, text); return r; }
  queued(c, from, text) { this.add(c, {type: 'attachment', attachment: {type: 'queued_command', commandMode: 'prompt', prompt: text, origin: {kind: from}, ...(from === 'human' ? {humanTurn: true} : {})}}); }
  call(c, name, input, result) {
    const id = `t${++this.n}`;
    const r = this.hook(c, 'PreToolUse', {tool_name: name, tool_use_id: id, tool_input: input});
    assert.deepStrictEqual([r.status, r.stdout], [0, ''], 'the register never answers a tool call');
    this.add(c, {type: 'assistant', message: {role: 'assistant', content: [{type: 'tool_use', id, name, input}]}});
    if (result) this.add(c, {type: 'user', message: {role: 'user', content: [{type: 'tool_result', tool_use_id: id, content: result.text, ...(result.error ? {is_error: true} : {})}]}, ...(result.answers ? {toolUseResult: {answers: result.answers}} : {})});
  }
  box(c, ask, actions = [], denied = false) {
    this.call(c, 'mcp__ccd_turn__wrap_up', {recap: 'Done.', ...(ask ? {ask, actions: actions.map(label => ({label}))} : {})},
      denied ? {error: true, text: 'PreToolUse hook error: denied'} : {text: 'Shown in the next-step box.'});
  }
  say(c, text) { this.add(c, {type: 'assistant', message: {role: 'assistant', content: [{type: 'text', text}]}}); }
  stop(c) { const r = this.hook(c, 'Stop', {stop_hook_active: false}); assert.deepStrictEqual([r.status, r.stdout], [0, ''], 'Stop is never blocked'); }
  age(days) {
    const dir = path.join(this.root, '.cadence', 'hooks', 'questions');
    for (const n of fs.readdirSync(dir).filter(x => /\.json$/.test(x) && !/\.seen\.json$/.test(x))) {
      const f = path.join(dir, n), v = JSON.parse(fs.readFileSync(f, 'utf8'));
      for (const q of v.open) q.asked = new Date(Date.parse(q.asked) - days * 86400000).toISOString();
      fs.writeFileSync(f, JSON.stringify(v));
    }
  }
  // What a chat is told at its next prompt.
  sees(s, at) {
    const ctx = this.prompt(s.chat, s.from || 'human', s.text || 'next').context;
    const [open, gone = ''] = ctx.split(SETTLED);
    const quoted = t => [...t.matchAll(/^- .*?: "(.*)"/gm)].map(m => m[1]).sort();
    assert.deepStrictEqual(quoted(open), [...(s.open || [])].sort(), `${at}: open\n${ctx}`);
    assert.deepStrictEqual(quoted(gone), [...(s.gone || [])].sort(), `${at}: no longer open\n${ctx}`);
    if (s.mentions) assert.ok(ctx.includes(s.mentions), `${at}: ${s.mentions}\n${ctx}`);
  }
  // One scenario step: {chat, do, ...}.
  step(s, at) {
    const c = s.chat;
    switch (s.do) {
      case 'start': return this.chat(c, s.parent, s.title);
      case 'prompt': this.prompt(c, s.from || 'human', s.text); return undefined;
      case 'queued': return this.queued(c, s.from || 'human', s.text);
      case 'box': return this.box(c, s.ask, s.actions, s.denied);
      case 'dialog': return this.call(c, 'AskUserQuestion', {questions: s.questions.map(q => ({question: q, options: []}))}, s.answers ? {text: 'Your questions have been answered', answers: s.answers} : null);
      case 'say': return this.say(c, s.text);
      case 'stop': return this.stop(c);
      case 'resume':
        this.part[c] = `-${++this.n}`;
        // The host may copy earlier entries into the new transcript, with their own times.
        if (s.old) this.add(c, {type: 'user', timestamp: new Date(Date.now() - 3600000).toISOString(), origin: {kind: 'human'}, turnOrigin: 'human', message: {role: 'user', content: s.old}});
        return this.chat(c, s.parent);
      case 'delete-transcript': return fs.unlinkSync(this.file(c));
      case 'delete-register': return fs.rmSync(path.join(this.root, '.cadence', 'hooks', 'questions'), {recursive: true, force: true});
      case 'age-days': return this.age(s.days);
      case 'sees': return this.sees(s, at);
      default: throw new Error(`unknown step ${s.do}`);
    }
  }
}
module.exports = {Garden, HOOK};
