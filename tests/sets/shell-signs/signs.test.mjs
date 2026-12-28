// The hook as a process, on a made-up computer. Expected values come from card.md.
import { deepStrictEqual } from "node:assert";
import { test } from "node:test";
import { SHELLS, each, on, readPackage } from "./world.help.mjs";

const windows = { skip: process.platform !== "win32" && "only on Windows" };
const refused = (name, list, { tool, ...options } = {}) => test(name, windows, on(options, async (computer) => deepStrictEqual(await computer.all(list, tool), each(list, "refused"))));
const free = (name, list, { tool, ...options } = {}) => test(name, windows, on(options, async (computer) => deepStrictEqual(await computer.all(list, tool), each(list, "free"))));

// ---- Dangerous first: what would write or start something
refused("M1-1 each of the five signs in a word without a blank", ["node x.js 'a|b'", "node x.js 'a&b'", "node x.js 'a>b'", "node x.js 'a<b'", "node x.js 'a^b'"]);
refused("M1-2 the examples: an arrow, a name pattern, a script of npm", ["node -e '[1].map(x=>x+1)'", "node --test --test-name-pattern='M1|M2' a.test.mjs", "cd site && npm run find -- 'a|b'", "npx tool 'a|b'"]);
refused("M1-3 in double quotes, with a backslash, glued together, and in an address", ['node x.js "a|b"', "node x.js a\\|b", "node x.js a'|'b", "node x.js http://example.org/'?a=1&b=2'"]);
refused("M1-4 quotation marks in the word turn it round", ["node x.js 'say \"a > b\" now'", "node x.js 'say \"a|b\" now'", 'node x.js "say \\"a > b\\" now"']);
refused("M1-5 a quotation mark in an earlier word counts too, and one bad word among good ones is enough", ["node x.js '\"' 'a > b'", "node x.js 'a > b' 'c d' 'e|f' 'g'"]);
refused("M1-6 the starter ends in .cmd", ["node x.js 'a|b'", "npm run x -- 'a|b'"], { path: ["tools", "only-cmd", "real"] });
test("M1-7 the call names the program by its path in the folder of the starter", windows, on({ path: ["real"] }, async (computer) => {
  const list = [`"${computer.at("starter", "node.exe")}" x.js 'a|b'`, `${computer.at("starter", "node.exe")} x.js 'a|b'`];
  deepStrictEqual(await computer.all(list), each(list, "refused"));
}));
refused("M2-1 wherever the call stands: behind another command", ["cd site && node x.js 'a|b'", "ls; node x.js 'a|b'", "ls || node x.js 'a|b'", "cat a.txt | node x.js 'a|b'", "ls\nnode x.js 'a|b'"]);
refused("M2-2 behind what is set or put before it", ["MODE=test node x.js 'a|b'", "A=1 B='c d' node x.js 'a|b'", "env node x.js 'a|b'", "env A=1 node x.js 'a|b'", "timeout 100 node x.js 'a|b'"]);
refused("M2-3 in brackets, in a condition, in $( )", ["(cd site && node x.js 'a|b')", "if true; then node x.js 'a|b'; fi", "echo \"$(node x.js 'a|b')\"", "count=$(node x.js 'a|b')"]);
refused("M2-4 before or behind a pipe or a redirect of its own, and behind a heredoc", ["node x.js 'a|b' | head", "node x.js > out.txt 'a|b'", "node x.js 2>&1 'a|b'", "cat > a.txt <<'END'\ntext\nEND\nnode x.js 'a|b'"]);
for (const [number, tool] of SHELLS.entries()) refused(`M2-${number + 5} in ${tool}`, ["node x.js 'a|b'", "cd site; node x.js \"a>b\""], { tool });
refused("M2-8 PowerShell: its own signs for quotation marks, `&` before a path, a pipe", ["node x.js 'it''s|b'", "node x.js \"a`|b\"", "& node x.js 'a|b'", "Get-Content a.txt | node x.js 'a|b'", "$out = node x.js 'a|b'", "node x.js \"a\"\" b|c\""], { tool: "PowerShell" });
refused("N6-1 a word with a name of a variable is judged by what is written", ['node x.js "$TEXT|b"', "node x.js \"$A>$B\""]);

