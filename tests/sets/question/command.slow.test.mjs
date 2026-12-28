// The command as a process. Expected values come from card.md, those about questions from the card of `question`.
import { deepStrictEqual } from "node:assert";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { ERROR, HELPER, MESSAGES, MINE, NOT_MINE, SECOND, STATIONS, TOP, WORDS, WRITER, inProject, isError, placeIn, question, says, sha256 } from "./world.help.mjs";

const ANSWER = ["conflict", "goesOn", "judgment", "linkedTo", "messages", "requestId", "state"];
const fields = (one) => Object.keys(one ?? {}).sort();
const inTime = (text, before, after) => typeof text === "string" && Date.parse(text) >= before && Date.parse(text) <= after;

test("M1-1 station saves below .cadence/questions, not among the messages; the same words again change nothing", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  deepStrictEqual([Object.keys(saved).length > 0, Object.keys(saved).every((name) => name.startsWith(".cadence/questions/") && !name.startsWith(MESSAGES))], [true, true]);
  project.stations(HELPER);
  deepStrictEqual(project.files(".cadence/"), saved);
}));
test("M1-2 a part of the station is missing: error each time, nothing is saved", inProject((project) => {
  for (const part of ["owner", "address", "up", "down"]) deepStrictEqual([part, ...isError(project.station(HELPER, { [part]: undefined }))], [part, ...ERROR]);
  deepStrictEqual(project.files(".cadence/"), {});
}));
test("M1-3 example/helper and example-helper are two stations", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  project.good(undefined, "station", { ...STATIONS[HELPER], owner: "Another", address: "example-helper" });
  const now = project.files(".cadence/");
  deepStrictEqual(Object.fromEntries(Object.keys(saved).map((name) => [name, now[name]])), saved);
  deepStrictEqual([HELPER, "example-helper"].map((station) => project.good(station, "ask", question()).messages[0].card.callback.owner), ["Helper", "Another"]);
}));

test("M2-1 who asks and who is above come from the station", inProject((project) => {
  project.stations(HELPER);
  const [message] = project.good(undefined, "ask", question()).messages;
  deepStrictEqual([message.to, message.card.callback], [WRITER, { owner: "Helper", address: HELPER, up: WRITER }]);
}));
test("M2-2 who may be asked comes from the station: the one above, nobody who already is on the way", inProject((project) => {
  const { judgment } = project.good(WRITER, "receive", project.asked());
  deepStrictEqual(judgment.targets.map(({ address }) => address), [TOP]);
  project.stations(TOP);
  const passed = project.judge(WRITER, { requestId: "q1", judgment }, { ...NOT_MINE });
  const top = project.good(TOP, "receive", placeIn(passed.messages[0].send));
  deepStrictEqual([top.state, top.judgment.targets], ["needs-judgment", []]);
}));
test("M2-3 the time is that of the computer", inProject((project) => {
  const place = project.asked();
  const before = Date.now();
  const received = project.good(WRITER, "receive", place);
  const between = Date.now();
  const [passed] = project.judge(WRITER, received, NOT_MINE).messages;
  const [back] = project.good(WRITER, "person", { requestId: "q1", words: "On 2 March." }).messages.filter(({ kind }) => kind === "return");
  deepStrictEqual([inTime(passed.card.chain[0].receivedAt, before, between), inTime(back.card.answer.at, between, Date.now())], [true, true]);
}));

test("M3-1 the message lies whole at the place that `send` names, under its sum", inProject((project) => {
  project.stations(HELPER);
  const [{ send, ...message }] = project.good(undefined, "ask", question()).messages;
  const place = placeIn(send);
  const text = project.read(place);
  deepStrictEqual(text === "no such file", false, "no message lies there");
  const saved = JSON.parse(text);
  deepStrictEqual({ to: saved.to, kind: saved.kind, card: saved.card }, message);
  deepStrictEqual([place.startsWith(`${MESSAGES}${sha256(text)}`), Object.keys(project.files(MESSAGES))], [true, [place]]);
}));
test("M3-2 `send` is one line with kind, number, place and sum, and without the words of the question", inProject((project) => {
  project.stations(HELPER);
  const [{ send }] = project.good(undefined, "ask", question({ requestId: "price-7" })).messages;
  deepStrictEqual([/[\r\n]/.test(send), send.includes("call"), send.includes("price-7"), send.includes(sha256(project.read(placeIn(send)))), send.includes(WORDS)], [false, true, true, true, false]);
}));

