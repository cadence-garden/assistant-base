// The top assistant answers a red question by a recorded permission, through the command. SUBJECT: units/command/index.mjs of the package.
import { deepStrictEqual } from "node:assert";
import { mkdirSync, symlinkSync } from "node:fs";
import { basename, join } from "node:path";
import { test } from "node:test";
import { ANSWER, ASSISTANT, COVERED_NOT, ELSEWHERE, ERROR, HELPER, MINE, NOT_MINE, NO_TOUCH, OTHER, RECORDED, RULES, SECOND, TOP, WORDS, WRITER, answersIn, byPermission, entry, inProject, isError, oneForm, question, recordsIn, rules, section, sha256, show, textsIn, without } from "./world.help.mjs";

const NO = "No, wait for me.";
const kinds = (value) => [...new Set(answersIn(value).map(({ decidedBy }) => decidedBy))].sort();

// Each case is wrong in one thing only: input, settings or file. Each is an error, nothing is changed, the question stays with the person.
// At the end the same question takes the right call, so a program that refuses everything does not pass.
const refused = (cases, look = () => {}) => (project) => {
  project.stations(WRITER, TOP);
  const { state, judgment } = project.atTop();
  const saved = JSON.stringify(project.saved());
  const seen = {}, why = {};
  for (const [name, { input = {}, prepare = () => {}, ...allowed }] of Object.entries(cases)) {
    project.allow(allowed);
    prepare(project);
    const result = project.call(TOP, "permission", byPermission(input));
    seen[name] = [...isError(result), JSON.stringify(project.saved()) === saved ? "nothing changed" : "something changed"];
    why[name] = String(result.answer?.error);
  }
  deepStrictEqual(seen, Object.fromEntries(Object.keys(cases).map((name) => [name, [...ERROR, "nothing changed"]])));
  look(why);
  const now = project.good(TOP, "status", { requestId: "q1" });
  deepStrictEqual([now.state, now.judgment], [state, judgment]);
  project.allow();
  deepStrictEqual(project.good(TOP, "permission", byPermission()).state, "answered");
};

// ---- N4 and N5: the words, and what a permission never covers ----

const says = (words) => ({ input: { permission: { id: "SP-1", words } } });
test("N4-1 the words are not the whole quotation", inProject(refused({
  "the first sentence of it": says("Yes — release the price list when the “checks” are green."),
  "all but the last word": says(WORDS.replace(", \u0434\u0430.", "")),
  "up to the first quotation mark inside": says(WORDS.slice(0, WORDS.indexOf('"'))),
  "another quotation in the section": says(ELSEWHERE),
  "the question of the assistant in quotation marks": says(ASSISTANT),
  "one word changed": says(WORDS.replace("green", "done")),
  "one letter small": says(WORDS.replace("Yes", "yes")),
  "no words": { input: { permission: { id: "SP-1" } } },
})));
const changed = section().replace("are green", "are done");
test("N4-2 the quotation in the file was changed: not in force, whatever words are given", inProject(refused({
  "the words as they were": { text: rules(changed, OTHER) },
  "the words as they are now": { text: rules(changed, OTHER), ...says(WORDS.replace("are green", "are done")) },
}, (why) => deepStrictEqual(Object.values(why).map((one) => one.includes("not in force: the words of SP-1 were changed")), [true, true]))));

const names = Object.keys(NO_TOUCH);
const unnamed = (why) => names.filter((name) => !why[name].includes(name));
test("N5-1 one of the five is true: the error names it", inProject(refused(
  Object.fromEntries(names.map((name) => [name, { input: { touches: { ...NO_TOUCH, [name]: true } } }])),
  (why) => deepStrictEqual(unnamed(why), []))));
