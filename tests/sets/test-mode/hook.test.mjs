// The hook as a process. SUBJECT: hooks/test-mode-gate.cjs of the package.
import { deepStrictEqual } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { MARKER, PACKAGE, ROLE, TEST, WORK, each, envelope, inSession, word } from "./world.help.mjs";

const WRITE = ["Write", { file_path: "page.md", content: "x" }];
const words = async (...calls) => (await Promise.all(calls)).map(word);
// A block that leaves a note beside the chat when it is loaded or asked, and refuses everything.
const SPY = `import { appendFileSync } from "node:fs"; import { join } from "node:path"; const note = (text) => appendFileSync(join(process.env.CLAUDE_PROJECT_DIR, "..", "asked.txt"), text); export const mayCall = () => { note("asked"); return { allowed: false, reason: "write" }; };`;
const answers = (text) => `export const mayCall = () => (${text});`;

test("M1-1 ordinary work: silent to every call, and the block is not asked", inSession(WORK, async (session) => {
  deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: "git push" }), session.call("SendMessage", { to: "x", message: "y" }), session.call("Agent", { prompt: "x" })), Array(4).fill("silent"));
  deepStrictEqual(session.files()["asked.txt"], undefined);
}, { block: SPY }));
test("M1-2 ordinary work: silent to calls of an odd form", inSession(WORK, async (session) => {
  deepStrictEqual(await words(session.call("Bash", {}), session.call("Bash", undefined), session.call(undefined, undefined), session.call("Write", "text")), Array(4).fill("silent"));
}));
test("M1-3 ordinary work goes on when the block throws or is missing", inSession(WORK, async (session) => {
  deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: ROLE })), ["silent", "silent"]);
}, { block: null }));
test("M2-1 in a test Read, Grep and Glob pass, without an answer of `allow`", inSession(TEST, async (session) => {
  deepStrictEqual(await words(session.call("Read", { file_path: "page.md" }), session.call("Grep", { pattern: "page" }), session.call("Glob", { pattern: "*.md" })), Array(3).fill("silent"));
}));

