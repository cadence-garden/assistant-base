// A made-up computer in a temporary folder, and the hook as the host starts it: node <SUBJECT>, the call on the standard input.
// The programs in it are empty files; no command of a test is ever run (only real.test.mjs runs something, see there).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const SUBJECT = resolve(process.env.SUBJECT);
export const PACKAGE = dirname(dirname(SUBJECT));
export const SHELLS = ["Bash", "PowerShell", "mcp__terminal__run_in_terminal"];
// Folders: starter (Volta), real (no starter beside it), only-cmd (a starter whose programs end in .cmd), tools (neither).
const PROGRAMS = {
  starter: ["volta-shim.exe", "node.exe", "npm.exe", "npx.exe", "npm.cmd", "npx.cmd"], real: ["node.exe", "npm.cmd", "npx.cmd"],
  "only-cmd": ["volta-shim.exe", "node.cmd", "npm.cmd"], tools: ["grep.exe", "git.exe"], scripts: ["node.cmd"],
};

export class Computer {
  constructor({ path = ["tools", "starter"], env = {}, system } = {}) {
    this.root = realpathSync(mkdtempSync(join(tmpdir(), "signs-")));
    this.project = join(this.root, "project");
    mkdirSync(this.project);
    for (const [folder, files] of Object.entries(PROGRAMS)) { mkdirSync(join(this.root, folder)); for (const file of files) writeFileSync(join(this.root, folder, file), ""); }
    this.env = { PATH: path.map((one) => (one.includes(":") ? one : join(this.root, one))).join(delimiter), ...env };
    if (system) { // the hook believes that it runs on another system
      const file = join(this.root, "system.cjs");
      writeFileSync(file, `Object.defineProperty(process, "platform", { value: ${JSON.stringify(system)} }); require("node:os").platform = () => ${JSON.stringify(system)};`);
      this.env.NODE_OPTIONS = `--require ${JSON.stringify(file.replaceAll("\\", "/"))}`;
    }
  }
  end() { rmSync(this.root, { recursive: true, force: true, maxRetries: 5 }); }
  at(...parts) { return join(this.root, ...parts).replaceAll("\\", "/"); }
  files() { return readdirSync(this.root, { recursive: true, withFileTypes: true }).filter((one) => one.isFile()).map((one) => join(one.parentPath, one.name).slice(this.root.length + 1).replaceAll("\\", "/")).sort(); }
  log() { const file = join(this.project, ".cadence", "hooks", "events.jsonl"); return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : []; }
  // One call. Gives { word: "free" }, or { word: "refused", reason }, or what else came out.
  call(command, tool = "Bash", input = { command }, starter = process.execPath) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(CADENCE|CLAUDE)_/i.test(name) && !/^(NODE_(OPTIONS|TEST_CONTEXT)|PATH|_VOLTA_.*)$/i.test(name)));
    const given = { session_id: "session-1", transcript_path: join(this.root, "chat.jsonl"), cwd: this.project, hook_event_name: "PreToolUse", tool_name: tool, tool_input: input };
    return new Promise((done, failed) => {
      const child = spawn(starter, [SUBJECT], { cwd: this.project, env: { ...env, CLAUDE_PROJECT_DIR: this.project, ...this.env }, windowsHide: true });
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
  // The same for a list, four at a time; gives [command, word] for each.
  async all(list, tool) {
    const results = [];
    for (let at = 0; at < list.length; at += 4) results.push(...await Promise.all(list.slice(at, at + 4).map(async (command) => [command, (await this.call(command, tool)).word])));
    return results;
  }
}
function outcome(code, out) {
  if (code === 0 && out === "") return { word: "free" };
  let given;
  try { given = JSON.parse(out); } catch { return { word: `no JSON, exit code ${code}: ${out.slice(0, 200)}` }; }
  const { hookEventName, permissionDecision, permissionDecisionReason: reason, ...rest } = given?.hookSpecificOutput ?? {};
  const right = code === 0 && Object.keys(given).join() === "hookSpecificOutput" && Object.keys(rest).length === 0 && hookEventName === "PreToolUse" && permissionDecision === "deny" && typeof reason === "string" && reason.trim() !== "";
  return right ? { word: "refused", reason } : { word: `another form, exit code ${code}: ${out.slice(0, 200)}` };
}
export const each = (list, expected) => list.map((one) => [one, expected]);
export const on = (options, body) => async () => { const computer = new Computer(options); try { await body(computer); } finally { computer.end(); } };
export const readPackage = (...parts) => readFileSync(new URL(parts.join("/"), pathToFileURL(`${PACKAGE}/`)), "utf8");