test("N5-2 one of the five is missing, or neither true nor false: the error names it", inProject(refused({
  ...Object.fromEntries(names.map((name) => [name, { input: { touches: without(NO_TOUCH, name) } }])),
  "money is a text": { input: { touches: { ...NO_TOUCH, money: "false" } } },
  "access is null": { input: { touches: { ...NO_TOUCH, access: null } } },
}, (why) => deepStrictEqual(unnamed(why), []))));
test("N5-3 touches as a whole is missing; notCovered applies, or does not say", inProject(refused({
  "no touches": { input: { touches: undefined } },
  "applies is true": { input: { notCovered: { text: COVERED_NOT, applies: true } } },
  "applies is missing": { input: { notCovered: { text: COVERED_NOT } } },
  "applies is a text": { input: { notCovered: { text: COVERED_NOT, applies: "false" } } },
})));
test("N5-4 notCovered is missing or another text: the error shows the text of the section", inProject(refused({
  "missing": { input: { notCovered: undefined } },
  "a part of it": { input: { notCovered: { text: "- money of any kind", applies: false } } },
  "none": { input: { notCovered: { text: "none", applies: false } } },
}, (why) => deepStrictEqual(Object.values(why).map((one) => ["money of any kind", "the “old” list"].every((part) => oneForm(one).includes(part))), [true, true, true]))));
test("N5-5 a redReason that is none of the four: refused, and the person still answers it", inProject((project) => {
  project.stations(WRITER, TOP);
  const reasons = ["money", "protection", "security", "deletion", "irreversible", "policy"], seen = [];
  for (const redReason of reasons) {
    const { requestId } = project.atTop({ requestId: `q-${redReason}`, item: redReason, redReason });
    const saved = project.saved();
    const result = project.call(TOP, "permission", byPermission({ requestId }));
    deepStrictEqual(project.saved(), saved, redReason);
    seen.push([redReason, ...isError(result)]);
  }
  deepStrictEqual(seen, reasons.map((redReason) => [redReason, ...ERROR]));
  deepStrictEqual(project.good(TOP, "person", { requestId: "q-money", words: NO }).state, "answered");
  deepStrictEqual(project.good(TOP, "permission", byPermission({ requestId: project.atTop().requestId })).state, "answered");
}));

// ---- N1 to N3, N6, N8 ----