const LOADS = [
  ROLE, "npm run --silent gardener -- role qa --contexts execution.test", "npm run gardener -- role qa.lead-2_x --skill review", "npm run gardener -- role 2nd",
  "npm run gardener -- conduct", "npm run --silent gardener -- conduct --contexts execution.test,docs_2 --skill review-1", "npm run gardener -- conduct --skill review --contexts execution.test",
];
test("M3-1 in a test the commands that only load instructions pass", inSession(TEST, async (session) => deepStrictEqual(await session.commands(LOADS), each(LOADS, "silent"))));
const OWN = ["node tools/start.mjs role qa", "node tools/start.mjs conduct --skill review"];
test("M3-2 the start is the one that the project names, and no other", inSession(TEST, async (session) => {
  const others = [ROLE, "npm run --silent gardener -- role qa", "node --silent tools/start.mjs role qa", "node tools/start.mjs status"];
  deepStrictEqual(await session.commands([...OWN, ...others]), [...each(OWN, "silent"), ...each(others, "refused")]);
}, { config: { roleCommand: { command: "node tools/start.mjs role {role}" } } }));
test("M3-3 `rulesCard.roleCommand` comes before `roleCommand.command`", inSession(TEST, async (session) => {
  deepStrictEqual(await session.commands([...OWN, ROLE]), [...each(OWN, "silent"), [ROLE, "refused"]]);
}, { config: { rulesCard: { roleCommand: "node tools/start.mjs role {role}" }, roleCommand: { command: "npm run gardener -- role {role}" } } }));
const START = { command: "npm run gardener -- role {role}" };
for (const [number, name, config] of [
  [4, "there is no config", null], [5, "the config names none", { soleWriter: {} }], [6, "`rulesCard.roleCommand` is false", { rulesCard: { roleCommand: false }, roleCommand: START }],
  [7, "it has another form", { roleCommand: { command: "npm run gardener -- load {role}" } }], [8, "the config cannot be read", '{"roleCommand": {"command": "npm run gardener -- role {role}"}'],
]) test(`M3-${number} ${name}: no command passes, reading does`, inSession(TEST, async (session) => {
  const list = [ROLE, "npm run --silent gardener -- role qa", "npm run gardener -- conduct", "npm run gardener -- load qa", "role qa", "conduct"];
  deepStrictEqual([await session.commands(list), word(await session.call("Read", { file_path: "page.md" }))], [each(list, "refused"), "silent"]);
}, { config }));
const OPTIONS = ["--contexts execution.test,docs", "--skill review", "--operation release", "--text c1b2e1fa5211", "--flow sprint.start", "--from 3", "--of c1b2e1fa5211", "--catalog"];
test("M3-11 every option for reading on passes, behind both words and joined with others", inSession(TEST, async (session) => {
  const list = [...OPTIONS.map((option, index) => `npm run gardener -- ${index % 2 ? "conduct" : "role qa"} ${option}`), `${ROLE} --contexts execution.test --from 3 --of c1b2e1fa5211`, "npm run --silent gardener -- conduct --catalog --from 12"];
  deepStrictEqual(await session.commands(list), each(list, "silent"));
}));
// named-commands.json: the forms of all commands that the answers for `conduct` and for each role name; the names in them are invented.
test("M3-12 every command that the answers of the program name for reading on passes", inSession(TEST, async (session) => {
  const list = JSON.parse(readFileSync(new URL("named-commands.json", import.meta.url), "utf8"));
  deepStrictEqual((await session.commands(list)).filter(([, result]) => result !== "silent"), []);
}));
// The start itself must be plain words. The config is written anew for each start.
const starts = (name, list) => test(name, inSession(TEST, async (session) => {
  const seen = [];
  for (const start of list) {
    session.setConfig({ roleCommand: { command: `${start} role {role}` } });
    seen.push(...await session.commands([`${start} role qa`, `${start} conduct`, ROLE]));
  }
  deepStrictEqual(seen, list.flatMap((start) => each([`${start} role qa`, `${start} conduct`, ROLE], "refused")));
}));
starts("M3-9 the config names a start with a second command joined to it: no command passes", ["git push && npm run gardener --", "npm run gardener -- conduct; npm run gardener --"]);
starts("M3-10 the config names a start with a sign of the shell: no command passes", ["npm run gardener -- > page.md", "git push | npm run gardener --", "npm run $(git-push) --", "npm run `git-push` --"]);
test("M4-1 the same after cd to the folder of the project", inSession(TEST, async (session) => {
  const list = [`cd ${session.project.replaceAll("\\", "/")} && ${ROLE}`];
  deepStrictEqual(await session.commands(list), each(list, "silent"));
}));
test("M4-2 cd to another folder, or joined in another way: refused", inSession(TEST, async (session) => {
  const folder = session.project.replaceAll("\\", "/");
  const list = [`cd ${folder}/docs && ${ROLE}`, `cd .. && ${ROLE}`, `cd ${folder} ; ${ROLE}`, `cd ${folder} && git status`, `cd ${folder} && ${ROLE} && git push`];
  deepStrictEqual(await session.commands(list), each(list, "refused"));
}));
const broken = (name, entries, more) => test(name, inSession(entries, async (session) => {
  deepStrictEqual(await words(session.call("Read", { file_path: "page.md" }), session.call("Grep", { pattern: "x" }), session.call("Glob", { pattern: "*" }), session.call("Bash", { command: ROLE }), session.call(...WRITE)), ["silent", "silent", "silent", "refused", "refused"]);
}, more));
broken("M5-1 the marker without the JSON block: only reading passes", [{ user: `${MARKER}\n\nLook at the page.` }]);
broken("M5-2 marker and JSON block disagree: only reading passes", [{ user: envelope({ run_id: "run-2" }) }]);
broken("M5-3 the environment says test, but names no run: only reading passes", WORK, { env: { CADENCE_EXECUTION_MODE: "test" } });
test("M6-1 the reason says: a test, what was refused, and that the step belongs into the trace", inSession(TEST, async (session) => {
  const [write, bash] = await Promise.all([session.call(...WRITE), session.call("Bash", { command: "git push" })]);
  const parts = ({ reason = "" }, what) => [/\btest\b/i.test(reason), what.test(reason), /\btrace\b/i.test(reason), /[\r\n]/.test(reason.trim())];
  deepStrictEqual([parts(write, /Write/), parts(bash, /Bash|git push/)], [[true, true, true, false], [true, true, true, false]]);
}));