test("M4-1 the sender that stands in the message counts: the answer goes back to the asker", inProject((project) => {
  const received = project.good(WRITER, "receive", project.asked());
  const answered = project.judge(WRITER, received, MINE);
  deepStrictEqual([received.judgment.card.callback.address, answered.state, answered.messages.map(({ to, kind }) => [to, kind])], [HELPER, "answered", [[HELPER, "return"]]]);
}));
test("M4-2 an answer from a chat that was never asked counts for nothing: error, nothing is saved", inProject((project) => {
  const received = project.good(WRITER, "receive", project.asked());
  const { send } = project.judge(WRITER, received, MINE).messages[0];
  const saved = JSON.parse(project.read(placeIn(send)));
  // The same answer, with every word about the sender changed. The sum is right, so only the sender is wrong.
  const text = JSON.stringify(Object.fromEntries(Object.entries(saved).map(([name, value]) => [name, name === "card" || name === "to" ? value : JSON.parse(JSON.stringify(value).replaceAll(WRITER, SECOND))])));
  const name = placeIn(send).slice(MESSAGES.length).replace(/^[0-9a-f]{64}/, sha256(text));
  project.write(`${MESSAGES}${name}`, text);
  const files = project.files(".cadence/");
  deepStrictEqual(isError(project.call(HELPER, "receive", `${MESSAGES}${name}`)), ERROR);
  deepStrictEqual(project.files(".cadence/"), files);
}));

test("M5-1 every field of the answer comes out, and a message has only `send` more", inProject((project) => {
  project.stations(HELPER, WRITER);
  const asked = project.good(HELPER, "ask", question());
  deepStrictEqual([fields(asked), fields(asked.messages[0])], [ANSWER, ["card", "kind", "send", "to"]]);
  const received = project.good(WRITER, "receive", placeIn(asked.messages[0].send));
  deepStrictEqual([fields(received), fields(received.judgment)], [ANSWER, ["card", "inputDigest", "nested", "permitted", "targets", "unread"]]);
}));
test("M5-2 status: all open questions without a file, one question with its number", inProject((project) => {
  project.stations(HELPER);
  project.good(HELPER, "ask", question());
  project.good(HELPER, "ask", question({ requestId: "q2", question: "Who changes it?" }));
  const list = project.good(HELPER, "status");
  deepStrictEqual(list.map(({ requestId, state }) => [requestId, state]).sort(), [["q1", "asked"], ["q2", "asked"]]);
  const one = project.good(HELPER, "status", { requestId: "q2" });
  deepStrictEqual([one.requestId, one.state], ["q2", "asked"]);
}));
test("M5-3 person: the words go down to the asker as they were said", inProject((project) => {
  project.good(WRITER, "receive", project.asked());
  const { state, messages } = project.good(WRITER, "person", { requestId: "q1", words: "On 2 March." });
  deepStrictEqual([state, messages.map(({ to, kind, card }) => [to, kind, card.answer.text, card.answer.decidedBy])], ["answered", [[HELPER, "return", "On 2 March.", "person"]]]);
}));
test("M5-4 cancel: the station that was asked hears it", inProject((project) => {
  project.good(WRITER, "receive", project.asked());
  const { state, messages } = project.good(HELPER, "cancel", { requestId: "q1", reason: "not needed any more" });
  deepStrictEqual([state, messages.map(({ to, kind }) => [to, kind])], ["cancelled", [[WRITER, "cancel"]]]);
  deepStrictEqual(project.good(WRITER, "receive", placeIn(messages[0].send)).state, "cancelled");
}));
test("M5-5 gone: the question goes to the successor", inProject((project) => {
  project.asked();
  const { state, messages } = project.good(HELPER, "gone", { requestId: "q1", address: WRITER, seen: "archived", successor: SECOND });
  deepStrictEqual([state, messages.map(({ to, kind }) => [to, kind])], ["asked", [[SECOND, "call"]]]);
}));
test("M5-6 an error of `question` is an error of the command, and nothing is saved", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  deepStrictEqual(isError(project.call(HELPER, "ask", question({ sourcesChecked: [] }))), ERROR);
  deepStrictEqual(project.files(".cadence/"), saved);
}));

test("M6-1 a chat that is added below later may be asked", inProject((project) => {
  project.good(WRITER, "receive", project.asked());
  const targets = () => project.good(WRITER, "status", { requestId: "q1" }).judgment.targets.map(({ address }) => address).sort();
  const before = targets();
  project.good(undefined, "station", { ...STATIONS[WRITER], down: [HELPER, SECOND] });
  deepStrictEqual([before, targets()], [[TOP], [SECOND, TOP]]);
}));
test("M6-2 another owner for a known address: error, nothing changes", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  deepStrictEqual(isError(project.station(HELPER, { owner: "Somebody" })), ERROR);
  deepStrictEqual(project.files(".cadence/"), saved);
}));
test("M6-3 another chat above for a known address: error, also together with a new chat below; nothing changes", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  deepStrictEqual([isError(project.station(HELPER, { up: TOP })), isError(project.station(HELPER, { up: null, down: [SECOND] }))], [ERROR, ERROR]);
  deepStrictEqual(project.files(".cadence/"), saved);
}));

