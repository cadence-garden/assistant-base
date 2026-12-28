// A made-up project in a temporary folder, and the command as an assistant calls it: node <SUBJECT> <unit> <operation> [<file>] [<option> <value>]...
// Nothing of a real project is read or written. The forms of packet, task and step come from the cards of the three units.
import { ok } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const SUBJECT = resolve(process.env.SUBJECT);
// The accepted command for `question`: it saves the stations. Left out, SUBJECT has to know `question` too.
const QUESTION = resolve(process.env.QUESTION ?? process.env.SUBJECT);
export const WRITER = "example/writer";
export const HELPER = "example/helper";
export const LEAD = "example/lead";
export const PUBLISHER = "example/publisher";
export const RIGHTS = ".cadence/units.json";
export const PERMISSIONS = "records/permissions.json";
export const OWNERS = "records/owners.json";
export const sum = (text) => createHash("sha256").update(text).digest("hex");
const STATIONS = {
  [WRITER]: { owner: "Writer", address: WRITER, up: LEAD, down: [] },
  [HELPER]: { owner: "Helper", address: HELPER, up: WRITER, down: [] },
  [LEAD]: { owner: "Lead", address: LEAD, up: null, down: [WRITER] },
};
const FILES = { "roles/core.md": "The first core.\n", "roles/base.md": "The second core.\n", "roles/qa.md": "Check the result.\n", "docs/guide.md": "The guide.\n" };
const ROLE = { id: "qa", from: "installed", area: "checks", about: "Checks a result.", files: ["roles/core.md", "roles/base.md", "roles/qa.md"], workClass: "judgment", loadCommand: "npm run load -- qa" };
export const rights = () => ({
  version: 1,
  stations: {
    [WRITER]: { skills: ["write-guide"], mayOrder: [LEAD], tools: ["Read", "Edit"], effects: ["local-write"] },
    [HELPER]: { skills: ["check-guide"], mayOrder: [WRITER], tools: ["Read"], effects: [] },
    [LEAD]: { skills: [], mayOrder: [], tools: ["Read"], effects: ["local-write"] },
  },
  writer: PUBLISHER,
  lists: { permissions: PERMISSIONS, owners: OWNERS, gardener: LEAD },
  roles: [ROLE],
  binding: { host: "example", models: { "advanced/high": "model-three" } },
});
export const permission = (changes = {}) => ({ id: "p-7", words: "Release what is ready after a full check.", place: "Chat of 2026-12-26, 12:00", at: "2026-12-26T12:00:00.000Z", kinds: ["release"], targets: null, expires: "2999-12-31T12:00:00.000Z", withdrawn: null, ...changes });
export const OWNED = { version: 1, paths: [{ path: "docs/rules/", owner: "rule-keeper", address: "example/rules" }] };

// An order for a Skill, as it arrives.
export const ticket = (requestId = "r-1", changes = {}, to = WRITER) => ({
  requestId, correlationId: "example", recipient: STATIONS[to].owner, scope: "example", outcome: "Write the guide with SILVER-LETTERS.", criteria: ["Keep both examples"],
  authority: "Read the notes and return a draft", returnRoute: LEAD, intent: { nonGoals: ["External delivery"], notGranted: ["External delivery"] },
  workOrder: {
    revision: "1", sourceDigest: "32dcbd250d68085a40035ac550248798aac7e873df076253ff59607bc29d88a4", maxHandoffs: 2, route: "create", kind: "program",
    recipient: STATIONS[to].owner, assignment: to, baseline: null, delivery: "local-draft", attachments: [], fields: {},
  },
  ...changes,
});
export const packetOf = (order) => ({
  requestId: order.requestId, correlationId: order.correlationId, recipient: order.recipient, revision: order.workOrder.revision, assignment: order.workOrder.assignment,
  returnRoute: order.returnRoute, ticketDigest: sum(JSON.stringify(order)), ticket: order, receiptFile: receiptOf(order.requestId),
});
export const receiptOf = (requestId) => `.local/orders/${requestId}/box/${requestId}.json`;
export const result = (requestId = "r-1", changes = {}) => ({ requestId, outcome: "done", values: { file: "docs/guide.md" }, evidence: [{ place: "docs/guide.md", revision: "r1" }], uncertainties: [], nextAction: "Read the draft", nextOwner: LEAD, ...changes });
export const question = (order = "r-1", changes = {}) => ({
  requestId: "q-1", correlationId: "example", upstreamRequestId: order, question: "Which name counts?", kind: "fact", item: "name", area: "guide", options: [], recommendation: null,
  holding: { blockedStep: "write the title", checkpointRef: "docs/guide.md" }, sourcesChecked: [{ source: "notes", state: "read", finding: "two names" }], redReason: null, ...changes,
});
// Work for a helper.
export const work = (changes = {}) => ({
  workId: "w-1", role: "qa", task: "Check the guide.", inputs: ["docs/guide.md"], outputs: ["docs/findings.md"], tools: ["Read", "Edit"], effects: ["local-write"],
  budget: 40000, retries: 1, returnRoute: WRITER, operation: null, workClass: "judgment", exception: null, ...changes,
});
// The words of an order that name its paths, and steps with an effect.
export const PATHS = { requestId: "r-1", paths: ["docs/"], words: "Change only what lies in docs, says GOLDEN-LETTERS." };
export const edit = (changes = {}) => ({ effectId: "e-1", kind: "local-write", target: "docs/guide.md", text: "Write a new first line into docs/guide.md", tool: "Write", undo: "The earlier version stands in backup/guide.md", checks: [], ...changes });
export const release = (changes = {}) => ({ effectId: "s-1", kind: "release", target: "version 1.2", text: "Release version 1.2", tool: "Release", undo: null, checks: [{ name: "full check", passed: true, evidence: "docs/check.md" }], ...changes });

