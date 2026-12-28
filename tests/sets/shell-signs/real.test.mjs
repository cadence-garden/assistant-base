// At the real joint: what the real starter does with a word, compared with the answer of the hook.
// Runs only where Volta is installed. Everything happens in an empty temporary folder; the words hold only `echo` and names of new files.
import { deepStrictEqual } from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { test } from "node:test";
import { on } from "./world.help.mjs";

// Volta takes its folder out of PATH for what it starts, so it is also looked for where it is installed.
const PATHS = (Object.entries(process.env).find(([name]) => /^path$/i.test(name))?.[1] ?? "").split(delimiter).filter(Boolean);
const PLACES = [...PATHS, process.env.VOLTA_HOME, process.env.ProgramFiles && join(process.env.ProgramFiles, "Volta")].filter(Boolean);
const starter = process.platform === "win32" ? PLACES.map((folder) => join(folder, "node.exe")).find((file) => existsSync(file) && existsSync(join(dirname(file), "volta-shim.exe"))) : undefined;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(_VOLTA_.*|NODE_(OPTIONS|TEST_CONTEXT))$/i.test(name)));

// Starts the starter itself, without a shell of our own. True: every word arrived as it was, and no other file came.
function arrives(words) {
  const folder = mkdtempSync(join(tmpdir(), "signs-real-"));
  try {
    writeFileSync(join(folder, "probe.cjs"), 'require("node:fs").writeFileSync("arrived.json", JSON.stringify(process.argv.slice(2)));');
    spawnSync(starter, ["probe.cjs", ...words], { cwd: folder, env, windowsHide: true, timeout: 60_000, stdio: "ignore" });
    const files = readdirSync(folder).sort();
    return files.join() === "arrived.json,probe.cjs" && readFileSync(join(folder, "arrived.json"), "utf8") === JSON.stringify(words);
  } finally { rmSync(folder, { recursive: true, force: true, maxRetries: 5 }); }
}
const skip = !starter ? "Volta is not installed here" : !arrives(["plain"]) && "the starter does not start node here";
test("R-2 the hook itself is started through the starter, as the host does it: it still sees that the starter is there", { skip }, on({ path: [dirname(starter ?? "C:/none"), ...PATHS] }, async (computer) => {
  const list = ["node x.js 'a|b'", "cd site && npm run find -- 'a|b'", "node -e '[1].map(x=>x+1)'", "node -e '[1].map(x => x + 1)'", "node a.mjs 2>&1 | grep -E 'ok|fail'"];
  deepStrictEqual((await Promise.all(list.map((command) => computer.call(command, "Bash", undefined, starter)))).map(({ word }) => word), ["refused", "refused", "refused", "free", "free"]);
}));
const CASES = [
  ["x>new1.txt"], ["x=>new2.txt"], ["x|echo"], ["x&echo"], ["x<new3.txt"], ["x^y"], ["x => new4.txt"], ["x | echo"], ["x\t>new5.txt"],
  ['say "x > new6.txt" now'], ['say "x" > new7.txt'], ['"x|echo"'], ['"', "x > new8.txt"], ['"', "x>new9.txt"], ["one two", "x|echo"], ["one", "two three"],
];
test("R-1 the hook refuses exactly what the real starter spoils", { skip }, on({ path: [dirname(starter ?? "C:/none")] }, async (computer) => {
  const command = (words) => `node probe.cjs ${words.map((word) => `'${word}'`).join(" ")}`;
  const answers = Object.fromEntries(await computer.all(CASES.map(command)));
  deepStrictEqual(CASES.map((words) => [words, answers[command(words)]]), CASES.map((words) => [words, arrives(words) ? "free" : "refused"]));
}));