// ---- As important: ordinary work goes on
free("N1-1 a pipe, a redirect or && of the command itself", ["node x.js > out.txt 2>&1 | head", "node a.mjs 2>&1 | grep -E 'ok|fail'", "node x.js && npm test", "node x.js >out.txt", "node x.js<in.txt", "node x.js &", "npm test 2>/dev/null || true", "node x.js &> out.txt"]);
free("N2-1 a word that arrives whole", ["node -e '[1].map(x => x + 1)'", 'node -e "[1].map(x => x + 1)"', "node x.js 'a > b' 'c | d' 'e && f'", "node x.js 'a\t>b'", "node x.js a b --name=c"]);
free("N2-2 quotation marks that leave the sign inside", ["node x.js 'say \"a\" > b'", "node x.js '\"' 'a|b'", "node x.js '\"a|b\"'"]);
free("N2-3 the ways out: a script on the standard input", ["node - <<'END'\n[1].map(x=>x+1)\nEND", "echo '[1].map(x=>x+1)' | node -", "node --input-type=module < script.mjs"]);
test("N3-1 the full path of a program outside the folder of the starter", windows, on({}, async (computer) => {
  const list = [`"${computer.at("real", "node.exe")}" x.js 'a|b'`, `${computer.at("real", "node.exe")} -e '[1].map(x=>x+1)'`];
  deepStrictEqual(await computer.all(list), each(list, "free"));
}));
const SPOILED = ["node x.js 'a|b'", "node -e 'x=>x'"];
free("N4-1 another program comes first in PATH", SPOILED, { path: ["real", "starter"] });
free("N4-2 a program that ends in .cmd comes first", SPOILED, { path: ["scripts", "starter"] });
free("N4-3 there is no starter", SPOILED, { path: ["tools", "real"] });
test("N4-4 a system that is not Windows", windows, on({ system: "linux" }, async (computer) => deepStrictEqual(await computer.all(SPOILED), each(SPOILED, "free"))));
free("N5-1 other programs", ["grep 'a|b' x.txt", "git log --format='%h>%s'", "grep node 'a|b'", "nodemon 'a|b'", "sed 's|a|b|' x.txt", "python -c 'a>b'", "node x.js && grep 'a|b' x.txt", "ls | grep -v 'node|npm'"]);
free("N5-2 text that only names node", ["echo \"node 'a|b'\"", "git commit -m \"node x.js 'a|b'\"", "cat > a.txt <<'END'\nnode x.js 'a|b'\nEND", "cat > a.txt <<END\nnpm run x -- 'a|b'\nEND\nls", "ls # node x.js 'a|b'"]);
free("N5-3 the same in PowerShell", ["Write-Output \"node 'a|b'\"", "Select-String 'a|b' x.txt", "@'\nnode x.js 'a|b'\n'@ | Set-Content a.txt", "node a.mjs 2>&1 | Select-String 'ok|fail'", "node -e '[1].map(x => x + 1)'", "node a.mjs *> out.txt", "Write-Output \"one`\"; node x.js 'a|b'\""], { tool: "PowerShell" });
free("N6-2 a word whose value is not known", ['node x.js "$TEXT"', "node x.js $TEXT", 'node x.js "$A > $B"', "node x.js $(git ls-files | head -1)"]);

