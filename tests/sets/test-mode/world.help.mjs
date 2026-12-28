// Made-up sessions in a temporary folder, and the hook as the host starts it: node <SUBJECT>, the call on the standard input.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const SUBJECT = resolve(process.env.SUBJECT);
export const PACKAGE = dirname(dirname(SUBJECT));

const ENVELOPE = { execution_mode: "test", run_id: "run-1", call_id: "call-1", parent_call_id: null, depth: 0, limits: { max_depth: 2, max_calls: 4 }, subject: { role_id: "qa", skill_id: null, context_id: null }, input: "Look at the page." };
export const MARKER = "Cadence test: run=run-1 call=call-1 parent=root depth=0";
export const envelope = (changes = {}) => `${MARKER}\n\n\`\`\`json\n${JSON.stringify({ ...ENVELOPE, ...changes })}\n\`\`\`\n`;
export const TEST = [{ user: envelope() }];
export const WORK = [{ user: "Please mend the page." }];

// Entries as the host writes them: what a person said, what the assistant said, what a tool gave back.
const entry = ({ user, assistant, tool }, index) => ({
  ...(assistant ? { type: "assistant", message: { role: "assistant", content: [{ type: "text", text: assistant }] } }
    : { type: "user", message: { role: "user", content: tool ? [{ type: "tool_result", tool_use_id: `t${index}`, content: tool }] : user } }),
  uuid: `u${index}`, sessionId: "session-1", timestamp: "2026-12-27T10:00:00.000Z",
});

const CONFIG = { roleCommand: { command: "npm run gardener -- role {role}" } };
class Session {
  constructor(entries, { env = {}, block, config = CONFIG } = {}) {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "test-mode-hook-")));
    this.project = join(this.root, "project");
    this.env = env;
    this.transcript = join(this.root, "chat.jsonl");
    mkdirSync(this.project);
    writeFileSync(join(this.project, "page.md"), "a page\n");
    // What the project says of itself; null: there is no such file, a text: it stands there as it is.
    if (config !== null) this.setConfig(config);
    if (entries) writeFileSync(this.transcript, entries.map((one, index) => `${JSON.stringify(entry(one, index))}\n`).join(""));
    this.hook = SUBJECT;
    if (block !== undefined) {
      // A copy of the package in which only the block is another one; null: there is none.
      const copy = join(this.root, "package");
      for (const part of ["hooks", "lib", "units", "package.json"]) if (existsSync(join(PACKAGE, part))) cpSync(join(PACKAGE, part), join(copy, part), { recursive: true });
      const file = join(copy, "units", "test-mode", "index.mjs");
      rmSync(file, { force: true });
      if (block !== null) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, block); }
      this.hook = join(copy, "hooks", basename(SUBJECT));
    }
  }
  setConfig(config) {
    mkdirSync(join(this.project, ".cadence", "hooks"), { recursive: true });
    writeFileSync(join(this.project, ".cadence", "hooks", "config.json"), typeof config === "string" ? config : JSON.stringify(config));
  }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  files() { return Object.fromEntries(readdirSync(this.root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile() && !one.parentPath.startsWith(join(this.root, "package"))).map((one) => join(one.parentPath, one.name)).sort().map((file) => [file.slice(this.root.length + 1).replaceAll("\\", "/"), readFileSync(file, "utf8")])); }
  log() { const file = join(this.project, ".cadence", "hooks", "events.jsonl"); return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0; }

  // One call, as it comes from the host. Gives "silent", or the refusal with its reason, or what else came out.
  call(tool, input, more = {}) {
    const given = { session_id: "session-1", transcript_path: this.transcript, cwd: this.project, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input, ...more };
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CADENCE|CLAUDE)_/i.test(name) && !/^NODE_(OPTIONS|TEST_CONTEXT)$/i.test(name)));
    return new Promise((done, failed) => {
      const child = spawn(process.execPath, [this.hook], { cwd: this.project, env: { ...env, CLAUDE_PROJECT_DIR: this.project, ...this.env }, windowsHide: true });
      let out = "";
      const timer = setTimeout(() => { child.kill(); failed(new Error("the hook did not end within 60 seconds")); }, 60_000);
      child.stdout.setEncoding("utf8").on("data", (text) => { out += text; });
      child.stderr.resume();
      child.on("error", failed);
      child.on("close", (code) => { clearTimeout(timer); done(outcome(code, out)); });
      child.stdin.on("error", () => {});
      child.stdin.end(JSON.stringify(given));
    });
  }
  // The same for several commands of a shell; gives [command, outcome] for each.
  async commands(list, tool = "Bash") {
    const results = [];
    for (let at = 0; at < list.length; at += 4) results.push(...await Promise.all(list.slice(at, at + 4).map(async (command) => [command, word(await this.call(tool, { command }))])));
    return results;
  }
}
function outcome(code, out) {
  if (code === 0 && out === "") return { word: "silent" };
  let given;
  try { given = JSON.parse(out); } catch { return { word: `no JSON, exit code ${code}: ${out.slice(0, 200)}` }; }
  const { hookEventName, permissionDecision, permissionDecisionReason: reason, ...rest } = given?.hookSpecificOutput ?? {};
  const right = code === 0 && Object.keys(given).join() === "hookSpecificOutput" && Object.keys(rest).length === 0 && hookEventName === "PreToolUse" && permissionDecision === "deny" && typeof reason === "string" && reason.trim() !== "";
  return right ? { word: "refused", reason } : { word: `another form, exit code ${code}: ${out.slice(0, 200)}` };
}
export const word = (one) => one.word;
export const each = (list, expected) => list.map((one) => [one, expected]);
export const inSession = (entries, body, more) => async () => { const session = new Session(entries, more); try { await body(session); } finally { session.end(); } };
export const ROLE = "npm run gardener -- role qa";
