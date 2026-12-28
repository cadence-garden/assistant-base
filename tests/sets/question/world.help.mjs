// A project in a temporary folder, and the command as an assistant calls it: node <SUBJECT> question <operation> [<file>] [--station <address>]
import { ok } from "node:assert";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

const SUBJECT = resolve(process.env.SUBJECT);
export const HELPER = "example/helper";
export const WRITER = "example/writer";
export const TOP = "example/top";
export const SECOND = "example/second";
export const WORDS = "When does the price list change?";
export const MESSAGES = ".cadence/questions/messages/";

export const question = (changes = {}) => ({
  requestId: "q1", correlationId: "h1-order", upstreamRequestId: "h1-order", question: WORDS, kind: "fact", item: "price-list", area: "sales", options: [], recommendation: null,
  holding: { blockedStep: "write the page", checkpointRef: "docs/page.md" }, sourcesChecked: [{ source: "shop handbook", state: "read", finding: "it names no date" }], redReason: null, ...changes,
});
export const STATIONS = {
  [HELPER]: { owner: "Helper", address: HELPER, up: WRITER, down: [] },
  [WRITER]: { owner: "Writer", address: WRITER, up: TOP, down: [HELPER] },
  [TOP]: { owner: "Top", address: TOP, up: null, down: [WRITER] },
};
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
// Where the saved message lies, as the line for the chat says it, with / between the folders.
export const placeIn = (send) => /\.cadence[\\/]+questions[\\/]+messages[\\/]+[^\s"'`<>()\[\],;]*[a-z0-9]/i.exec(send ?? "")?.[0].replace(/[\\/]+/g, "/") ?? "the line names no place";

class Project {
  constructor() {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "question-command-")));
    this.number = 0;
    this.write(".gitignore", ".cadence/questions/\n");
    this.write("docs/page.md", "a page\n");
  }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  write(name, text) { mkdirSync(dirname(join(this.root, name)), { recursive: true }); writeFileSync(join(this.root, name), text); return name; }
  read(name) { return existsSync(join(this.root, name)) ? readFileSync(join(this.root, name), "utf8") : "no such file"; }
  remove(name) { rmSync(join(this.root, name), { force: true }); }
  files(part = "") {
    const found = readdirSync(this.root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(this.root.length + 1).replaceAll("\\", "/"));
    return Object.fromEntries(found.filter((name) => name.startsWith(part)).sort().map((name) => [name, readFileSync(join(this.root, name), "latin1")]));
  }
  // What lies in the project besides the folder that the command may write in.
  outside() { return Object.fromEntries(Object.entries(this.files()).filter(([name]) => !name.startsWith(".cadence/questions/"))); }
  // The command, as it is. Gives what came out.
  run(...words) {
    const { status, stdout, stderr, error } = spawnSync(process.execPath, ["--no-warnings", SUBJECT, "question", ...words], { cwd: this.root, encoding: "utf8", timeout: 60_000, windowsHide: true });
    ok(!error, `the command did not end by itself: ${error?.message}`);
    let answer;
    try { answer = JSON.parse(stdout); } catch { answer = `no single JSON came out: ${stdout.slice(0, 200)}`; }
    return { code: status, answer, stderr };
  }
  // One operation of one station. The input goes into a file; for "receive" it is the place of the message.
  call(station, operation, input) {
    const words = [operation];
    if (operation === "receive") words.push(input);
    else if (input !== undefined) words.push(this.write(`inputs/${this.number += 1}.json`, JSON.stringify(input)));
    if (station) words.push("--station", station);
    return this.run(...words);
  }
  // The same, where it has to succeed.
  good(station, operation, input) {
    const { code, answer } = this.call(station, operation, input);
    ok(code === 0 && answer?.ok !== false && typeof answer === "object", `${operation} at ${station} should work: exit code ${code}, ${JSON.stringify(answer)}`);
    return answer;
  }
  station(address, changes = {}) { return this.call(undefined, "station", { ...STATIONS[address], ...changes }); }
  stations(...addresses) { for (const address of addresses) { const { code, answer } = this.station(address); ok(code === 0 && answer?.ok !== false, `station ${address} should work: ${JSON.stringify(answer)}`); } }
  // Helper asks Writer. Gives the place of the message.
  asked(changes) { this.stations(HELPER, WRITER); return placeIn(this.good(HELPER, "ask", question(changes)).messages?.[0]?.send); }
  judge(station, answer, choice) { return this.good(station, "judge", { requestId: answer.requestId, inputDigest: answer.judgment?.inputDigest, ...choice }); }
}
export const inProject = (body) => () => { const project = new Project(); try { return body(project); } finally { project.end(); } };

export const NOT_MINE = { route: "not-mine", reason: "not my area", addition: null };
export const MINE = { route: "mine", reason: "my area", answer: { text: "On 1 March.", basis: "contract, page 2", reversible: true, undo: "tell the shops" }, sources: [] };
// An error in the agreed form. What it says is looked at apart.
export const isError = ({ code, answer }) => [code, Object.keys(answer ?? {}).sort(), answer?.ok, typeof answer?.error];
export const ERROR = [1, ["error", "ok"], false, "string"];
export const says = ({ answer }, ...words) => words.map((word) => String(answer?.error).includes(word));