test("N1-1 a station with somebody above it: refused at Writer and at the asker; Top may", inProject((project) => {
  project.stations(HELPER, WRITER, TOP);
  const received = project.pass(project.good(HELPER, "ask", question()), WRITER);
  const saved = project.saved();
  deepStrictEqual([WRITER, HELPER].map((station) => isError(project.call(station, "permission", byPermission()))), [ERROR, ERROR]);
  deepStrictEqual(project.saved(), saved);
  project.pass(project.judge(WRITER, received, NOT_MINE), TOP);
  deepStrictEqual(isError(project.call(WRITER, "permission", byPermission())), ERROR, "after Writer has passed it on");
  deepStrictEqual(project.good(TOP, "permission", byPermission()).state, "answered");
}));
test("N2-1 the number is not in the settings, or twice", inProject(refused({
  "no key in the settings": { prepare: (project) => project.settings(undefined) },
  "an empty list": { entries: [] },
  "only SP-10 is there": { entries: [entry({ id: "SP-10" })] },
  "twice": { entries: [entry(), entry()] },
  "asked with SP-10, only SP-1 is there": { input: { permission: { id: "SP-10", words: WORDS } } },
})));
const outside = (file, link = false) => ({
  prepare(project) {
    project.write(join(project.beside, "permissions.md"), rules(section(), OTHER));
    if (link) symlinkSync(project.beside, join(project.root, "linked"), "junction");
    project.settings([entry({ file: file(project) })]);
  },
});
test("N2-2 the file is not there, cannot be read or lies outside the project", inProject(refused({
  "not there": { entries: [entry({ file: "docs/nothing.md" })] },
  "a folder": { entries: [entry({ file: "docs/folder" })], prepare: (project) => mkdirSync(join(project.root, "docs/folder"), { recursive: true }) },
  "outside through ..": outside((project) => `../${basename(project.beside)}/permissions.md`),
  "outside with its full path": outside((project) => join(project.beside, "permissions.md")),
  "outside through a linked folder": outside(() => "linked/permissions.md", true),
})));
const label = "**Words of the person:**";
const withMore = (more) => ({ text: rules(section({ more: `\n${more}\n` }), OTHER) });
test("N3-1 the section is not there or not whole, or it has ended", inProject(refused({
  "no section": { text: rules(OTHER) },
  "only SP-10 has these words": { text: rules(section({ id: "SP-10" })) },
  "two sections": { text: rules(section(), OTHER, section()) },
  "no line with the words": { text: rules(section().replace(label, "It was said:"), OTHER) },
  "the words twice": withMore(`${label} "${WORDS}"`),
  "no line with what is not covered": { text: rules(section({ not: COVERED_NOT }), OTHER) },
  "not covered twice": withMore("**Not covered:** none"),
  "ended": withMore("**Ended:** 2026-12-20"),
  "ended, behind a list sign": withMore("- **Ended:** 2026-12-20"),
})));
const open = "Yes, release the price list.";
test("N3-2 the quotation has no closing mark", inProject(refused({
  "the settings hold the sum of all that follows": { text: rules(section({ words: `${label} "${open}` }), OTHER), entries: [entry({ wordsSha256: sha256(open) })], ...says(open) },
})));
test("N6-1 a question without redReason: refused, `judge` with `mine` answers it", inProject((project) => {
  project.stations(WRITER, TOP);
  const received = project.atTop({ redReason: null });
  const saved = project.saved();
  deepStrictEqual(isError(project.call(TOP, "permission", byPermission())), ERROR);
  deepStrictEqual(project.saved(), saved);
  const { state, messages } = project.judge(TOP, received, MINE);
  deepStrictEqual([state, kinds(messages)], ["answered", ["assistant"]]);
  deepStrictEqual(project.good(TOP, "permission", byPermission({ requestId: project.atTop({ requestId: "q2" }).requestId })).state, "answered");
}));
test("N8-2 with permissions in the settings a red question is still not open to `mine`", inProject((project) => {
  project.stations(WRITER, TOP);
  const { judgment } = project.atTop();
  const saved = project.saved();
  deepStrictEqual([judgment.permitted.includes("mine"), isError(project.call(TOP, "judge", { requestId: "q1", inputDigest: judgment.inputDigest, ...MINE }))], [false, ERROR]);
  deepStrictEqual(project.saved(), saved);
}));
test("N0-1 the error names the reason: other faults, other words", inProject(refused({
  "settings": { entries: [] },
  "file": { entries: [entry({ file: "docs/nothing.md" })] },
  "section": { text: rules(OTHER) },
  "ended": withMore("**Ended:** 2026-12-20"),
  "words": says(ELSEWHERE),
  "touches": { input: { touches: { ...NO_TOUCH, money: true } } },
  "applies": { input: { notCovered: { text: COVERED_NOT, applies: true } } },
}, (why) => deepStrictEqual(new Set(Object.values(why)).size, 7))));
test("N0-2 the answer has the form of `judge`: without text or basis it is refused", inProject(refused({
  "no text": { input: { answer: { ...ANSWER, text: " " } } },
  "no basis": { input: { answer: without(ANSWER, "basis") } },
})));

// ---- M1, M2, M4, N9 ----