test("N1-1 ask before the station is known: the error names `station`, nothing is saved", inProject((project) => {
  const result = project.call(undefined, "ask", question());
  deepStrictEqual([isError(result), says(result, "station")], [ERROR, [true]]);
  deepStrictEqual(project.files(".cadence/"), {});
}));
test("N1-2 the named station is not known, another one is: the error names `station`, nobody else asks", inProject((project) => {
  project.stations(HELPER);
  const saved = project.files(".cadence/");
  const result = project.call(SECOND, "ask", question());
  deepStrictEqual([isError(result), says(result, "station")], [ERROR, [true]]);
  deepStrictEqual(project.files(".cadence/"), saved);
}));
test("N2-1 two stations and none named: the error lists both addresses, nothing is saved", inProject((project) => {
  project.stations(HELPER, WRITER);
  const saved = project.files(".cadence/");
  const result = project.call(undefined, "ask", question());
  deepStrictEqual([isError(result), says(result, HELPER, WRITER)], [ERROR, [true, true]]);
  deepStrictEqual(project.files(".cadence/"), saved);
}));
test("N2-2 two stations: each one that is named asks for itself", inProject((project) => {
  project.stations(HELPER, WRITER);
  deepStrictEqual([HELPER, WRITER].map((station) => project.good(station, "ask", question()).messages.map(({ to, card }) => [card.callback.address, to])), [[[HELPER, WRITER]], [[WRITER, TOP]]]);
}));

test("N3-1 one letter of the message was changed: error, nothing is saved; with the right words it is taken", inProject((project) => {
  const place = project.asked();
  const right = project.read(place);
  project.write(place, right.replace("price list change", "price lisp change"));
  const saved = project.files(".cadence/");
  deepStrictEqual(isError(project.call(WRITER, "receive", place)), ERROR);
  deepStrictEqual(project.files(".cadence/"), saved);
  project.write(place, right);
  deepStrictEqual(project.good(WRITER, "receive", place).state, "needs-judgment");
}));
test("N4-1 a message for another station: the error names the right address, nothing is saved", inProject((project) => {
  const place = project.asked();
  project.stations(TOP);
  const saved = project.files(".cadence/");
  const result = project.call(TOP, "receive", place);
  deepStrictEqual([isError(result), says(result, WRITER)], [ERROR, [true]]);
  deepStrictEqual(project.files(".cadence/"), saved);
}));
// The message itself is right each time, only the place is wrong.
const elsewhere = (to, words = (_project, name) => name) => (project) => {
  const place = project.asked();
  const name = `${to}${place.slice(MESSAGES.length)}`;
  project.write(name, project.read(place));
  const saved = project.files();
  deepStrictEqual(isError(project.call(WRITER, "receive", words(project, name))), ERROR);
  deepStrictEqual(project.files(), saved);
};
test("N5-1 a message in another folder: error, nothing is saved", inProject(elsewhere("inbox/")));
test("N5-2 a way out through ..: error", inProject(elsewhere("inbox/", (_project, name) => `${MESSAGES}../../../${name}`)));
test("N5-3 another folder with its full path: error", inProject(elsewhere("inbox/", (project, name) => join(project.root, name))));
test("N5-4 a folder beside it whose name begins the same: error", inProject(elsewhere(".cadence/questions/messages-old/")));

