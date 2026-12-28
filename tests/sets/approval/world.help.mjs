// A made-up garden in a temporary folder: waiting changes, a chat record as the app writes it, and the calls of the hook.
// Minutes count from T0. No text here comes from a real chat.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const SUBJECT = resolve(process.env.SUBJECT);
export const HOOKS = dirname(SUBJECT);
export const hook = createRequire(import.meta.url)(SUBJECT);
const T0 = Date.parse("2026-12-18T10:00:00Z");
export const at = (minute) => new Date(T0 + minute * 60_000);
const time = (minute) => at(minute).toISOString();

export const CHANGE = {
  channel: { op: "set", key: "rulesCard.writeChannel", value: "the Writer" },
  folder: { op: "writer-dirs", dirs: ["workspaces/example"] },
  session: { op: "writer", sessions: ["local_new1"], add: true },
};
const typed = (minute, text, id, more = {}) => ({ type: "user", ...(id ? { promptId: id } : {}), timestamp: time(minute), sentAtMs: at(minute).getTime(), message: { role: "user", content: text }, origin: { kind: "human" }, turnOrigin: "human", ...more });
const without = (entry, ...names) => Object.fromEntries(Object.entries(entry).filter(([name]) => !names.includes(name)));
export const BOOKKEEPING = [
  { type: "file-history-snapshot", messageId: "m1", snapshot: { trackedFileBackups: {} } }, { type: "api-request", requestId: "r1" },
  { type: "last-prompt", lastPrompt: "yes", sessionId: "S1" }, { type: "queue-operation", operation: "dequeue", timestamp: time(6), sessionId: "S1" },
];
// What the person can have typed or done after the yes, in every form of the record.
export const HOLDS = {
  "an own entry": typed(6, "stop, not yet", "P2"),
  "about something else": typed(6, "and what is the weather?", "P2"),
  "delivered while the assistant works": { type: "attachment", timestamp: time(6), attachment: { type: "queued_command", commandMode: "prompt", prompt: "stop, not yet", origin: { kind: "human" } } },
  "still in the queue": { type: "queue-operation", operation: "enqueue", timestamp: time(6), sessionId: "S1", content: "stop, not yet" },
  "in the queue without its words": { type: "queue-operation", operation: "enqueue", timestamp: time(6), sessionId: "S1" },
  "the turn interrupted": without(typed(6, [{ type: "text", text: "[Request interrupted by user]" }]), "origin", "turnOrigin", "sentAtMs"),
  "a tool interrupted": without(typed(6, [{ type: "text", text: "[Request interrupted by user for tool use]" }]), "origin", "turnOrigin", "sentAtMs"),
};
const program = (text) => ({ type: "queue-operation", operation: "enqueue", timestamp: time(6), sessionId: "S1", content: text });
// What stands there too, and is none of the person's words.
export const PASSES = {
  "the result of a tool": without(typed(6, [{ type: "tool_result", tool_use_id: "t1", content: "stop" }]), "origin", "turnOrigin"),
  "a remark of the app": without(typed(6, "stop", undefined, { isMeta: true }), "origin", "turnOrigin"),
  "a summary after a compaction": without(typed(6, "stop", undefined, { isCompactSummary: true }), "origin"),
  "another session": typed(6, "stop", undefined, { origin: { kind: "peer" }, turnOrigin: "peer" }),
  "a task": typed(6, "stop", undefined, { origin: { kind: "task-notification" }, turnOrigin: "task_notification" }),
  ...Object.fromEntries(["peer", "task_notification", "host_synthetic", "scheduled"].map((turn) => [`no origin, turn ${turn}`, without(typed(6, "stop", undefined, { turnOrigin: turn }), "origin")])),
  "delivered from another session": { type: "attachment", timestamp: time(6), attachment: { type: "queued_command", commandMode: "prompt", prompt: "stop", origin: { kind: "peer" } } },
  "another attachment": { type: "attachment", timestamp: time(6), attachment: { type: "todo_reminder", content: "stop" } },
  ...Object.fromEntries(["cross-session-message", "agent-message", "task-notification", "side-sessions-event", "scheduled-task", "system-reminder"].map((mark) => [`queue: ${mark}`, program(`<${mark} from="x">stop</${mark}>`)])),
};

