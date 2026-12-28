// node crash.help.cjs <hook> <folder> <chat> <time>: settles, and ends the process at the first touch of the settings after they were changed once.
const fs = require("node:fs");
const [, , subject, root, chat, now] = process.argv;
const config = require("node:path").join(root, ".cadence", "hooks", "config.json");
const real = fs.readFileSync, first = real(config, "utf8");
let changed = false;
for (const name of ["writeFileSync", "renameSync", "copyFileSync", "rmSync", "unlinkSync", "openSync"]) {
  const call = fs[name];
  fs[name] = (...input) => {
    if (changed && !(name === "openSync" && /^r?$/.test(input[1] ?? "")) && input.slice(0, 2).some((one) => typeof one === "string" && one.includes("config.json"))) process.exit(9);
    const result = call(...input);
    try { changed ||= real(config, "utf8") !== first; } catch { /* just being replaced */ }
    return result;
  };
}
require(subject).settle({ session_id: "S1", transcript_path: chat }, root, { now: new Date(now), env: {} });