test("N6-1 stopped after the question was saved, before its message was: ask again gives the same answer and the message", inProject((project) => {
  project.stations(HELPER);
  const first = project.good(HELPER, "ask", question());
  const place = placeIn(first.messages[0].send);
  const text = project.read(place);
  project.remove(place);
  deepStrictEqual(project.good(HELPER, "ask", question()), first);
  deepStrictEqual(project.read(place), text);
}));
test("N6-2 the same for a judgment", inProject((project) => {
  const received = project.good(WRITER, "receive", project.asked());
  const first = project.judge(WRITER, received, NOT_MINE);
  const place = placeIn(first.messages[0].send);
  const text = project.read(place);
  project.remove(place);
  deepStrictEqual(project.judge(WRITER, received, NOT_MINE), first);
  deepStrictEqual(project.read(place), text);
}));
test("N7-1 nothing outside .cadence/questions changes, the input files included", inProject((project) => {
  const names = [STATIONS[HELPER], STATIONS[WRITER], question()].map((input, index) => project.write(`given/${index}.json`, JSON.stringify(input)));
  const before = project.outside();
  project.run("station", names[0]);
  project.run("station", names[1]);
  const { answer } = project.run("ask", names[2], "--station", HELPER);
  const { code } = project.run("receive", placeIn(answer?.messages?.[0]?.send), "--station", WRITER);
  deepStrictEqual([code, project.outside()], [0, before]);
}));
test("N8-1 the words of a question stand in no file name and not on the standard error", inProject((project) => {
  project.stations(HELPER, WRITER);
  const seen = [project.call(HELPER, "ask", question())];
  seen.push(project.call(WRITER, "receive", placeIn(seen[0].answer?.messages?.[0]?.send)));
  deepStrictEqual([seen.map(({ code }) => code), seen.map(({ stderr }) => /price list|price-list/i.test(stderr)), Object.keys(project.files(".cadence/")).filter((name) => /price.?list/i.test(name))], [[0, 0], [false, false], []]);
}));
test("N8-2 nor when the question is refused, or the file is no JSON", inProject((project) => {
  project.stations(HELPER);
  const refused = project.call(HELPER, "ask", question({ sourcesChecked: [] }));
  const broken = project.run("ask", project.write("inputs/broken.json", `${WORDS} {`), "--station", HELPER);
  deepStrictEqual([refused, broken].map((one) => [isError(one), /When does|price list/i.test(one.stderr)]), [[ERROR, false], [ERROR, false]]);
}));

test("E1-1 the first example: asked, one message to example/writer with its `send`", inProject((project) => {
  project.stations(HELPER);
  const { state, messages } = project.good(undefined, "ask", question());
  deepStrictEqual([state, messages.map(({ to, kind, send }) => [to, kind, typeof send])], ["asked", [[WRITER, "call", "string"]]]);
}));
test("E2-1 the second example: needs-judgment, with what `question` offers", inProject((project) => {
  const { requestId, state, messages, judgment } = project.good(WRITER, "receive", project.asked());
  deepStrictEqual([requestId, state, messages, judgment.permitted, judgment.card.question], ["q1", "needs-judgment", [], ["mine", "not-mine", "missing"], question()]);
}));
test("E3-1 three stations, there and back; the asker goes on once", inProject((project) => {
  const place = project.asked();
  project.stations(TOP);
  const up = project.judge(WRITER, project.good(WRITER, "receive", place), NOT_MINE);
  deepStrictEqual([up.state, up.messages.map(({ to, kind }) => [to, kind])], ["passed-on", [[TOP, "call"]]]);
  const answered = project.judge(TOP, project.good(TOP, "receive", placeIn(up.messages[0].send)), MINE);
  deepStrictEqual([answered.state, answered.messages.map(({ to, kind }) => [to, kind])], ["answered", [[WRITER, "return"]]]);
  const down = project.good(WRITER, "receive", placeIn(answered.messages[0].send));
  deepStrictEqual([down.state, down.messages.map(({ to, kind }) => [to, kind])], ["answered", [[HELPER, "return"]]]);
  const last = placeIn(down.messages[0].send);
  const end = project.good(HELPER, "receive", last);
  deepStrictEqual([end.state, end.messages, end.goesOn.blockedStep, end.goesOn.checkpointRef, end.goesOn.answer.text, end.goesOn.correction], ["answered", [], "write the page", "docs/page.md", "On 1 March.", false]);
  const saved = project.files(".cadence/");
  deepStrictEqual(project.good(HELPER, "receive", last), end);
  deepStrictEqual([project.files(".cadence/"), project.good(HELPER, "status")], [saved, []]);
}));
test("E5-1 ask twice with the same file: the same answer, one question", inProject((project) => {
  project.stations(HELPER);
  const first = project.good(HELPER, "ask", question());
  const saved = project.files(".cadence/");
  deepStrictEqual(project.good(HELPER, "ask", question()), first);
  deepStrictEqual([project.files(".cadence/"), project.good(HELPER, "status").length], [saved, 1]);
}));

const inGit = (ignore, warned) => inProject((project) => {
  project.write(".gitignore", ignore);
  deepStrictEqual(spawnSync("git", ["init", "--quiet"], { cwd: project.root, windowsHide: true }).status, 0);
  project.stations(HELPER);
  const { code, answer, stderr } = project.call(undefined, "ask", question());
  deepStrictEqual([code, answer.state, /\.cadence[\\/]+questions/.test(stderr)], [0, "asked", warned]);
});
test("D1-1 the folder is not ignored: a word on the standard error names it, and the question goes out", inGit("node_modules/\n", true));
test("D1-2 the folder is ignored: no word", inGit(".cadence/questions/\n", false));
test("D1-3 the folder above is ignored: no word", inGit("/.cadence/\n", false));
