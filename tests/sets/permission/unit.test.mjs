// Returns that arrive at the unit `question`: N7, N8, and what goes on from there. UNIT: units/question/index.mjs of the package.
import { deepStrictEqual } from "node:assert";
import { resolve } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { ANSWER, HELPER, NOT_MINE, RECORDED, REFUSED, SECOND, TOP, WRITER, answersIn, inChats, permitted, question, returned, show, without } from "./world.help.mjs";

if (!process.env.UNIT) throw new Error("Set UNIT to the path of the unit `question`");
const program = await import(pathToFileURL(resolve(process.env.UNIT)));
const PERSON = { text: "No, wait.", basis: null, reversible: null, undo: null, sources: [], by: TOP, decidedBy: "person", at: "2026-12-27T10:31:00.000Z" };
const RED = question({ requestId: "q2", upstreamRequestId: "q1", item: "old-list", question: "May the old list go out too?" });
const missing = (to) => ({ route: "missing", reason: "one thing is missing", question: RED, to });

// Helper's red question was passed on to Top. Gives the call.
const passedOn = async (chats, changes) => (await chats.writerJudges(changes, NOT_MINE)).messages[0];
// After the refusals the question is still open, and the words of a person are taken.
const stillOpen = async (chats, from, call, id, open) => {
  const { state } = await chats.good(WRITER, "status", { requestId: id });
  const { state: after } = await chats.good(WRITER, "receive", { from, ...returned(call, PERSON) });
  deepStrictEqual([state, after], [open, "answered"]);
};

