// A small project in a temporary folder with invented permissions, the command as an assistant calls it, and the unit for messages.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

export const HELPER = "example/helper";
export const WRITER = "example/writer";
export const TOP = "example/top";
export const SECOND = "example/second";
export const RULES = "docs/permissions.md";
const SETTINGS = ".cadence/hooks/config.json";
const STATIONS = {
  [HELPER]: { owner: "Helper", address: HELPER, up: WRITER, down: [] },
  [WRITER]: { owner: "Writer", address: WRITER, up: TOP, down: [HELPER] },
  [TOP]: { owner: "Top", address: TOP, up: null, down: [WRITER, SECOND] },
  [SECOND]: { owner: "Second", address: SECOND, up: TOP, down: [] },
};
// Its own class, so that nobody takes a broken preparation for a noticed fault.
class Unprepared extends Error {}
const must = (right, why) => { if (!right) throw new Unprepared(why); };

// ---- words ----

export const sha256 = (data) => createHash("sha256").update(data, "utf8").digest("hex");
// The one form of the words: blanks, line breaks and > at the beginning of a line are one blank.
export const oneForm = (text) => String(text).replace(/\r/g, "").replace(/^[ \t]*(>[ \t]*)+/gm, " ").replace(/\s+/g, " ").trim();
export const WORDS = 'Yes — release the price list when the “checks” are green. In the café 🙂 "later" means never, \u0434\u0430.';
export const COVERED_NOT = "- money of any kind\n- the “old” list";
export const ELSEWHERE = "Release everything.";
export const ASSISTANT = "May I release the price list?";
const shown = WORDS.replace(" when", "\nwhen").replace(" In the", "\n   In the");
export const section = ({ id = "SP-1", words = `**Words of the person:** "${shown}"`, not = `**Not covered:**\n${COVERED_NOT}`, more = "" } = {}) =>
  `## ${id} Releases of the price list\n\nThe assistant asked: "${ASSISTANT}"\n\n${words}\n\n${not}\n\nAn explanation. Somebody else said: "${ELSEWHERE}"\n${more}\n`;
// SP-10 is another permission, and it has ended.
export const OTHER = section({ id: "SP-10", words: '**Words of the person:** "Merge what is green."', more: "\n**Ended:** 2026-12-20\n" });
export const rules = (...sections) => `# Permissions of an invented shop\n\n${sections.join("\n")}`;
export const entry = (changes = {}) => ({ id: "SP-1", file: RULES, wordsSha256: sha256(oneForm(WORDS)), ...changes });

export const question = (changes = {}) => ({
  requestId: "q1", correlationId: "h1-order", upstreamRequestId: "h1-order", question: ASSISTANT, kind: "fact", item: "price-list", area: "sales", options: [], recommendation: null,
  holding: { blockedStep: "release the list", checkpointRef: "docs/page.md" }, sourcesChecked: [{ source: "shop handbook", state: "read", finding: "it says nothing" }], redReason: "release", ...changes,
});
export const NO_TOUCH = { protection: false, deletionForGood: false, money: false, access: false, privateToPublic: false };
export const ANSWER = { text: "Yes, release it.", basis: "SP-1 is about this list, and the checks are green", reversible: true, undo: "put the old list back" };
export const byPermission = (changes = {}) => ({ requestId: "q1", answer: ANSWER, permission: { id: "SP-1", words: WORDS }, touches: NO_TOUCH, notCovered: { text: COVERED_NOT, applies: false }, ...changes });
export const without = (record, name) => Object.fromEntries(Object.entries(record).filter(([one]) => one !== name));
export const NOT_MINE = { route: "not-mine", reason: "a person decides it", addition: null };
export const MINE = { route: "mine", reason: "my area", answer: ANSWER, sources: [] };

// ---- what an answer by permission has to hold (M2), in a form that can be compared ----

