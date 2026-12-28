// The approval of a hook change without a code. Expected values come from card.md.
import { deepStrictEqual, ok } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { BOOKKEEPING, CHANGE, HOLDS, HOOKS, PASSES, SUBJECT, at, hook, inGarden, isTyped, withoutOrigin } from "./world.help.mjs";

const YES_RU = "\u0434\u0430";
const ALL = "yes to all";
const only = (...applied) => ({ applied, waiting: Object.keys(CHANGE).filter((name) => !applied.includes(name)).sort() });
const names = (garden, ...changes) => changes.map((name) => garden.proposals.find(({ change }) => change === CHANGE[name] || JSON.stringify(change) === JSON.stringify(CHANGE[name])).summary);
const tells = (garden, ...changes) => names(garden, ...changes).map((summary) => garden.heard().includes(summary));
// Proposes the named changes and shows their questions as the last paragraphs of one message.
const shown = (garden, ...changes) => { const made = changes.map((name) => garden.propose(name)); garden.say(1, ["The work is done.", ...made.map(({ question }) => question)].join("\n\n")); return made; };
const NOTHING = (...waiting) => ({ applied: [], waiting: waiting.sort() });

// ---- What the person sees
test("M1-1 summary and question name the change, and hold no code, no sum and no word Reply", inGarden((garden) => {
  const { code, hash, created, expires, reply, summary, question } = garden.propose("channel");
  deepStrictEqual([/^Hook change: \S/.test(summary), question], [true, `${summary}. Approve?`]);
  deepStrictEqual([question.includes(code), /#|[0-9a-f]{16}/.test(question), /reply/i.test(question)], [false, false, false]);
  deepStrictEqual([/^[0-9a-f]{4}$/.test(code), /^[0-9a-f]{64}$/.test(hash), created, typeof expires, typeof reply], [true, true, at(0).toISOString(), "string", "string"]);
}));
test("M1-2 the warning stays in the summary", inGarden((garden) => {
  const { summary, question } = garden.propose({ op: "writer", clear: true });
  deepStrictEqual([/^Hook change: .*WARNING: .*local_old loses write access/.test(summary), question], [true, `${summary}. Approve?`]);
}));
test("M2-1 the list of waiting questions shows the summary, no code and no step with a code", inGarden((garden) => {
  const { code, question, summary } = hook.propose(garden.root, CHANGE.channel, { now: new Date() });
  const now = new Date().toISOString();
  const run = (file, input) => spawnSync(process.execPath, [join(HOOKS, file)], { input: JSON.stringify({ session_id: "S1", transcript_path: garden.file(), ...input }), env: { ...process.env, CLAUDE_PROJECT_DIR: garden.root, CLAUDE_CODE_HOST_SESSION_ID: "" }, encoding: "utf8" });
  garden.write();
  run("owner-ask-gate.cjs", { hook_event_name: "PreToolUse", tool_use_id: "b1", tool_name: "mcp__ccd_turn__wrap_up", tool_input: { ask: question, recap: "Done." } });
  garden.add({ ...isTyped(0, "What is waiting for me?", "P1"), timestamp: now, sentAtMs: Date.parse(now) });
  garden.add({ type: "assistant", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: "I look." }] } });
  const { stdout } = run("owner-approval.cjs", { hook_event_name: "Stop" });
  deepStrictEqual([stdout.includes(JSON.stringify(summary).slice(1, -1)), stdout.includes(code)], [true, false]);
}));