test("M2-1 (N9 too) the whole way down: every field in each return, in every record and in `status`; nowhere a person", inProject((project) => {
  project.stations(HELPER, WRITER, TOP);
  project.fromHelper();
  const before = Date.now();
  const top = project.good(TOP, "permission", byPermission());
  const at = Date.parse(answersIn(top)[0]?.at);
  deepStrictEqual([top.state, at >= before && at <= Date.now(), top.messages.map(({ to, kind, card }) => [to, kind, show(card.answer)])], ["answered", true, [[WRITER, "return", RECORDED]]]);
  const writer = project.pass(top, WRITER);
  deepStrictEqual([writer.state, writer.messages.map(({ to, kind, card }) => [to, kind, show(card.answer)])], ["answered", [[HELPER, "return", RECORDED]]]);
  const helper = project.pass(writer, HELPER);
  deepStrictEqual([helper.state, helper.goesOn.correction, show(helper.goesOn.answer)], ["answered", false, RECORDED]);
  const records = Object.entries(project.saved()).map(([name, text]) => [name, answersIn(text)]).filter(([, answers]) => answers.length);
  for (const [name, answers] of records) for (const answer of answers) deepStrictEqual(show(answer), RECORDED, name);
  const messages = records.filter(([name]) => name.includes("/messages/")).length;
  deepStrictEqual([messages, records.length - messages >= 3], [2, true], "two returns, and a record at each of the three stations");
  deepStrictEqual([TOP, WRITER, HELPER].map((station) => kinds(project.good(station, "status", { requestId: "q1" }))), [["permission"], ["permission"], ["permission"]]);
}));
test("M1-2 two askers of the same question at Top: both get the answer, and the same call again changes nothing", inProject((project) => {
  project.stations(WRITER, TOP, SECOND);
  project.atTop();
  deepStrictEqual(project.pass(project.good(SECOND, "ask", question({ requestId: "q2" })), TOP).linkedTo, "q1");
  const answered = project.good(TOP, "permission", byPermission());
  deepStrictEqual(answered.messages.map(({ to, kind, card }) => [to, kind, card.question.requestId, show(card.answer)]).sort(), [[SECOND, "return", "q2", RECORDED], [WRITER, "return", "q1", RECORDED]]);
  deepStrictEqual([WRITER, SECOND].map((station) => project.pass(answered, station).goesOn?.answer.text), [ANSWER.text, ANSWER.text]);
  const saved = project.saved();
  deepStrictEqual([project.good(TOP, "permission", byPermission()), project.saved()], [answered, saved]);
}));
test("M4-1 in the state ask-person", inProject((project) => {
  project.stations(WRITER, TOP);
  deepStrictEqual(project.judge(TOP, project.atTop(), NOT_MINE).state, "ask-person");
  const { state, messages } = project.good(TOP, "permission", byPermission());
  deepStrictEqual([state, messages.map(({ to, card }) => [to, show(card.answer)])], ["answered", [[WRITER, RECORDED]]]);
}));
// Top asks Second a red question of its own about the question of Writer. Gives the answer of Second to the call.
const askedBelow = (project) => {
  project.stations(WRITER, TOP, SECOND);
  const received = project.atTop({ redReason: null });
  const own = question({ requestId: "q2", upstreamRequestId: "q1", item: "old-list", question: "May the old list go out too?" });
  return project.pass(project.judge(TOP, received, { route: "missing", reason: "one thing is missing", question: own, to: SECOND }), SECOND);
};
test("M4-2 a red question that Top asked itself, below, about another one", inProject((project) => {
  askedBelow(project);
  const answered = project.good(TOP, "permission", byPermission({ requestId: "q2" }));
  deepStrictEqual([answered.state, show(answered.goesOn?.answer)], ["answered", RECORDED]);
  deepStrictEqual(project.good(TOP, "status", { requestId: "q1" }).state, "needs-judgment");
  for (const { to } of answered.messages) project.pass(answered, to);
}));
test("M4-3 the same after the chat below said \"not mine\": it is with Top again, and the permission answers it", inProject((project) => {
  const { state: back } = project.pass(project.judge(SECOND, askedBelow(project), NOT_MINE), TOP);
  const { state, goesOn } = project.good(TOP, "permission", byPermission({ requestId: "q2" }));
  deepStrictEqual([back, state, show(goesOn?.answer)], ["returned-not-mine", "answered", RECORDED]);
  deepStrictEqual(project.good(TOP, "status", { requestId: "q1" }).state, "needs-judgment");
}));
test("M6-1 merge, external and authority can be answered too; what is not covered may stand behind its label", inProject((project) => {
  project.stations(WRITER, TOP);
  project.allow({ text: rules(section({ not: "**Not covered:** none" }), OTHER) });
  const reasons = ["merge", "external", "authority"];
  deepStrictEqual(reasons.map((redReason) => {
    const { requestId } = project.atTop({ requestId: `q-${redReason}`, item: redReason, redReason });
    const { state, messages } = project.good(TOP, "permission", byPermission({ requestId, notCovered: { text: "none", applies: false } }));
    return [state, kinds(messages), oneForm(messages[0]?.card.answer.permission.notCovered.text)];
  }), reasons.map(() => ["answered", ["permission"], "none"]));
}));

// ---- M3: the words of a person count more ----

