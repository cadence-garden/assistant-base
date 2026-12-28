// A question belongs to a state: N12 of card.md. Expected values come from the card.
import { deepStrictEqual } from "node:assert";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CHANGE, inGarden } from "./world.help.mjs";

const RULE = (pattern, more = {}) => ({ op: "waiver-add", key: "soleWriter.allow", pattern, expires: "2026-12-20", reason: "an example", ...more });
const NOTHING = (...waiting) => ({ applied: [], waiting });
// Another change of the settings, after the question was shown.
const meanwhile = (garden, change) => { const config = garden.config(); change(config); garden.setConfig(config); };
const other = (config) => { config.rulesCard = { writeChannel: "another Writer" }; };

test("N12-1 the very place was changed since the question: nothing is applied, the change waits with a fresh key, and the assistant is told", inGarden((garden) => {
  const { code, question, summary } = garden.propose("channel");
  garden.say(1, question);
  meanwhile(garden, other);
  garden.answer("yes");
  const waiting = garden.waiting();
  deepStrictEqual([garden.state(), garden.config().rulesCard.writeChannel, waiting.length, waiting[0]?.code !== code, garden.heard().includes(summary)], [NOTHING("channel"), "another Writer", 1, true, true]);
}));
test("N12-2 after that neither the old question nor the old key approves anything; the question asked again does", inGarden((garden) => {
  const { code, question } = garden.propose("channel");
  garden.say(1, question);
  meanwhile(garden, other);
  garden.answer("yes");
  garden.answer(`yes ${code}`, { id: "P2", minute: 10 });
  const between = garden.state(14);
  garden.say(15, garden.waiting(14)[0]?.question ?? "Nothing waits.");
  garden.answer("yes", { id: "P3", minute: 16 });
  deepStrictEqual([between, garden.state(20)], [NOTHING("channel"), { applied: ["channel"], waiting: [] }]);
}));
test("N12-3 something else in the same file was changed: the yes counts, and the other change stays", inGarden((garden) => {
  garden.say(1, garden.propose("channel").question);
  meanwhile(garden, (config) => { config.rulesCard = { roleCommand: "node tools/start.mjs role {role}" }; config.soleWriter.writerDirs = ["workspaces/other"]; });
  garden.answer("yes");
  const { rulesCard, soleWriter } = garden.config();
  deepStrictEqual([garden.state(), rulesCard.roleCommand, soleWriter.writerDirs], [{ applied: ["channel"], waiting: [] }, "node tools/start.mjs role {role}", ["workspaces/other"]]);
}));
test("N12-4 a writer is added, and another one was added to the same list: the yes counts, both stand there", inGarden((garden) => {
  garden.say(1, garden.propose("session").question);
  meanwhile(garden, (config) => { config.soleWriter.writerSessions.push("local_other"); });
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.config().soleWriter.writerSessions.toSorted()], [{ applied: ["session"], waiting: [] }, ["local_new1", "local_old", "local_other"]]);
}));
test("N12-5 a list is replaced, and it was changed: nothing is applied", inGarden((garden) => {
  garden.say(1, garden.propose("folder").question);
  meanwhile(garden, (config) => { config.soleWriter.writerDirs = ["workspaces/other"]; });
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.config().soleWriter.writerDirs], [NOTHING("folder"), ["workspaces/other"]]);
}));
test("N12-6 yes to all for two exceptions of one list: both are applied", inGarden((garden) => {
  garden.say(1, [RULE("one"), RULE("two")].map((change) => garden.propose(change).question).join("\n\n"));
  garden.answer("yes to all");
  deepStrictEqual([garden.config().soleWriter.allow?.map(({ pattern }) => pattern).toSorted(), garden.waiting().length], [["one", "two"], 0]);
}));
test("N12-7 an exception, and its own entry was changed: nothing is applied", inGarden((garden) => {
  const own = { pattern: "one", expires: "2026-12-19", reason: "another reason" };
  garden.say(1, garden.propose(RULE("one")).question);
  meanwhile(garden, (config) => { config.soleWriter.allow = [own]; });
  garden.answer("yes");
  deepStrictEqual([garden.config().soleWriter.allow, garden.waiting().length], [[own], 1]);
}));
test("N12-10 the very place was removed since the question: nothing is applied", inGarden((garden) => {
  meanwhile(garden, other);
  garden.say(1, garden.propose("channel").question);
  meanwhile(garden, (config) => { delete config.rulesCard; });
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.config().rulesCard?.writeChannel], [NOTHING("channel"), undefined]);
}));
test("N12-11 only the warning of the change is another one now: nothing is applied, and the new question holds the new warning", inGarden((garden) => {
  garden.setConfig({ soleWriter: { writerSessions: ["local_a", "local_b"] } });
  const { question } = garden.propose({ op: "writer", remove: ["local_a"] });
  garden.say(1, question);
  meanwhile(garden, (config) => { config.soleWriter.writerSessions = ["local_a"]; });
  garden.answer("yes");
  const [now] = garden.waiting();
  deepStrictEqual([garden.config().soleWriter.writerSessions, /no writer of this kind remains/.test(question), /no writer of this kind remains/.test(now?.question)], [["local_a"], false, true]);
}));
test("N12-8 what the change wants stands there already: it counts as applied, and nobody is asked again", inGarden((garden) => {
  garden.say(1, garden.propose("channel").question);
  meanwhile(garden, (config) => { config.rulesCard = { writeChannel: CHANGE.channel.value }; });
  garden.answer("yes");
  deepStrictEqual([garden.state(), garden.records("approved").length], [{ applied: ["channel"], waiting: [] }, 1]);
}));
test("N12-9 a change laid down before this version has no sum: the yes counts as today", inGarden((garden) => {
  const { question } = garden.propose("channel");
  const [name] = readdirSync(join(garden.folder, "pending")), file = join(garden.folder, "pending", name);
  const { code, hash, change, summary, reply, question: asked, created, expires, proposer } = JSON.parse(readFileSync(file, "utf8"));
  writeFileSync(file, JSON.stringify({ code, hash, change, summary, reply, question: asked, created, expires, proposer }));
  garden.say(1, question);
  meanwhile(garden, other);
  garden.answer("yes");
  deepStrictEqual(garden.state(), { applied: ["channel"], waiting: [] });
}));