export class Garden {
  constructor() {
    this.root = mkdtempSync(join(tmpdir(), "approval-"));
    this.folder = join(this.root, ".cadence", "hooks");
    mkdirSync(this.folder, { recursive: true });
    this.setConfig({ soleWriter: { writerSessions: ["local_old"] } });
    Object.assign(this, { chats: { S1: [] }, texts: [], proposals: [] });
  }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  setConfig(config) { writeFileSync(join(this.folder, "config.json"), JSON.stringify(config)); }
  config() { return JSON.parse(readFileSync(join(this.folder, "config.json"), "utf8")); }
  file(chat = "S1") { return join(this.root, `${chat}.jsonl`); }
  write(chat = "S1") { writeFileSync(this.file(chat), (this.chats[chat] ??= []).map((one) => `${typeof one === "string" ? one : JSON.stringify(one)}\n`).join("")); }
  add(entry, chat = "S1") { (this.chats[chat] ??= []).push(entry); this.write(chat); }

  propose(change, minute = 0) { const made = hook.propose(this.root, typeof change === "string" ? CHANGE[change] : change, { now: at(minute) }); this.proposals.push(made); return made; }
  // The assistant writes a text, fills the wrap-up box, or asks in a dialog. Minute null: a message without a time.
  say(minute, text, chat) { this.assistant(minute, { type: "text", text }, chat); }
  box(minute, ask, chat) { this.assistant(minute, { type: "tool_use", id: "b1", name: "mcp__ccd_turn__wrap_up", input: { ask, recap: "Done." } }, chat); }
  dialog(minute, ...questions) { this.assistant(minute, { type: "tool_use", id: "d1", name: "AskUserQuestion", input: { questions: questions.map((question) => ({ question, header: "h", options: [{ label: "Yes" }, { label: "No" }] })) } }); }
  assistant(minute, part, chat) { this.add({ type: "assistant", ...(minute === null ? {} : { timestamp: time(minute) }), message: { role: "assistant", content: [part] } }, chat); }
  typed(minute, text, id, chat) { this.add(typed(minute, text, id), chat); }

  hear(...texts) { this.texts.push(...texts.filter(Boolean)); }
  // A prompt begins: the hook runs first, only then the app writes the entry. Entry null: it is not written yet.
  prompt(minute, text, { id = "P1", chat = "S1", entry } = {}) {
    this.write(chat);
    const { notice } = hook.onPrompt({ hook_event_name: "UserPromptSubmit", session_id: chat, prompt_id: id, prompt: text, transcript_path: this.file(chat) }, this.root, at(minute));
    this.hear(notice?.reason, notice?.howTo);
    if (entry !== null) this.add(entry ?? typed(minute, text, id), chat);
  }
  // A guarded call in the middle of the turn, and the end of the turn.
  guarded(minute = 7, chat = "S1") { return hook.settle({ session_id: chat, transcript_path: this.file(chat) }, this.root, { now: at(minute), env: {} }); }
  stop(minute = 8, chat = "S1") { const { tell } = hook.onStop({ hook_event_name: "Stop", session_id: chat, transcript_path: this.file(chat) }, this.root, at(minute)); this.hear(tell); return tell; }
  // The whole turn: prompt, bookkeeping of the app, and then what else is given, up to its end.
  answer(text, { later = [], minute = 5, ...more } = {}) { this.prompt(minute, text, more); for (const entry of [...BOOKKEEPING, ...later]) this.add(entry, more.chat); return this.stop(minute + 3, more.chat); }

  // [what the config holds of the three changes, what still waits]
  state(minute = 9) {
    const { rulesCard, soleWriter } = this.config();
    const applied = [rulesCard?.writeChannel === "the Writer" && "channel", soleWriter?.writerDirs?.includes("workspaces/example") && "folder", soleWriter?.writerSessions?.includes("local_new1") && "session"].filter(Boolean);
    const waiting = hook.readPending(this.root, at(minute)).map(({ change }) => Object.keys(CHANGE).find((name) => JSON.stringify(CHANGE[name]) === JSON.stringify(change)) ?? "another").sort();
    return { applied, waiting };
  }
  waiting(minute = 9) { return hook.readPending(this.root, at(minute)); }
  records(kind) { return hook.records(this.root).filter((one) => one.kind === kind); }
  heard() { return this.texts.join("\n"); }
  // Codes that stand in anything the assistant was told.
  codesHeard() { return this.proposals.map(({ code }) => code).filter((code) => new RegExp(`(?<![\\w:.-])${code}(?![\\w:-])`, "i").test(this.heard())); }
}
export const inGarden = (body) => async () => { const garden = new Garden(); try { await body(garden); } finally { garden.end(); } };
export const isTyped = typed;
export const withoutOrigin = (entry) => without(entry, "origin", "turnOrigin");