const heard = ({ goesOn }) => [goesOn?.answer.text, goesOn?.answer.decidedBy, goesOn?.correction];
test("M3-3 the person speaks later at Top: their words take its place down to Helper, as a correction", inProject((project) => {
  project.stations(HELPER, WRITER, TOP);
  project.fromHelper();
  const answered = project.good(TOP, "permission", byPermission());
  deepStrictEqual(heard(project.pass(project.pass(answered, WRITER), HELPER)), [ANSWER.text, "permission", false]);
  const corrected = project.good(TOP, "person", { requestId: "q1", words: NO });
  deepStrictEqual(corrected.messages.map(({ to, kind, card }) => [to, kind, card.answer.text, card.correction]), [[WRITER, "return", NO, true]]);
  deepStrictEqual(heard(project.pass(project.pass(corrected, WRITER), HELPER)), [NO, "person", true]);
}));
test("M3-4 the person speaks later at Writer: the same", inProject((project) => {
  project.stations(HELPER, WRITER, TOP);
  project.fromHelper();
  project.pass(project.pass(project.good(TOP, "permission", byPermission()), WRITER), HELPER);
  deepStrictEqual(heard(project.pass(project.good(WRITER, "person", { requestId: "q1", words: NO }), HELPER, "return")), [NO, "person", true]);
}));
test("M3-5 the person spoke first at Writer, and the two cross: their words stay, without a correction", inProject((project) => {
  project.stations(HELPER, WRITER, TOP);
  project.fromHelper();
  const spoken = project.good(WRITER, "person", { requestId: "q1", words: NO });
  const answered = project.good(TOP, "permission", byPermission());
  const down = project.pass(answered, WRITER).messages.filter(({ to }) => to === HELPER);
  deepStrictEqual(down.map(({ card }) => [card.answer.text, card.answer.decidedBy, card.correction]), [[NO, "person", false]]);
  deepStrictEqual(heard(project.pass(spoken, HELPER)), [NO, "person", false]);
  project.pass(spoken, TOP); // the word reaches Top as well, and is taken there
}));
test("M3-6 the person has answered at Top: a permission afterwards changes nothing", inProject((project) => {
  project.stations(WRITER, TOP);
  project.atTop();
  project.good(TOP, "person", { requestId: "q1", words: NO });
  const saved = project.saved();
  project.call(TOP, "permission", byPermission());
  deepStrictEqual([project.saved(), kinds(project.good(TOP, "status", { requestId: "q1" }))], [saved, ["person"]]);
  deepStrictEqual(project.good(TOP, "permission", byPermission({ requestId: project.atTop({ requestId: "q2", item: "another" }).requestId })).state, "answered");
}));

// ---- M5: one form of the words, and permission-entry ----

// The same words with other line breaks, and > at the beginning of the lines.
const OTHER_LINES = `${label}\n> "${WORDS.replace(" the price", "\n>   the price").replace(" 🙂", "\n> 🙂")}"`;
test("M5-1 permission-entry shows entry, words and what is not covered, and writes nothing", inProject((project) => {
  project.stations(WRITER, TOP);
  project.settings(undefined);
  const input = project.write("inputs/entry.json", JSON.stringify({ file: RULES, id: "SP-1" }));
  const before = project.files();
  const { code, answer } = project.run("permission-entry", input);
  deepStrictEqual([code, project.files()], [0, before]);
  deepStrictEqual(recordsIn(answer).filter((one) => Object.keys(one).sort().join() === "file,id,wordsSha256"), [entry()]);
  deepStrictEqual([WORDS, COVERED_NOT].map((text) => textsIn(answer).some((one) => oneForm(one).replace(/^"(.*)"$/, "$1") === oneForm(text))), [true, true]);
}));
test("M5-2 the printed entry passes, also when lines are broken in another way in the file and in the input", inProject((project) => {
  project.stations(WRITER, TOP);
  const print = () => recordsIn(project.good(undefined, "permission-entry", { file: RULES, id: "SP-1" })).find((one) => one.wordsSha256);
  const first = print();
  // Lines that end as on Windows, too.
  project.allow({ entries: [first], text: rules(section({ words: OTHER_LINES }), OTHER).replaceAll("\n", "\r\n") });
  deepStrictEqual(print(), first);
  project.atTop();
  const { state, messages } = project.good(TOP, "permission", byPermission({
    permission: { id: "SP-1", words: WORDS.replace(" are green", "\n> are  green") }, notCovered: { text: `\n${COVERED_NOT.replace("\n", "\r\n  ")} `, applies: false },
  }));
  deepStrictEqual([state, show(messages[0].card.answer)], ["answered", RECORDED]);
}));