class Project {
  constructor() {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "unit-commands-")));
    this.number = 0;
    this.stderr = "";
    for (const [name, text] of Object.entries(FILES)) this.write(name, text);
    this.json(RIGHTS, rights());
    this.json(PERMISSIONS, [permission()]);
    this.json(OWNERS, OWNED);
  }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  write(name, text) { mkdirSync(dirname(join(this.root, name)), { recursive: true }); writeFileSync(join(this.root, name), text); return name; }
  json(name, value) { return this.write(name, JSON.stringify(value)); }
  read(name) { return existsSync(join(this.root, name)) ? readFileSync(join(this.root, name), "utf8") : "no such file"; }
  remove(name) { rmSync(join(this.root, name), { force: true }); }
  // Everything in the project except the files that the tests hand over.
  files(part = "") {
    const found = readdirSync(this.root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(this.root.length + 1).replaceAll("\\", "/"));
    return Object.fromEntries(found.filter((name) => name.startsWith(part) && !name.startsWith("inputs/") && !name.startsWith(".git/")).sort().map((name) => [name, this.read(name)]));
  }
  // The three files that only the Gardener writes.
  guarded() { return [RIGHTS, PERMISSIONS, OWNERS].map((name) => this.read(name)); }
  process(program, words) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, ["--no-warnings", program, ...words], { cwd: this.root, encoding: "utf8", timeout: 60_000, windowsHide: true });
    ok(!error, `the command did not end by itself: ${error?.message}`);
    this.stderr += stderr;
    let answer;
    try { answer = JSON.parse(stdout); } catch { answer = `no single JSON came out: ${stdout.slice(0, 200)}`; }
    return { code: status, answer };
  }
  input(value) { return this.json(`inputs/${this.number += 1}.json`, value); }
  // The command. A thing that is no text is put into a file, and the name of the file is handed over.
  run(...words) { return this.process(SUBJECT, words.map((word) => (typeof word === "string" ? word : this.input(word)))); }
  // The same, where it has to work.
  good(...words) {
    const { code, answer } = this.run(...words);
    ok(code === 0 && typeof answer === "object" && answer?.ok !== false, `${words.slice(0, 2).join(" ")} should work: exit code ${code}, ${JSON.stringify(answer)}`);
    return answer;
  }
  // The same, where it has to be refused. Gives the form of the error, whether it names these words, and whether something was saved.
  bad(names, ...words) {
    const before = JSON.stringify(this.files());
    const { code, answer } = this.run(...words);
    return { code, ok: answer?.ok, fields: Object.keys(answer ?? {}).sort().join(), unnamed: names.filter((name) => !String(answer?.error).includes(name)), saved: JSON.stringify(this.files()) !== before };
  }
  asks(...words) {
    const { code, answer } = this.process(QUESTION, ["question", ...words.map((word) => (typeof word === "string" ? word : this.input(word)))]);
    ok(code === 0 && answer?.ok !== false, `the command for question, which the tests need, should work: ${JSON.stringify(answer)}`);
    return answer;
  }
  git(...words) { const { status, error } = spawnSync("git", words, { cwd: this.root, encoding: "utf8", windowsHide: true }); ok(status === 0, `git, which this test needs, should work: ${error?.message}`); }
  stations(...addresses) { for (const address of addresses) this.asks("station", STATIONS[address]); }
  station(station) { this.asks("station", station); }
  // An order arrives from this sender.
  arrival(order = ticket(), more = {}) { return { packet: packetOf(order), skill: "write-guide", required: [], ...more }; }
  arrive(order = ticket(), sender = LEAD, more = {}, ...options) { return this.good("inbox", "arrive", this.arrival(order, more), "--sender", sender, ...options); }
  // Rights of another shape, for the next calls.
  change(edit) { const now = rights(); edit(now); this.json(RIGHTS, now); }
}
// The project has one station, Writer, unless others are named.
export const inProject = (body, addresses = [WRITER]) => () => {
  const project = new Project();
  try { project.stations(...addresses); return body(project); } finally { project.end(); }
};
export const ERROR = { code: 1, ok: false, fields: "error,ok", unnamed: [], saved: false };
export const callback = (answer) => answer.messages?.find(({ kind }) => kind === "callback")?.card;
export const without = (record, name) => Object.fromEntries(Object.entries(record).filter(([one]) => one !== name));
// The place of the saved message in the line that a chat passes on.
export const placeIn = (send) => /\.cadence\/questions\/messages\/[\w-]+\.json/.exec(send)?.[0];
export const missing = (answer, ...names) => names.filter((name) => !Object.hasOwn(answer ?? {}, name));
// Every time in a value, however deep.
export const timesIn = (value) => JSON.stringify(value).match(/\d{4}-\d\d-\d\dT[\d:.]+Z/g) ?? [];