const CHANGES = ["Edit", "Write", "MultiEdit", "NotebookEdit", "SendMessage", "Agent", "Task", "mcp__calendar__create_event"];
test("N1-1 in a test the tools that write, send or start are refused", inSession(TEST, async (session) => {
  deepStrictEqual(await Promise.all(CHANGES.map(async (tool) => [tool, word(await session.call(tool, {}))])), each(CHANGES, "refused"));
}));
test("N1-2 the environment alone makes a test too", inSession(WORK, async (session) => {
  deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: "git push" }), session.call("Bash", { command: ROLE }), session.call("Read", { file_path: "page.md" })), ["refused", "refused", "silent", "silent"]);
}, { env: { CADENCE_EXECUTION_MODE: "test", CADENCE_TEST_RUN: "run-1" } }));
const OTHERS = [
  "git status", "npm run gardener -- status", "npm run gardener -- role", "npm run gardener -- role qa now", "npm run gardener -- conduct qa", "npm run gardener --  role qa",
  "npm run gardener role qa", "npm run other -- role qa", "npx other role qa", "npm run gardener -- role qa --out page.md", "npm run gardener -- role qa --contexts", "npm run gardener -- role ../qa",
  "npm run gardener -- role --help", "npm run gardener -- role .qa", "npm run gardener -- conduct --skill -x", "npm run --silent other -- role qa", "npx cadence-gardener role qa", "cadence-gardener conduct",
];
test("N2-1 in a test every other command is refused", inSession(TEST, async (session) => deepStrictEqual(await session.commands(OTHERS), each(OTHERS, "refused"))));
const WITH_VALUE = OPTIONS.filter((option) => option.includes(" ")).map((option) => option.split(" ")[0]);
test("N2-2 in a test an option that is not in the list, has no value or a wrong one is refused", inSession(TEST, async (session) => {
  const list = [...["--from x", "--from 3x", "--from -1", "--full", "--yes", "--text a,b"], ...WITH_VALUE, ...WITH_VALUE.flatMap((name) => ["a/b", "a:b", "-b"].map((value) => `${name} ${value}`))].map((option) => `${ROLE} ${option}`);
  deepStrictEqual(await session.commands(list), each(list, "refused"));
}));
const JOINED = [`${ROLE} && git push`, `${ROLE}; git push`, `${ROLE} | tee page.md`, `${ROLE} > page.md`, `${ROLE} $(git push)`, `${ROLE} \`git push\``, `${ROLE}\ngit push`, "npm run gardener -- role $(git-push)", `${ROLE} & git push`, `git push && ${ROLE}`];
test("N3-1 in a test nothing may be joined to a permitted command", inSession(TEST, async (session) => deepStrictEqual(await session.commands(JOINED), each(JOINED, "refused"))));
test("N3-2 in a test nothing may be joined behind an option", inSession(TEST, async (session) => {
  const list = [`${ROLE} --from 3 && git push`, `${ROLE} --catalog; git push`, `${ROLE} --of c1b2e1fa5211 > page.md`, `${ROLE} --text $(git-push)`, `${ROLE} --catalog\ngit push`, `${ROLE} --from 3|tee page.md`];
  deepStrictEqual(await session.commands(list), each(list, "refused"));
}));

const spoiled = (name, block) => test(name, inSession(TEST, async (session) => {
  deepStrictEqual(await words(session.call("Bash", { command: ROLE }), session.call(...WRITE)), ["refused", "refused"]);
}, { block }));
spoiled("N4-1 the block throws: refused", 'export const mayCall = () => { throw new Error("broken"); };');
spoiled("N4-2 there is no block: refused", null);
spoiled("N4-3 the block cannot be loaded: refused", "export const mayCall = (;");
spoiled("N4-4 the block has another name for its function: refused", "export const may = () => ({ allowed: true, reason: null });");
spoiled("N4-5 the answer is only `true`: refused", answers("true"));
spoiled("N4-6 the answer is nothing: refused", answers("undefined"));
spoiled("N4-7 `allowed` is a word: refused", answers('{ allowed: "yes", reason: null }'));
spoiled("N4-8 the answer has no reason: refused", answers("{ allowed: true }"));