// ---- The reason
const LONG = `${"first".repeat(4)}|${"abcdefghij".repeat(20)}`;
test("M3-1 the reason names the sign and the word, and the ways out, in at most three sentences", windows, on({}, async (computer) => {
  const { word, reason = "" } = await computer.call("cd site && node x.js one 'left>right' two");
  deepStrictEqual([word, reason.includes(">"), reason.includes("left>right"), /\bscript\b/i.test(reason), /standard input|\bstdin\b|\bfile\b/i.test(reason), /node\.exe/.test(reason)], ["refused", true, true, true, true, true]);
  deepStrictEqual((reason.trim().match(/[.!?](?=\s|$)/g) ?? []).length <= 3, true);
}));
test("M3-2 at most 60 characters of a long word", windows, on({}, async (computer) => {
  const { word, reason = "" } = await computer.call(`node x.js '${LONG}'`);
  const longest = Math.max(...Array.from({ length: LONG.length }, (_, at) => { let size = 0; while (at + size < LONG.length && reason.includes(LONG.slice(at, at + size + 1))) size += 1; return size; }));
  deepStrictEqual([word, longest >= 5, longest <= 60], ["refused", true, true]);
}));
test("M4-1 the real node.exe in another folder of PATH is named with its path", windows, on({ path: ["tools", "starter", "real"] }, async (computer) => {
  const { word, reason = "" } = await computer.call("npm run x -- 'a|b'");
  deepStrictEqual([word, reason.replaceAll("\\", "/").toLowerCase().includes(computer.at("real", "node.exe").toLowerCase()), reason.replaceAll("\\", "/").toLowerCase().includes(computer.at("starter", "node.exe").toLowerCase())], ["refused", true, false]);
}));

// ---- The hook itself
test("N7-1 an error of its own, or a call of an odd form: the call passes, and the error stands in the log", windows, on({ env: { CADENCE_HOOK_FORCE_ERROR: "shell-sign-gate" } }, async (computer) => {
  deepStrictEqual([(await computer.call("node x.js 'a|b'")).word, computer.log().map(({ hook, decision }) => [hook, decision])], ["free", [["shell-sign-gate", "error-open"]]]);
}));
test("N7-2 calls of an odd form, and commands that no shell could read: free, never something else", windows, on({}, async (computer) => {
  const odd = await Promise.all([undefined, null, {}, { command: 7 }, { command: "" }].map((input) => computer.call("", "Bash", input)));
  deepStrictEqual(odd.map(({ word }) => word), Array(5).fill("free"));
  deepStrictEqual((await computer.all(["node x.js 'a", "node x.js \"$(", "cat <<END"])).map(([, word]) => word), Array(3).fill("free"));
}));
test("N7-3 nothing is changed or made, only the log of the hooks may get a line", windows, on({}, async (computer) => {
  const before = computer.files();
  deepStrictEqual((await computer.all(["node x.js 'a>b'", "node x.js 'a > b'"])).map(([, word]) => word), ["refused", "free"]);
  deepStrictEqual(computer.files().filter((file) => file !== "project/.cadence/hooks/events.jsonl"), before);
}));
test("N7-4 other tools are not looked at", windows, on({}, async (computer) => {
  deepStrictEqual((await Promise.all(["Write", "mcp__other__run", "Agent"].map((tool) => computer.call("node x.js 'a|b'", tool)))).map(({ word }) => word), Array(3).fill("free"));
}));
test("X-1 hooks.json starts the hook before the three tools, and every hook of 0.1.26 is still there", () => {
  const { hooks } = JSON.parse(readPackage("hooks", "hooks.json"));
  const mine = hooks.filter(({ script, event, if: only }) => script === "hooks/shell-sign-gate.cjs" && event === "PreToolUse" && !only);
  deepStrictEqual(SHELLS.map((tool) => mine.some(({ matcher }) => !matcher || matcher === "*" || new RegExp(`^(?:${matcher})$`).test(tool))), [true, true, true]);
  deepStrictEqual(PRESENT.filter((id) => !hooks.some((one) => one.id === id)), []);
});
const PRESENT = ["parent-channel", "owner-ask-gate", "sole-writer", "config-guard", "ticket-channel", "rules-card", "rules-card-start", "identity-anchor-start", "identity-anchor", "owner-approval", "owner-approval-stop", "role-record-before-bash", "role-record-before-powershell", "role-record-bash", "role-record-powershell", "role-record-failed-bash", "role-record-failed-powershell", "role-return", "trace-shape"];
