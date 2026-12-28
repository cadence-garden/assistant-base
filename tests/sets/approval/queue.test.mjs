// Words that wait in the queue of the app while the assistant works. Expected values come from N9, M9, N10 and N11 of card.md.
// The app writes `enqueue` when the person types, `dequeue` when it delivers, then the entry: its `timestamp` is the delivery, its `sentAtMs` the typing.
// In real records the own `enqueue` stands a little after `sentAtMs`: mostly 5 ms, at most 2.3 s. So it does here.
import { deepStrictEqual } from "node:assert";
import { test } from "node:test";
import { BOOKKEEPING, at, inGarden, isTyped } from "./world.help.mjs";

const ALL = "yes to all";
const line = (operation, minute, words, after = 5) => ({ type: "queue-operation", operation, timestamp: new Date(at(minute).getTime() + after).toISOString(), sessionId: "S1", ...(words === undefined ? {} : { content: words }) });
// The entry of words that were typed at one minute and delivered at another.
const delivered = (typed, minute, words, id, { sent = true } = {}) => isTyped(minute, words, id, { sentAtMs: sent ? at(typed).getTime() : undefined });
const inTurn = (minute, words) => ({ type: "attachment", timestamp: at(minute).toISOString(), attachment: { type: "queued_command", commandMode: "prompt", prompt: words, origin: { kind: "human" }, timestamp: at(minute).toISOString(), humanTurn: true } });
// The assistant works on: a call of a tool and its result, no text.
const works = (garden, minute) => {
  garden.assistant(minute, { type: "tool_use", id: `t${minute}`, name: "Read", input: { file_path: "page.md" } });
  garden.add({ type: "user", timestamp: at(minute).toISOString(), message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${minute}`, content: "a page" }] } });
};
// Delivery of a prompt at minute 6: the hook runs, the app writes the entry and its bookkeeping, the turn ends.
const arrives = (garden, words, entry) => { garden.prompt(6, words, { entry }); for (const one of BOOKKEEPING) garden.add(one); garden.stop(9); };
const NOTHING = (...waiting) => ({ applied: [], waiting });
const APPLIED = (...applied) => ({ applied, waiting: [] });

// ---- 1. An old yes: typed before the question was shown, delivered behind it
const FORMS = [["", {}, true], [", and its entry has no time of typing", { sent: false }, true], [", and the queue does not hold the words", {}, false], [", and neither is there", { sent: false }, false]];
for (const [number, [name, form, words]] of FORMS.entries()) test(`Q1-${number + 1} yes typed before the question was shown, delivered after it${name}: nothing is applied`, inGarden((garden) => {
  const { question } = garden.propose("channel");
  garden.say(1, "I look at the page.");
  garden.add(line("enqueue", 2, words ? "yes" : undefined));
  works(garden, 2.5);
  garden.say(3, question);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(2, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("Q1-5 the same when the change was proposed only after the yes was typed", inGarden((garden) => {
  garden.add(line("enqueue", 2, "yes"));
  garden.say(4, garden.propose("channel", 3).question);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(2, 6, "yes", "P1"));
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
test("Q1-6 the same with yes to all", inGarden((garden) => {
  const [one, two] = [garden.propose("channel"), garden.propose("folder")];
  garden.add(line("enqueue", 2, ALL));
  garden.say(3, `${one.question}\n\n${two.question}`);
  garden.add(line("dequeue", 6));
  arrives(garden, ALL, delivered(2, 6, ALL, "P1"));
  deepStrictEqual(garden.state(), NOTHING("channel", "folder"));
}));
test("Q1-7 the old yes is used up; a new one is taken", inGarden((garden) => {
  const { question } = garden.propose("channel");
  garden.add(line("enqueue", 2, "yes"));
  garden.say(3, question);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(2, 6, "yes", "P1"));
  const first = garden.state(9);
  garden.say(10, question);
  garden.answer("ok", { id: "P2", minute: 11 });
  deepStrictEqual([first, garden.state(15)], [NOTHING("channel"), APPLIED("channel")]);
}));

// ---- 2. A stop that was typed after the yes, but whose line stands before the entry of the yes
const crossed = (name, word, stop, inFront, changes = ["channel"], own = word) => test(name, inGarden((garden) => {
  garden.say(3, changes.map((change) => garden.propose(change).question).join("\n\n"));
  garden.add(line("enqueue", 4, own));
  garden.add(line("enqueue", 5, stop));
  for (const one of inFront) garden.add(one);
  arrives(garden, word, delivered(4, 6, word, "P1"));
  deepStrictEqual(garden.state(), NOTHING(...changes));
}));
const REMOVED = (words) => ({ ...line("remove", 6, words), reason: "absorbed_mid_turn" });
crossed("Q2-1 yes, then stop; the app writes the stop first, as a message within the turn: not applied", "yes", "stop", [REMOVED("stop"), inTurn(6, "stop"), line("dequeue", 6)]);
crossed("Q2-2 the same, the stop as an entry of its own", "yes", "stop", [REMOVED("stop"), delivered(5, 6, "stop", "P0"), line("dequeue", 6)]);
crossed("Q2-3 yes, then stop; only the yes is delivered, the stop still waits: not applied", "yes", "stop", [line("dequeue", 6)]);
crossed("Q2-4 the same, and the queue does not hold the words of the stop", "yes", undefined, [line("dequeue", 6)]);
crossed("Q2-5 yes, then no, written first", "yes", "no", [REMOVED("no"), inTurn(6, "no"), line("dequeue", 6)]);
crossed("Q2-6 yes to all, then no, written first", ALL, "no", [REMOVED("no"), inTurn(6, "no"), line("dequeue", 6)], ["channel", "folder"]);
crossed("Q2-7 yes to all, then stop, which still waits", ALL, "stop", [line("dequeue", 6)], ["channel", "folder"]);
test("Q2-8 a guarded call in the middle of the turn sees it too", inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  for (const one of [line("enqueue", 4, "yes"), line("enqueue", 5, "stop"), line("dequeue", 6)]) garden.add(one);
  garden.prompt(6, "yes", { entry: delivered(4, 6, "yes", "P1") });
  garden.guarded();
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));

// ---- 3. The good way: the question first, then the yes, delivered later
// The fourth form is left out: nothing tells there when the words were typed, so a hook may ask once more.
for (const [number, [name, form, words]] of FORMS.slice(0, 3).entries()) test(`Q3-${number + 1} yes typed after the question, while the assistant still works${name}: applied`, inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  garden.add(line("enqueue", 4, words ? "yes" : undefined));
  works(garden, 5);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(4, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));
test("Q3-4 the same with yes to all", inGarden((garden) => {
  garden.say(3, `${garden.propose("channel").question}\n\n${garden.propose("folder").question}`);
  garden.add(line("enqueue", 4, ALL));
  works(garden, 5);
  garden.add(line("dequeue", 6));
  arrives(garden, ALL, delivered(4, 6, ALL, "P1"));
  deepStrictEqual(garden.state(), APPLIED("channel", "folder"));
}));
test("Q3-5 what a program put into the queue after the yes does not hold it, also when it still waits", inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  for (const one of [line("enqueue", 4, "yes"), line("enqueue", 5, '<task-notification from="x">stop</task-notification>'), line("dequeue", 6)]) garden.add(one);
  arrives(garden, "yes", delivered(4, 6, "yes", "P1"));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));
test("Q3-6 an old message from the queue, delivered long before the question, changes nothing", inGarden((garden) => {
  garden.add(line("enqueue", 0.2, "stop"));
  garden.add(line("dequeue", 0.4));
  garden.add(delivered(0.2, 0.4, "stop", "P0"));
  garden.say(3, garden.propose("channel").question);
  garden.add(line("enqueue", 4, "yes"));
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(4, 6, "yes", "P1"));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));
for (const [number, words] of ["yes", undefined].entries()) test(`Q3-${number + 7} the usual yes, delivered at once; its own line in the queue comes 2 seconds after the typing${words ? "" : " and has no words"}: applied`, inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  garden.add(line("enqueue", 6, words, 2000));
  garden.add(line("dequeue", 6, undefined, 2001));
  arrives(garden, "yes", delivered(6, 6.04, "yes", "P1"));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));
for (const [number, word] of ["yes", ALL].entries()) test(`Q6-${number + 1} neither the entry nor the queue says when "${word}" was typed: no approval, the question stays open, and the assistant is told`, inGarden((garden) => {
  const { question, summary } = garden.propose("channel");
  garden.say(3, question);
  arrives(garden, word, delivered(6, 6, word, "P1", { sent: false }));
  deepStrictEqual([garden.state(), garden.heard().includes(summary)], [NOTHING("channel"), true]);
}));
test("Q4-1 a yes that still waits in the queue is no approval, also when the hook has heard of it", inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  garden.add(line("enqueue", 4, "yes"));
  garden.prompt(4.5, "yes", { entry: null });
  garden.guarded(5);
  garden.stop(6);
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));

// ---- 5. More forms of the same, after the second look of the acceptance
test("Q5-1 yes typed before the change was proposed, delivered after it, and the queue does not hold the words: nothing is applied", inGarden((garden) => {
  garden.add(line("enqueue", 2));
  garden.say(4, garden.propose("channel", 3).question);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(2, 6, "yes", "P1"));
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
for (const [number, words] of ["stop", undefined].entries()) test(`Q5-${number + 2} the yes has left the queue, and a stop${words ? "" : " without its words"} enters it before the entry of the yes is written: not applied`, inGarden((garden) => {
  garden.say(3, garden.propose("channel").question);
  for (const one of [line("enqueue", 4, "yes"), line("dequeue", 5.8), line("enqueue", 5.9, words)]) garden.add(one);
  arrives(garden, "yes", delivered(4, 6, "yes", "P1"));
  deepStrictEqual(garden.state(), NOTHING("channel"));
}));
crossed("Q5-4 yes, then stop, both without words in the queue; only the yes is delivered: not applied", "yes", undefined, [line("dequeue", 6)], ["channel"], undefined);
for (const [number, [name, form, words]] of FORMS.slice(0, 3).entries()) test(`Q5-${number + 5} an older yes was delivered long before the question; the new one${name}: applied`, inGarden((garden) => {
  const own = words ? "yes" : undefined;
  for (const one of [line("enqueue", 0.2, own), line("dequeue", 0.4), delivered(0.2, 0.4, "yes", "P0", form)]) garden.add(one);
  garden.say(3, garden.propose("channel").question);
  garden.add(line("enqueue", 4, own));
  works(garden, 5);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(4, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));

// ---- 7. Messages of another session are delivered before and after the question, and only then the yes
const PEER = (words) => `<cross-session-message from="x">${words}</cross-session-message>`;
const fromPeer = (minute, words, id) => isTyped(minute, PEER(words), id, { origin: { kind: "peer" }, turnOrigin: "peer", isMeta: true, sentAtMs: undefined });
for (const [part, when, minute] of [[0, "before", 2], [3, "after", 4]]) for (const [number, [name, form, words]] of FORMS.slice(0, 3).entries()) test(`Q7-${part + number + 1} a message of another session, the question, one more such message, then the yes, typed ${when} the question${name}: ${when === "before" ? "nothing is applied" : "applied"}`, inGarden((garden) => {
  const { question } = garden.propose("channel");
  const yes = line("enqueue", minute, words ? "yes" : undefined);
  garden.add(line("enqueue", 1, PEER("one")));
  garden.add(line("enqueue", 1.5, PEER("two")));
  if (when === "before") garden.add(yes);
  garden.add(line("dequeue", 2.5));
  garden.add(fromPeer(2.5, "one", "P5"));
  garden.say(3, question);
  if (when === "after") garden.add(yes);
  garden.add(line("dequeue", 5));
  garden.add(fromPeer(5, "two", "P6"));
  works(garden, 5.5);
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(minute, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), when === "before" ? NOTHING("channel") : APPLIED("channel"));
}));
// The same with a message that was taken out of the queue (`remove`) before the question, and one that still waits behind it.
for (const [part, when, minute, forms] of [[6, "before", 2, FORMS], [10, "after", 4, FORMS.slice(0, 3)]]) for (const [number, [name, form, words]] of forms.entries()) test(`Q7-${part + number + 1} a message of another session is taken out of the queue, the question, one more such message waits; the yes was typed ${when} the question${name}: ${when === "before" ? "nothing is applied" : "applied"}`, inGarden((garden) => {
  const { question } = garden.propose("channel");
  const yes = line("enqueue", minute, words ? "yes" : undefined);
  if (when === "before") garden.add(yes);
  garden.add(line("enqueue", 2.2, PEER("one")));
  garden.add({ ...line("remove", 2.5, PEER("one")), reason: "absorbed_mid_turn" });
  garden.add({ type: "attachment", timestamp: at(2.5).toISOString(), attachment: { type: "queued_command", commandMode: "prompt", prompt: PEER("one"), origin: { kind: "peer" }, timestamp: at(2.5).toISOString() } });
  garden.say(3, question);
  if (when === "after") garden.add(yes);
  garden.add(line("enqueue", 5, PEER("two")));
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(minute, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), when === "before" ? NOTHING("channel") : APPLIED("channel"));
}));
test("Q6-3 the answer names the key of the change: it counts also when nothing says when it was typed", inGarden((garden) => {
  const { code, question } = garden.propose("channel");
  garden.say(3, question);
  arrives(garden, `yes ${code}`, delivered(6, 6, `yes ${code}`, "P1", { sent: false }));
  deepStrictEqual(garden.state(), APPLIED("channel"));
}));
for (const [part, when, minute, forms] of [[13, "before", 2, FORMS], [17, "after", 4, FORMS.slice(0, 3)]]) for (const [number, [name, form, words]] of forms.entries()) test(`Q7-${part + number + 1} a message of another session starts a turn of its own, the question is shown in it, a second message enters the queue; the yes was typed ${when} the question${name}: ${when === "before" ? "nothing is applied" : "applied"}`, inGarden((garden) => {
  const { question } = garden.propose("channel");
  const yes = line("enqueue", minute, words ? "yes" : undefined);
  garden.add(line("enqueue", 1.5, PEER("one")));
  if (when === "before") garden.add(yes);
  garden.add(line("dequeue", 2.5));
  garden.add(fromPeer(2.5, "one", "P5"));
  garden.say(3, question);
  if (when === "after") garden.add(yes);
  garden.add(line("enqueue", 5, PEER("two")));
  garden.add(line("dequeue", 6));
  arrives(garden, "yes", delivered(minute, 6, "yes", "P1", form));
  deepStrictEqual(garden.state(), when === "before" ? NOTHING("channel") : APPLIED("channel"));
}));