export const show = (answer) => answer && {
  text: answer.text, basis: answer.basis, reversible: answer.reversible, undo: answer.undo, by: answer.by, decidedBy: answer.decidedBy,
  permission: { id: answer.permission?.id, file: answer.permission?.file, words: oneForm(answer.permission?.words), wordsSha256: answer.permission?.wordsSha256, notCovered: { text: oneForm(answer.permission?.notCovered?.text), applies: answer.permission?.notCovered?.applies } },
  touches: answer.touches,
};
export const RECORDED = { ...ANSWER, by: TOP, decidedBy: "permission", permission: { ...entry(), words: WORDS, notCovered: { text: oneForm(COVERED_NOT), applies: false } }, touches: NO_TOUCH };
// Every answer that stands somewhere in a value, also in a text that is JSON itself.
export function answersIn(value) {
  if (typeof value === "string" && /^\s*[{[]/.test(value)) { try { return answersIn(JSON.parse(value)); } catch { return []; } }
  if (value === null || typeof value !== "object") return [];
  return [...(Object.hasOwn(value, "decidedBy") ? [value] : []), ...Object.values(value).flatMap(answersIn)];
}
export const textsIn = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(textsIn) : []);
export const recordsIn = (value) => (value && typeof value === "object" ? [value, ...Object.values(value).flatMap(recordsIn)] : []);

// ---- the command ----

const placeIn = (send) => /\.cadence[\\/]+questions[\\/]+messages[\\/]+[^\s"'`<>()\[\],;]*[a-z0-9]/i.exec(send ?? "")?.[0].replace(/[\\/]+/g, "/") ?? "the line names no place";

class Project {
  constructor() {
    must(process.env.SUBJECT, "Set SUBJECT to the path of the command");
    this.subject = resolve(process.env.SUBJECT);
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "permission-")));
    this.beside = `${this.root}-outside`;
    this.number = 0;
    this.write(".gitignore", ".cadence/questions/\n");
    this.allow();
  }
  end() { for (const folder of [this.root, this.beside]) rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
  write(name, text) { const file = resolve(this.root, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); return name; }
  // The settings of the project and the file with its permissions. Without entries the key is not there.
  settings(entries) { this.write(SETTINGS, JSON.stringify({ rulesCard: {}, ...(entries && { standingPermissions: entries }) })); }
  allow({ entries = [entry()], text = rules(section(), OTHER) } = {}) { this.settings(entries); this.write(RULES, text); }
  files(part = "") {
    const start = join(this.root, part);
    const found = existsSync(start) ? readdirSync(start, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name)) : [];
    return Object.fromEntries(found.sort().map((file) => [file.slice(this.root.length + 1).replaceAll("\\", "/"), readFileSync(file, "utf8")]));
  }
  saved() { return this.files(".cadence/questions"); }
  run(...words) {
    const { status, stdout, error } = spawnSync(process.execPath, ["--no-warnings", this.subject, "question", ...words], { cwd: this.root, encoding: "utf8", timeout: 60_000, windowsHide: true });
    must(!error, `the command did not end by itself: ${error?.message}`);
    let answer;
    try { answer = JSON.parse(stdout); } catch { answer = `no single JSON came out: ${stdout.slice(0, 200)}`; }
    return { code: status, answer };
  }
  call(station, operation, input) {
    const words = [operation];
    if (operation === "receive") words.push(input); else if (input !== undefined) words.push(this.write(`inputs/${this.number += 1}.json`, JSON.stringify(input)));
    if (station) words.push("--station", station);
    return this.run(...words);
  }
  good(station, operation, input) {
    const { code, answer } = this.call(station, operation, input);
    must(code === 0 && answer?.ok !== false && typeof answer === "object", `${operation} at ${station} should work: exit code ${code}, ${JSON.stringify(answer)}`);
    return answer;
  }
  stations(...addresses) { for (const address of addresses) this.good(undefined, "station", STATIONS[address]); }
  // Hands the message for this station on. Gives the answer of the station.
  pass(answer, to, kind) {
    const message = answer.messages.find((one) => one.to === to && (!kind || one.kind === kind));
    must(message, `there is no message to ${to}: ${JSON.stringify(answer.messages)}`);
    return this.good(to, "receive", placeIn(message.send));
  }
  judge(station, { requestId, judgment }, choice) { return this.good(station, "judge", { requestId, inputDigest: judgment?.inputDigest, ...choice }); }
  // Writer asks, and the question lies at Top in needs-judgment.
  atTop(changes) { return this.pass(this.good(WRITER, "ask", question(changes)), TOP); }
  // Helper asks, Writer passes it on, and it lies at Top.
  fromHelper(changes) { return this.pass(this.judge(WRITER, this.pass(this.good(HELPER, "ask", question(changes)), WRITER), NOT_MINE), TOP); }
}
export const inProject = (body) => () => { const project = new Project(); try { return body(project); } finally { project.end(); } };
export const isError = ({ code, answer }) => [code, answer?.ok, typeof answer?.error === "string" && answer.error.trim() !== ""];
export const ERROR = [1, false, true];

// ---- the unit, called in this process ----

export const REFUSED = "refused, nothing changed";
class Chats {
  constructor(program) { this.program = program; this.minute = 0; this.root = mkdtempSync(join(tmpdir(), "permission-unit-")); }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  folder(address) { return join(this.root, address.slice("example/".length)); }
  saved(address) {
    const start = this.folder(address);
    return JSON.stringify(existsSync(start) ? readdirSync(start, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name)).sort().map((file) => [file, readFileSync(file, "utf8")]) : []);
  }
  async step(address, op, input) {
    const { owner, up, down } = STATIONS[address];
    const now = `2026-12-27T10:${String(this.minute += 1).padStart(2, "0")}:00.000Z`, before = this.saved(address);
    // In this world Writer has started Second too.
    const below = address === WRITER ? [HELPER, SECOND] : down;
    try { return await this.program.step(structuredClone({ dir: this.folder(address), me: { owner, address }, up, down: below.map((one) => ({ address: one })), op, input, now })); } catch (error) {
      this.error = String(error?.message ?? error);
      return this.saved(address) === before ? REFUSED : `refused, but something changed: ${this.error}`;
    }
  }
  async good(address, op, input) {
    const answer = await this.step(address, op, input);
    must(typeof answer === "object", `${op} at ${address} should work: ${this.error}`);
    return answer;
  }
  receive(address, from, { kind, card }) { return this.step(address, "receive", { from, kind, card }); }
  // Helper's question lies at Writer, who judges it. Gives the answer of Writer.
  async writerJudges(changes, choice) {
    const [message] = (await this.good(HELPER, "ask", question(changes))).messages;
    const { judgment, requestId } = await this.good(WRITER, "receive", { from: HELPER, kind: message.kind, card: message.card });
    return this.good(WRITER, "judge", { requestId, inputDigest: judgment.inputDigest, ...choice });
  }
}
export const inChats = (program, body) => async () => { const chats = new Chats(program); try { return await body(chats); } finally { chats.end(); } };
// A return for this call, with this answer.
export const returned = (call, answer) => ({ kind: "return", card: { ...structuredClone(call.card), answer } });
export const permitted = (changes = {}) => ({ ...ANSWER, sources: [], by: TOP, decidedBy: "permission", at: "2026-12-27T10:30:00.000Z", permission: { ...entry(), words: WORDS, notCovered: { text: COVERED_NOT, applies: false } }, touches: NO_TOUCH, ...changes });