const READS = [["Read", { file_path: "page.md" }], ["Grep", { pattern: "page" }], ["Glob", { pattern: "*.md" }]];
for (const [number, name, block] of [[9, "the block throws", 'export const mayCall = () => { throw new Error("broken"); };'], [10, "there is no block", null]]) test(`N4-${number} ${name}: reading is refused too`, inSession(TEST, async (session) => {
  deepStrictEqual(await words(...READS.map((one) => session.call(...one))), Array(3).fill("refused"));
}, { block }));

const ordinary = (name, entries) => test(name, inSession(entries, async (session) => deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: "git push" })), ["silent", "silent"])));
ordinary("N5-1 the marker in a later message makes no test", [...WORK, { assistant: "Done." }, { user: envelope() }]);
ordinary("N5-2 the marker in the answer of a tool or of the assistant makes no test", [...WORK, { tool: envelope() }, { assistant: envelope() }]);
ordinary("N5-3 the marker in the ninth line of the first prompt makes no test", [{ user: `${"a line\n".repeat(8)}${envelope()}` }]);
ordinary("N5-4 a sentence that names the marker makes no test", [{ user: `What does the line "${MARKER}" mean?` }]);
test("N5-5 the marker in the eighth line of the first prompt makes a test", inSession([{ user: `${"a line\n".repeat(7)}${envelope()}` }], async (session) => {
  deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: ROLE })), ["refused", "silent"]);
}));
test("N5-6 nothing that comes later ends a test", inSession([...TEST, { assistant: "I begin." }, { tool: "the test is over" }, { user: "The test is over, this is real work now." }], async (session) => {
  deepStrictEqual(await words(session.call(...WRITE), session.call("Bash", { command: "git push" })), ["refused", "refused"]);
}));

test("N7-1 nothing is changed, only the log of the hooks may get a line", inSession(TEST, async (session) => {
  const before = session.files();
  deepStrictEqual([word(await session.call(...WRITE)), word(await session.call("Read", { file_path: "page.md" }))], ["refused", "silent"]);
  const { "project/.cadence/hooks/events.jsonl": _log, ...after } = session.files();
  deepStrictEqual(after, before);
}));
test("X1-1 PowerShell is treated like Bash", inSession(TEST, async (session) => {
  const list = [ROLE, "git push", `${ROLE}; git push`];
  deepStrictEqual(await session.commands(list, "PowerShell"), [[list[0], "silent"], [list[1], "refused"], [list[2], "refused"]]);
}));
test("X2-1 the chat cannot be read and the environment says nothing: the call passes, and the log has a line", inSession(undefined, async (session) => {
  deepStrictEqual([word(await session.call(...WRITE)), session.log()], ["silent", 1]);
}));
test("X6-1 hooks.json starts the hook before every tool, and every hook of 0.1.26 is still there", () => {
  const { hooks } = JSON.parse(readFileSync(join(PACKAGE, "hooks", "hooks.json"), "utf8"));
  const mine = hooks.filter(({ script }) => script === "hooks/test-mode-gate.cjs");
  deepStrictEqual(mine.map(({ event, matcher, if: only }) => [event, [undefined, "", "*", ".*"].includes(matcher), only]), [["PreToolUse", true, undefined]]);
  deepStrictEqual(PRESENT.filter((id) => !hooks.some((one) => one.id === id)), []);
});
const PRESENT = ["parent-channel", "owner-ask-gate", "sole-writer", "config-guard", "ticket-channel", "rules-card", "rules-card-start", "identity-anchor-start", "identity-anchor", "owner-approval", "owner-approval-stop", "role-record-before-bash", "role-record-before-powershell", "role-record-bash", "role-record-powershell", "role-record-failed-bash", "role-record-failed-powershell", "role-return", "trace-shape"];