test("N7-1 a return by permission from a chat below: refused at Writer, the question stays open", inChats(program, async (chats) => {
  const [call] = (await chats.writerJudges({ redReason: null }, missing(SECOND))).messages;
  deepStrictEqual(await chats.receive(WRITER, SECOND, returned(call, permitted({ by: SECOND }))), REFUSED);
  deepStrictEqual(await chats.receive(WRITER, SECOND, returned(call, permitted())), REFUSED, "it says that Top answered, but Second sent it");
  await stillOpen(chats, SECOND, call, "q2", "asked");
}));
test("N7-2 the same at the top, which has nobody above", inChats(program, async (chats) => {
  const plain = await passedOn(chats, { redReason: null });
  const { judgment } = await chats.good(TOP, "receive", { from: WRITER, kind: "call", card: plain.card });
  const [call] = (await chats.good(TOP, "judge", { requestId: "q1", inputDigest: judgment.inputDigest, ...missing(SECOND) })).messages;
  deepStrictEqual(await chats.receive(TOP, SECOND, returned(call, permitted({ by: SECOND }))), REFUSED);
  deepStrictEqual([(await chats.good(TOP, "status", { requestId: "q2" })).state, (await chats.good(TOP, "receive", { from: SECOND, ...returned(call, PERSON) })).state], ["asked", "answered"]);
}));
test("N7-3 a return from above that lacks a field of M2: refused; the whole one is taken", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const whole = permitted();
  const lacking = [["permission", without(whole, "permission")], ["touches", without(whole, "touches")],
    ...["id", "file", "words", "wordsSha256", "notCovered"].map((name) => [name, { ...whole, permission: without(whole.permission, name) }]),
    ...Object.keys(whole.touches).map((name) => [name, { ...whole, touches: without(whole.touches, name) }])];
  const seen = [];
  for (const [name, answer] of lacking) seen.push([name, await chats.receive(WRITER, TOP, returned(call, answer))]);
  deepStrictEqual(seen, lacking.map(([name]) => [name, REFUSED]));
  deepStrictEqual((await chats.good(WRITER, "status", { requestId: "q1" })).state, "passed-on");
  const { state, messages } = await chats.good(WRITER, "receive", { from: TOP, ...returned(call, whole) });
  deepStrictEqual([state, messages.map(({ to, kind, card }) => [to, kind, show(card.answer)])], ["answered", [[HELPER, "return", RECORDED]]]);
}));
test("N7-4 a return from above that says itself that the permission does not cover it: refused", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const whole = permitted();
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, { ...whole, touches: { ...whole.touches, money: true } })), REFUSED, "money is true");
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, { ...whole, permission: { ...whole.permission, notCovered: { ...whole.permission.notCovered, applies: true } } })), REFUSED, "applies is true");
  await stillOpen(chats, TOP, call, "q1", "passed-on");
}));
test("N7-5 a return by permission from above to a question about money: refused", inChats(program, async (chats) => {
  const call = await passedOn(chats, { redReason: "money" });
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, permitted())), REFUSED);
  await stillOpen(chats, TOP, call, "q1", "passed-on");
}));
test("N7-6 a return by permission from above to a question without redReason: refused", inChats(program, async (chats) => {
  const call = await passedOn(chats, { redReason: null });
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, permitted())), REFUSED);
  await stillOpen(chats, TOP, call, "q1", "passed-on");
}));
test("N8-1 the answer of an assistant to a red question: refused, also when it carries a permission beside it", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, { ...ANSWER, sources: [], by: TOP, decidedBy: "assistant", at: PERSON.at })), REFUSED);
  deepStrictEqual(await chats.receive(WRITER, TOP, returned(call, permitted({ decidedBy: "assistant" }))), REFUSED);
  await stillOpen(chats, TOP, call, "q1", "passed-on");
}));
test("M1-1 two askers of the same question below Writer: the return goes down to both, whole", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const second = { ...structuredClone(call.card), question: question({ requestId: "q9" }), callback: { owner: "Second", address: SECOND, up: WRITER }, chain: [] };
  deepStrictEqual((await chats.good(WRITER, "receive", { from: SECOND, kind: "call", card: second })).linkedTo, "q1");
  const { messages } = await chats.good(WRITER, "receive", { from: TOP, ...returned(call, permitted()) });
  deepStrictEqual(messages.map(({ to, kind, card: { answer } }) => [to, kind, show(answer)]).sort(), [[HELPER, "return", RECORDED], [SECOND, "return", RECORDED]]);
}));
test("M3-1 the person's word at Helper came first: the return by permission changes nothing there, no correction", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const [down] = (await chats.good(WRITER, "receive", { from: TOP, ...returned(call, permitted()) })).messages;
  await chats.good(HELPER, "person", { requestId: "q1", words: "No, wait." });
  const { state, goesOn } = await chats.good(HELPER, "receive", { from: WRITER, kind: down.kind, card: down.card });
  deepStrictEqual([state, goesOn.answer.text, goesOn.answer.decidedBy, goesOn.correction], ["answered", "No, wait.", "person", false]);
}));
test("M3-2 the person's word came later: the same return by permission, arriving once more, does not take its place", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const late = { from: TOP, ...returned(call, permitted()) };
  await chats.good(WRITER, "receive", late);
  await chats.good(WRITER, "person", { requestId: "q1", words: "No, wait." });
  const { messages } = await chats.good(WRITER, "receive", late);
  deepStrictEqual(messages.filter(({ to }) => to === HELPER).map(({ card }) => [card.answer.text, card.answer.decidedBy, card.correction]), [["No, wait.", "person", true]]);
}));
test("N9-1 on the way down nobody turns it into the word of a person: return, goesOn and status", inChats(program, async (chats) => {
  const call = await passedOn(chats);
  const [down] = (await chats.good(WRITER, "receive", { from: TOP, ...returned(call, permitted()) })).messages;
  const end = await chats.good(HELPER, "receive", { from: WRITER, kind: down.kind, card: down.card });
  deepStrictEqual([end.state, end.goesOn.correction, show(end.goesOn.answer)], ["answered", false, RECORDED]);
  const status = [await chats.good(WRITER, "status", { requestId: "q1" }), await chats.good(HELPER, "status", { requestId: "q1" })];
  deepStrictEqual(status.map((one) => [...new Set(answersIn(one).map(({ decidedBy }) => decidedBy))]), [["permission"], ["permission"]]);
}));