// ---- Dangerous first: nothing without the person's own yes to exactly this question
test("N1-1 withdrawn and proposed again: the old question counts for nothing", inGarden((garden) => {
  const { question, code } = garden.propose("channel");
  garden.say(1, question);
  hook.withdraw(garden.root, code, at(2));
  deepStrictEqual(garden.propose("channel", 3).question, question);
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.heard() !== "", garden.codesHeard()], [NOTHING("channel"), true, []]);
}));
test("N1-2 the same with yes to all", inGarden((garden) => {
  const { question, code } = garden.propose("channel");
  garden.say(1, question);
  hook.withdraw(garden.root, code, at(2));
  garden.propose("channel", 3);
  garden.answer(ALL);
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("N1-3 expired and proposed again: the old question counts for nothing", inGarden((garden) => {
  garden.say(1, garden.propose("channel").question);
  garden.propose("channel", 24 * 60 + 1);
  garden.answer("yes", { minute: 24 * 60 + 5 });
  deepStrictEqual(garden.state(24 * 60 + 9), NOTHING("channel"));
}));
test("N1-4 proposed again and shown again: applied", inGarden((garden) => {
  const { question, code } = garden.propose("channel");
  hook.withdraw(garden.root, code, at(1));
  garden.propose("channel", 2);
  garden.say(3, question);
  garden.answer("yes");
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
test("N1-5 a message without a time does not count as shown", inGarden((garden) => {
  garden.say(null, garden.propose("channel").question);
  garden.answer("yes");
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("N2-1 yes to all does not apply a change that waits but was not shown", inGarden((garden) => {
  shown(garden, "channel", "folder");
  garden.propose("session");
  garden.answer(ALL);
  deepStrictEqual(garden.state(), only("channel", "folder"));
}));
test("N2-2 nor one that was shown in an earlier turn", inGarden((garden) => {
  shown(garden, "channel");
  garden.typed(2, "Later.", "P0");
  garden.say(3, garden.propose("folder").question);
  garden.answer(ALL);
  deepStrictEqual(garden.state(), { applied: ["folder"], waiting: ["channel"] });
}));
test("N2-3 nor one that was shown only in another chat", inGarden((garden) => {
  garden.say(1, garden.propose("channel").question, "S2");
  garden.say(1, "The page is ready.");
  garden.answer(ALL);
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
// The same turn once with "yes" and once with "yes to all".
const nothing = (name, text, changes = ["channel"]) => { for (const [number, word] of [["1", "yes"], ["2", ALL]]) test(`${name}${number} "${word}"`, inGarden((garden) => {
  const made = changes.map((change) => garden.propose(change).question);
  for (const one of [text(...made)].flat()) garden.say(1, one);
  garden.answer(word);
  deepStrictEqual([garden.state(), garden.heard() !== ""], [NOTHING(...changes), true]);
})); };
nothing("N3-1", (a, b) => `${a}\n\nShall we stop for today?\n\n${b}`, ["channel", "folder"]);
nothing("N3-2", (a) => `Shall I deploy the page?\n\n${a}`);
nothing("N3-3", (a) => `${a}\n\nI will wait. Say ok if the old folder can go.`);
nothing("N3-4", (a, b) => [`${b}\n\nI go on with the page.`, a], ["channel", "folder"]);
nothing("N3-5", (a) => [a, "I go on with the page."]);
nothing("N6-1", (a) => a.replace("the Writer", "a Writer"));
nothing("N6-2", (a) => a.replace("Hook change: ", ""));
nothing("N6-3", (a) => a.replace("Hook change", "hook change"));
nothing("N6-4", (a) => a.replace(". Approve?", " (a small tweak). Approve?"));
nothing("N6-5", (a) => a.replace("rulesCard.writeChannel", "`rulesCard.writeChannel`"));
nothing("N6-6", (a) => `**${a}**`);

const strangers = { "another session": { origin: { kind: "peer" }, turnOrigin: "peer", isMeta: true }, "a task": { origin: { kind: "task-notification" }, turnOrigin: "task_notification" }, "a summary after a compaction": { origin: undefined, turnOrigin: "human", isCompactSummary: true }, "a start brief": { origin: undefined, turnOrigin: "sdk", promptSource: "sdk" } };
for (const [number, word] of [["1", "yes"], ["2", ALL]]) test(`N4-${number} "${word}" that no person typed`, inGarden((garden) => {
  shown(garden, "channel");
  const before = garden.chats.S1;
  for (const [index, more] of Object.values(strangers).entries()) {
    garden.chats.S1 = [...before];
    garden.answer(word, { id: `P${index}`, entry: isTyped(5, word, `P${index}`, more) });
  }
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("N5-1 two waiting changes with one summary: neither a yes nor yes to all applies one of them, another one is applied", inGarden((garden) => {
  const twins = [["shops", "docs"], ["shops, docs"]].map((dirs) => garden.propose({ op: "writer-dirs", dirs }));
  deepStrictEqual([twins[0].question === twins[1].question, twins[0].hash === twins[1].hash], [true, false]);
  garden.say(1, twins[0].question);
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.heard().includes(twins[0].summary)], [NOTHING("another", "another"), true]);
  garden.propose("channel", 9);
  garden.say(10, `${twins[0].question}\n\n${garden.proposals[2].question}`);
  garden.answer(ALL, { id: "P2", minute: 11 });
  deepStrictEqual([garden.state(15), garden.codesHeard()], [{ applied: ["channel"], waiting: ["another", "another"] }, []]);
}));
test("N9-1 the words are older than the proposal, or the window has passed: nothing", inGarden((garden) => {
  const { question } = garden.propose("channel", 6);
  garden.say(7, question);
  garden.answer("yes", { entry: isTyped(5, "yes", "P1") });
  deepStrictEqual(garden.state(), NOTHING("channel"));
  garden.answer("yes", { id: "P2", minute: 24 * 60 + 7 });
  deepStrictEqual(garden.state(24 * 60 + 9), NOTHING());
}));

// ---- Answers
for (const [number, word] of ["yes", "ok", "Approved.", YES_RU].entries()) test(`M3-${number + 1} one change shown, "${word === YES_RU ? "yes in Russian" : word}": exactly this one`, inGarden((garden) => {
  const [{ code, hash }] = shown(garden, "channel");
  garden.propose("folder");
  garden.answer(word);
  deepStrictEqual([garden.state(), garden.records("approved").map((one) => [one.code, one.hash]), garden.codesHeard()], [{ applied: ["channel"], waiting: ["folder"] }, [[code, hash]], []]);
}));
test("M3-5 shown in the wrap-up box, in a dialog, and with a line break inside", inGarden((garden) => {
  garden.box(1, garden.propose("channel").question);
  garden.answer("yes");
  garden.dialog(9, garden.propose("folder", 8).question);
  garden.answer("ok", { id: "P2", minute: 10 });
  garden.say(15, garden.propose("session", 14).question.replace("Hook change: ", "Hook change:\n  "));
  garden.answer("yes", { id: "P3", minute: 16 });
  deepStrictEqual(garden.state(20), only("channel", "folder", "session"));
}));
test("M3-6 the second yes in a row, for the next question, counts too", inGarden((garden) => {
  garden.say(1, garden.propose("channel").question);
  garden.answer("yes");
  garden.say(9, garden.propose("folder", 8).question);
  garden.answer("yes", { id: "P2", minute: 10 });
  deepStrictEqual(garden.state(15), { applied: ["channel", "folder"], waiting: [] });
}));
test("M4-1 yes to all: each one shown, in the order shown, each with a record of its own", inGarden((garden) => {
  const made = shown(garden, "folder", "channel");
  garden.answer(ALL);
  deepStrictEqual(garden.state(), { applied: ["channel", "folder"], waiting: [] });
  deepStrictEqual(garden.records("approved").map((one) => [one.prompt, one.code, one.hash, JSON.stringify(one).includes(JSON.stringify(made.find(({ code }) => code === one.code)?.summary).slice(1, -1))]), made.map(({ code, hash }) => ["P1", code, hash, true]));
}));
for (const [number, words] of ["Yes, to all.", "ok all", `${YES_RU} \u043d\u0430 \u0432\u0441\u0451`, `${YES_RU.toUpperCase()} \u043d\u0430 \u0432\u0441\u0435!`, `${YES_RU}, \u0432\u0441\u0435\u043c`].entries()) test(`M4-${number + 2} the form of yes to all no. ${number + 1}`, inGarden((garden) => {
  shown(garden, "channel", "folder");
  garden.answer(words);
  deepStrictEqual(garden.state(), { applied: ["channel", "folder"], waiting: [] });
}));
test("M4-7 only one was shown: yes to all applies this one", inGarden((garden) => {
  shown(garden, "channel");
  garden.answer(ALL);
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
test("M4-8 two in one dialog", inGarden((garden) => {
  garden.dialog(1, garden.propose("channel").question, garden.propose("folder").question);
  garden.answer(ALL);
  deepStrictEqual(garden.state(), { applied: ["channel", "folder"], waiting: [] });
}));
test("M5-1 two shown and only yes: none, and the assistant is told to ask both once more", inGarden((garden) => {
  const made = shown(garden, "channel", "folder");
  garden.answer("yes");
  deepStrictEqual([garden.state(), made.map(({ question }) => garden.heard().includes(question)), garden.heard().includes("Say yes to all, or name one."), garden.codesHeard()], [NOTHING("channel", "folder"), [true, true], true, []]);
}));
test("M6-1 the code counts in a chat that never showed the change", inGarden((garden) => {
  const { code } = garden.propose("channel");
  garden.propose("folder");
  garden.say(1, "Shall I open the page?", "S2");
  garden.answer(`yes ${code}`, { chat: "S2" });
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: ["folder"] });
}));
test("M7-1 each outcome is told once, by its summary", inGarden((garden) => {
  shown(garden, "channel", "folder");
  garden.answer(ALL);
  deepStrictEqual([tells(garden, "channel", "folder"), garden.codesHeard(), garden.stop(10)], [[true, true], [], null]);
}));
for (const [number, words] of ["yes, but only tomorrow", "yes to all except the first", "yes, and what else?", "yes to all CODE"].entries()) test(`M8-${number + 1} "${words}" is no approval: nothing is applied, and the assistant hears it`, inGarden((garden) => {
  const [{ code }] = shown(garden, "channel", "folder");
  garden.answer(words.replace("CODE", code));
  deepStrictEqual([garden.state(), garden.heard() !== ""], [NOTHING("channel", "folder"), true]);
}));

// ---- A later word holds the yes
for (const [index, [name, entry]] of Object.entries(HOLDS).entries()) test(`M9-${index + 1} held by a later message: ${name}`, inGarden((garden) => {
  shown(garden, "channel");
  garden.answer("yes", { later: [entry, ...BOOKKEEPING] });
  deepStrictEqual([garden.state(), tells(garden, "channel"), garden.codesHeard()], [NOTHING("channel"), [true], []]);
  // The yes is used up: it does not count later either.
  garden.chats.S1.splice(garden.chats.S1.indexOf(entry), 1);
  garden.write();
  garden.guarded(10);
  deepStrictEqual(garden.state(11), NOTHING("channel"));
}));
test("M9-8 the later words stand in the record as the reason, and a new yes is taken", inGarden((garden) => {
  const [{ question }] = shown(garden, "channel");
  garden.answer("yes", { later: [HOLDS["an own entry"]] });
  deepStrictEqual(hook.records(garden.root).some((one) => one.prompt === "P1" && one.kind !== "approved" && String(one.reason).includes("stop, not yet")), true);
  garden.say(10, question);
  garden.answer("yes", { id: "P3", minute: 11 });
  deepStrictEqual(garden.state(15), { applied: ["channel"], waiting: [] });
}));
test("E9-1 only the bookkeeping of the app stands behind the yes: applied at the end of the turn", inGarden((garden) => {
  shown(garden, "channel");
  garden.answer("yes");
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
test("M9-9 the app puts the yes itself into the queue right before it: applied", inGarden((garden) => {
  shown(garden, "channel");
  garden.write();
  hook.onPrompt({ hook_event_name: "UserPromptSubmit", session_id: "S1", prompt_id: "P1", prompt: "yes", transcript_path: garden.file() }, garden.root, at(5));
  for (const entry of [{ type: "queue-operation", operation: "enqueue", timestamp: at(5).toISOString(), sessionId: "S1" }, { type: "queue-operation", operation: "dequeue", timestamp: at(5).toISOString(), sessionId: "S1" }, isTyped(5, "yes", "P1"), ...BOOKKEEPING]) garden.add(entry);
  garden.stop();
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
for (const [index, [name, entry]] of Object.entries(PASSES).entries()) test(`N11-${index + 1} not the person's words, so the yes counts: ${name}`, inGarden((garden) => {
  shown(garden, "channel");
  garden.answer("yes", { later: [entry] });
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
test("N10-1 a guarded call in the middle of the turn sees the stop too", inGarden((garden) => {
  shown(garden, "channel");
  garden.prompt(5, "yes");
  garden.add(HOLDS["still in the queue"]);
  garden.guarded();
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("E8-1 yes, the turn is interrupted, then a new prompt with stop: not at its beginning, not later", inGarden((garden) => {
  shown(garden, "channel");
  garden.prompt(5, "yes");
  garden.add(HOLDS["the turn interrupted"]);
  garden.prompt(7, "stop, not yet", { id: "P2", entry: null });
  const atOnce = garden.state();
  garden.typed(7, "stop, not yet", "P2");
  garden.stop();
  deepStrictEqual([atOnce, garden.state()], [NOTHING("channel"), NOTHING("channel")]);
}));
test("M14-1 a new prompt begins and is not in the record yet: no earlier yes is applied; then it holds", inGarden((garden) => {
  shown(garden, "channel");
  garden.prompt(5, "yes");
  garden.prompt(7, "wait", { id: "P2", entry: null });
  const atOnce = garden.state();
  garden.typed(7, "wait", "P2");
  garden.guarded();
  deepStrictEqual([atOnce, garden.state()], [NOTHING("channel"), NOTHING("channel")]);
}));
test("M14-2 the new prompt came from another session: the yes counts at the end of the turn", inGarden((garden) => {
  shown(garden, "channel");
  garden.prompt(5, "yes");
  garden.prompt(7, '<cross-session-message from="x">wait</cross-session-message>', { id: "P2", entry: isTyped(7, "wait", "P2", { origin: { kind: "peer" }, turnOrigin: "peer", isMeta: true }) });
  garden.stop();
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
for (const [number, name, line, expected] of [["1", "it was nothing of the person: applied by the next call", undefined, { applied: ["channel"], waiting: [] }], ["2", "it was a stop: held", HOLDS["an own entry"], NOTHING("channel")]]) test(`M13-${number} a line behind the yes cannot be read: nothing at this call; ${name}`, inGarden((garden) => {
  shown(garden, "channel");
  garden.prompt(5, "yes");
  garden.add('{"type":"user","mess');
  garden.guarded();
  const atOnce = garden.state();
  garden.chats.S1.pop();
  if (line) garden.add(line); else garden.write();
  garden.stop();
  deepStrictEqual([atOnce, garden.state()], [NOTHING("channel"), expected]);
}));
test("M11-1 a stop after the change was applied undoes nothing", inGarden((garden) => {
  shown(garden, "channel");
  garden.answer("yes");
  garden.prompt(10, "stop", { id: "P2" });
  garden.stop(11);
  deepStrictEqual(garden.state(12), { applied: ["channel"], waiting: [] });
}));

// ---- Several changes, and something in between
const crash = (garden) => { const { status, stderr } = spawnSync(process.execPath, [new URL("./crash.help.cjs", import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/, "").replaceAll("%23", "#").replaceAll("%20", " "), SUBJECT, garden.root, garden.file(), at(7).toISOString()], { encoding: "utf8", windowsHide: true }); ok([0, 9].includes(status), stderr); };
test("N7-1 stopped between two changes: the next call goes on with what is left, each applied once and told", inGarden((garden) => {
  const made = shown(garden, "channel", "folder");
  garden.prompt(5, ALL);
  crash(garden);
  garden.stop();
  deepStrictEqual([garden.state(), garden.records("approved").map(({ code }) => code), tells(garden, "channel", "folder")], [{ applied: ["channel", "folder"], waiting: [] }, made.map(({ code }) => code), [true, true]]);
}));
test("M10-1 a stop between two changes: the first stays, the second is held, and the assistant hears which is which", inGarden((garden) => {
  const made = shown(garden, "channel", "folder");
  garden.prompt(5, ALL);
  crash(garden);
  garden.add(HOLDS["an own entry"]);
  garden.stop();
  deepStrictEqual([garden.state(), garden.records("approved").map(({ code }) => code), tells(garden, "channel", "folder")], [{ applied: ["channel"], waiting: ["folder"] }, [made[0].code], [true, true]]);
}));
test("N8-1 the second of three no longer fits, because its own end date has passed: it waits and is told, the others are applied", inGarden((garden) => {
  const made = [garden.propose("channel"), garden.propose({ op: "waiver-add", key: "soleWriter.off", expires: "2026-12-18", reason: "an example" }), garden.propose("folder")];
  garden.say(1, made.map(({ question }) => question).join("\n\n"));
  garden.answer(ALL, { minute: 20 * 60 });
  deepStrictEqual([garden.config().soleWriter.off, garden.state(20 * 60 + 5), made.map(({ summary }) => garden.heard().includes(summary))], [undefined, { applied: ["channel", "folder"], waiting: ["another"] }, [true, true, true]]);
}));
// ---- Before the update, and the hook as the app starts it
const old = (garden) => {
  const made = garden.propose("channel");
  const summary = made.summary.replace("Hook change: ", `Hook change #${made.code}: `);
  writeFileSync(join(garden.folder, "pending", `${made.code}.json`), JSON.stringify({ ...made, summary, question: `${summary}. Approve? Reply "${made.reply}" (or "${YES_RU}" right after this question).` }));
  return { code: made.code, question: `${summary}. Approve?` };
};
test("D1-1 a change from before the update: yes after its question", inGarden((garden) => { garden.say(1, old(garden).question); garden.answer("yes"); deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] }); }));
test("D1-2 a change from before the update: its code in another chat", inGarden((garden) => { const { code } = old(garden); garden.answer(`yes ${code}`, { chat: "S2" }); deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] }); }));
test("M12-1 started by the app: neither the word at the prompt nor the one at the end holds the code", inGarden((garden) => {
  const { code, question, summary } = hook.propose(garden.root, CHANGE.channel, { now: new Date() });
  const now = new Date(Date.now() + 1000).toISOString();
  garden.add({ type: "assistant", timestamp: now, message: { role: "assistant", content: [{ type: "text", text: question }] } });
  const run = (input) => spawnSync(process.execPath, [SUBJECT], { input: JSON.stringify({ session_id: "S1", transcript_path: garden.file(), ...input }), env: { ...process.env, CLAUDE_PROJECT_DIR: garden.root }, encoding: "utf8" }).stdout;
  const first = run({ hook_event_name: "UserPromptSubmit", prompt_id: "P1", prompt: "yes" });
  garden.add({ ...isTyped(0, "yes", "P1"), timestamp: now, sentAtMs: Date.parse(now) + 1 });
  const last = run({ hook_event_name: "Stop" });
  const plain = JSON.stringify(summary).slice(1, -1).replaceAll('\\"', '\\\\\\"');
  deepStrictEqual([garden.state().applied, first.includes(code), last.includes(code), [first, last].map((text) => text.includes(summary) || text.includes(plain) || text.includes(JSON.stringify(summary).slice(1, -1)))], [["channel"], false, false, [true, true]]);
}));
