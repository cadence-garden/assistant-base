#!/usr/bin/env node
'use strict';
// Hook - Config guard (PreToolUse on Edit, Write, MultiEdit, NotebookEdit, Bash and PowerShell).
// The hooks govern the assistants, so no assistant changes them: an edit, a write, a shell
// redirection, a copy, move or delete, an in-place sed or perl, a PowerShell content cmdlet or a
// node/python/perl/ruby snippet or script that writes one of the enforcement files (see
// config-rules.cjs: .cadence/hooks/, .claude/settings*.json, the user Claude settings, the
// installed hook scripts) is denied, for every session, the writer and the top assistant included.
// Beyond the writes it recognises, any program that is not a known viewer is denied when one of its
// arguments names an enforcement file (a script handed the path may write it).
// So are the owner-only commands `hooks remove` and `hooks config <change>`. Registering the
// hook sets (`hooks install`) runs as before. The person makes config changes from their own
// terminal (no hook runs there) with the installing layer's CLI, named in configGuard.ownerCommand.
// Variables the command sets itself or the shell's environment holds are followed, in paths, cd and
// program names. A script whose path only running the command would tell is denied: the guard cannot
// see whether it starts a model session.
// A speed bump, not a sandbox: a program the guard does not know can still write the files.
const fs = require('node:fs');
const path = require('node:path');
const {run, deny, log, config, projectRoot} = require('./hook-lib.cjs');
const {expand, prog, hostPath} = require('./shell-parse.cjs');
const crypto = require('node:crypto');
const rules = require('./config-rules.cjs');
const approval = require('./owner-approval.cjs');
// The config of the current decision: writer folders add protected paths.
let activeCfg = {};
const labelled = new Map(); // path -> label, for the current decision
const protectedLabel = (t, r, o = {}) => {
  const key = (o.destructive ? o.contents ? '/' : '-' : '+') + t + '\n' + r;
  if (!labelled.has(key)) labelled.set(key, rules.protectedLabel(t, r, {...o, cfg: activeCfg}));
  return labelled.get(key);
};
const HOOK = 'config-guard';

// Programs whose every path argument may be written or removed.
const ANY_ARG = new Set(['rm', 'rmdir', 'unlink', 'truncate', 'tee', 'touch', 'shred', 'chmod', 'chown', 'mv', 'del', 'erase', 'rd',
  'remove-item', 'ri', 'clear-content', 'clc', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'rename-item', 'rni', 'ren',
  'move-item', 'mi', 'move', 'set-itemproperty', 'sp']);
const DESTRUCTIVE = new Set(['rm', 'rmdir', 'unlink', 'shred', 'mv', 'del', 'erase', 'rd', 'remove-item', 'ri', 'move-item', 'mi', 'move', 'rename-item', 'rni', 'ren']);
// Programs that write only their destination (the last path argument).
const DEST = new Set(['cp', 'install', 'rsync', 'ln', 'copy', 'copy-item', 'cpi', 'xcopy', 'robocopy', 'scp']);
const INLINE = {node: ['-e', '--eval', '-p', '--print'], deno: ['eval'], bun: ['-e', '--eval'], python: ['-c'], python3: ['-c'], py: ['-c'], perl: ['-e', '-E'], ruby: ['-e']};
const CODE_WRITE = /(writeFile|appendFile|createWriteStream|\brmSync|\brm\(|unlink|rename|copyFile|cpSync|truncate|write_text|write_bytes|shutil\.(copy\w*|move|rmtree)|os\.(remove|replace|rename|unlink)|open\([^)]*['"][rbt]*[wax+][rwbt+]*['"]|Set-Content|Out-File|\.write\()/;
const PATH_TEXT = /[^\s'"`;,()[\]{}]*(\.cadence[\/\\]+hooks[^\s'"`;,()[\]{}]*|\.claude[\/\\]+settings(\.local)?\.json)/gi;
// The owner-only subcommands, as separate arguments (a quoted message that mentions them is one word).
// Options may come before a subcommand; the word after an unknown option may be its value.
const HOOK_VERBS = new Set(['install', 'remove', 'config', 'status', 'plan']);
const CONFIG_READ = new Set(['show', 'check', 'status', 'propose', 'pending', 'withdraw']);
const CONFIG_VERBS = new Set([...CONFIG_READ, 'writer', 'writer-dirs', 'waiver', 'set', 'unset']);
function subcommand(words, from, known) {
  for (let i = from; i < words.length; i++) {
    if (/^(--project|--cwd|--dir|--root|-C|-p)$/.test(words[i])) { i++; continue; }
    if (words[i].startsWith('-')) continue;
    if (known.has(words[i]) || !(i > from && words[i - 1].startsWith('-'))) return i;
  }
  return -1;
}
function ownerOnly(words) {
  for (let i = 0; i < words.length - 1; i++) {
    if (words[i] !== 'hooks') continue;
    const at = subcommand(words, i + 1, HOOK_VERBS);
    if (words[at] === 'remove') return 'hooks remove';
    if (words[at] !== 'config') continue;
    const verb = words[subcommand(words, at + 1, CONFIG_VERBS)];
    if (verb && !CONFIG_READ.has(verb)) return `hooks config ${verb}`;
  }
  return null;
}

// How much the check may do is counted in steps, the same on any machine: a command with more
// combinations than STEPS is denied, with the advice to split it, however fast the computer is.
// The clock is only a backstop below the host's limit: a hook the host stops decides nothing and the call
// goes ahead, so a check that is still running at TIME_MS is denied too. It counts from the start of the
// process and stays below 10 s, the limit that a garden set up by 0.1.20 keeps until its hooks are
// registered again (hooks.json now says 30 s).
const STEPS = 20000;
const TIME_MS = 8000;
class OutOfTime extends Error { constructor(message, kind) { super(message); this.kind = kind; } }
let until = Infinity, left = Infinity, clock = () => performance.now();
const inTime = () => {
  if (--left < 0) throw new OutOfTime('the command makes too many combinations to check', 'size');
  if (clock() > until) throw new OutOfTime('the time for this check is used up', 'time');
};
// spell() marks places with U+0001: a text that brings that character itself cannot be checked.
const unmarked = text => { if (String(text).includes('\u0001')) throw new OutOfTime('the command holds the character U+0001', 'mark'); return text; };

// Programs that only read or print what their arguments name. Any other program whose arguments name
// an enforcement file is denied: a script or tool given the path may write it (default deny).
const VIEWERS = new Set(['cat', 'type', 'head', 'tail', 'less', 'more', 'grep', 'egrep', 'fgrep', 'rg', 'jq', 'wc', 'sha256sum', 'sha1sum',
  'md5sum', 'cksum', 'diff', 'cmp', 'comm', 'ls', 'dir', 'stat', 'file', 'test', '[', 'cd', 'pushd', 'set-location', 'sl', 'echo', 'printf',
  'get-content', 'gc', 'select-string', 'sls', 'get-item', 'gi', 'get-childitem', 'gci', 'test-path', 'get-filehash', 'format-hex', 'measure-object',
  'write-output', 'write-host', 'sort', 'uniq', 'cut', 'nl', 'od', 'xxd', 'hexdump', 'strings', 'findstr', 'fc',
  'cygpath', 'realpath', 'readlink', 'wslpath', 'dirname', 'basename', 'resolve-path', 'rvpa', 'join-path', 'convert-path', 'split-path',
  // shell keywords: a for list is data; the loop variable carries the paths into the body
  'for', 'in', 'select', 'case', 'foreach', 'foreach-object']);
const VIEW_IF_NO_INPLACE = new Set(['sed', 'awk', 'gawk']);
const GIT_VIEW = new Set(['diff', 'log', 'show', 'status', 'blame', 'ls-files', 'grep', 'add', 'commit', 'rev-parse', 'cat-file']);
// Programs that print a path: a $(...) around one of them hands the path to the enclosing command.
const PATH_SOURCES = new Set(['cygpath', 'realpath', 'readlink', 'wslpath', 'echo', 'printf', 'dirname', 'resolve-path', 'rvpa', 'join-path', 'convert-path', 'cat', 'type', 'get-content', 'gc', 'write-output']);
// The person's own subcommands that read or register the hooks.
const OWN_READ = /^(install|status|plan)$/;

// Variables a command may use for a path: the project and home directories, and ones the script assigns.
function variables(src, root) {
  const home = require('node:os').homedir();
  const vars = {CLAUDE_PROJECT_DIR: [root], HOME: [home], USERPROFILE: [home]};
  const bind = (n, v) => { (vars[n] = vars[n] || []).push(v); };
  for (const m of String(src || '').matchAll(/(?:^|[\s;&|(])(?:export\s+|set\s+)?\$?([A-Za-z_]\w*)\s*=\s*("([^"]*)"|'([^']*)'|[^\s;&|)]+)/g)) bind(m[1], m[3] ?? m[4] ?? m[2]);
  for (const m of String(src || '').matchAll(/\bfor(?:each)?\s*\(?\s*\$?([A-Za-z_]\w*)\s+in\s+(?:@\()?([^;\n)]*)/g)) for (const w of m[2].trim().split(/[\s,]+/)) { const v = w.replace(/["'()]/g, ''); if (v) bind(m[1], v); }
  return vars;
}
// Every spelling of an argument with its variables replaced (an unknown variable is taken as the project directory).
function substitute(a, vars, root) {
  let out = [a];
  for (let k = 0; k < 3; k++) {
    out = out.flatMap(s => {
      const m = /\$(?:env:|\{)?([A-Za-z_]\w*)\}?/.exec(s);
      if (!m) return [s];
      return (vars[m[1]] || [root]).slice(0, 20).map(v => s.slice(0, m.index) + v + s.slice(m.index + m[0].length));
    });
  }
  return out.slice(0, 200);
}

// What the command itself, the shell's environment and the project say a variable holds. Unlike
// variables() above, a value that only running the command would tell stays unknown (UNKNOWN).
const UNKNOWN = '$()';
// The command without its heredoc bodies (their text assigns no shell variable), and with
// $(cygpath ... <path>), $(realpath <path>) and $(pwd) replaced by the path they print.
const PRINTED = /\$\(\s*(?:(?:cygpath(?:\s+-{1,2}\w+)*|realpath|readlink\s+-f|wslpath(?:\s+-\w)?)\s+("[^"()]*"|'[^'()]*'|[^\s"'()]+)|pwd(?:\s+-[WPL])?)\s*\)/g;
const printed = src => String(src || '').replace(PRINTED, (m, p) => p ? p.replace(/["']/g, '') : '.');
const plain = src => printed(src).replace(/(<<-?[ \t]*(["']?)([\w-]+)\2[^\n]*\n)[^]*?(?:\n[ \t]*\3[ \t]*(?=\r?\n|$)|$)/g, '$1');
function bindings(src, mode, root) {
  const vars = new Map();
  const key = n => mode === 'pwsh' ? n.toLowerCase() : n; // PowerShell names ignore case
  const bind = (n, v) => vars.set(key(n), [...(vars.get(key(n)) || []), v]);
  const text = plain(src);
  const word = /^(?:"(?:[^"\\]|\\[^])*"|'[^']*'|\\[^\n]|[^\s;&|()"'\\])+/;
  for (const m of text.matchAll(/(?:^|[\s;&|({])(?:(?:export|local|readonly|declare|typeset|set)\s+(?:-\w+\s+)*)?(\$(?:env:|script:|global:|local:)?)?([A-Za-z_]\w*)(\s*)=(\s*)/gi)) {
    if (!m[1] && (m[3] || m[4])) continue; // bash takes no spaces around =
    const rest = text.slice(m.index + m[0].length);
    const v = (word.exec(rest) || [''])[0];
    const after = rest.slice(v.length);
    const quoted = /^(?:"[^"]*"|'[^']*')$/.test(v);
    // PowerShell: a bare word is a command, and + or a method continues the expression.
    const told = mode === 'pwsh' ? (quoted || /^\$[\w:]+$/.test(v)) && !/^\s*[+.(\[-]/.test(after) : !/^\(/.test(after);
    bind(m[2], !told || /\$\(|`/.test(mode === 'pwsh' ? v.replace(/`/g, '') : v) ? UNKNOWN : v.replace(/["']/g, ''));
  }
  for (const m of text.matchAll(/\bfor(?:each)?\s*\(?\s*\$?([A-Za-z_]\w*)\s+in\s+(?:@\()?([^;\n)]*)/g)) for (const w of m[2].trim().split(/[\s,]+/)) { const v = w.replace(/["'()]/g, ''); if (v) bind(m[1], v); }
  for (const m of text.matchAll(/\bread\s+(?:-\w+\s+)*([A-Za-z_]\w*)/g)) bind(m[1], UNKNOWN);
  const env = {CLAUDE_PROJECT_DIR: root, HOME: require('node:os').homedir(), USERPROFILE: require('node:os').homedir()};
  return name => name === 'PWD' ? ['.'] : vars.get(key(name)) || (process.env[name] !== undefined ? [process.env[name]] : env[name] !== undefined ? [env[name]] : [UNKNOWN]);
}
// Every value a word can have: {values, open}; open when some part is known only by running the command.
// A variable that the word itself names twice has one value in it, so those places get the same value
// together. A name that comes in with a value was read when that value was assigned: it stays on its
// own. So does every name in a word that holds code, whose parts run one after another.
const VARIABLE = /\$(?:\{([A-Za-z_]\w*)\}|(?:env:|script:|global:|local:)?([A-Za-z_]\w*))/i, VARIABLES = new RegExp(VARIABLE.source, 'gi');
const TIED = /\u0001(\d+)\u0001/g, NEXT = new RegExp('\\u0001(\\d+)\\u0001|' + VARIABLE.source, 'i');
function spell(word, look) {
  const text = String(unmarked(word)), names = text.match(VARIABLES) || [], twice = [...new Set(names.filter((n, i) => names.indexOf(n) !== i))];
  const tied = /\$\(|[;&|\n\u0001`]/.test(text) ? [] : twice;
  let out = [text.replace(VARIABLES, n => tied.includes(n) ? '\u0001' + tied.indexOf(n) + '\u0001' : n)], open = false;
  for (let k = 0; k < 6; k++) {
    inTime();
    out = [...new Set(out.flatMap(s => {
      const m = NEXT.exec(s);
      if (!m) return [s];
      if (m[1] === undefined) return look(m[2] || m[3]).map(unmarked).map(v => s.slice(0, m.index) + v + s.slice(m.index + m[0].length));
      const n = VARIABLE.exec(tied[m[1]]);
      return look(n[1] || n[2]).map(unmarked).map(v => s.split(m[0]).join(v));
    }))];
    if (out.length > 2000) { out.length = 2000; open = true; } // the values left out are not known
  }
  if (tied.length) out = out.map(s => s.replace(TIED, (m, i) => tied[i])); // a place not reached is not known
  const values = out.filter(s => { const known = !/\$[({\w@*#?]|\{[^{}]*(?:,|\.\.)[^{}]*\}/.test(s); if (!known) open = true; return known; });
  return {values, open};
}
// The folders a command may run in: {now, all, open}. now follows its cd commands; all adds every
// folder on the way (a subshell, popd or cd - goes back to one of them).
function folders(c, cwd, look) {
  let now = [cwd], open = false;
  const all = new Set(now);
  for (const to of c.cds || []) {
    const s = spell(to, look);
    open = s.open || (open && !s.values.every(v => /^(?:[a-zA-Z]:|~)?[\\/]/.test(v)));
    inTime();
    if (s.values.length) now = [...new Set(now.flatMap(d => s.values.map(v => hostPath(d, v))))];
    if (now.length > 500) { now.length = 500; open = true; }
    for (const d of now) all.add(d);
  }
  return {now, all: [...all], open};
}

// Path arguments of a program that is not a known viewer: each argument and each --flag=value part.
function namedPaths(c, here, root, vars) {
  const out = [];
  const inline = INLINE[c.p] || [];
  const code = c.args.findIndex(a => inline.includes(a));
  for (const [i, raw] of c.args.entries()) {
    if (code >= 0 && i === code + 1) continue; // inline code: codeTargets reads it
    for (const a of substitute(raw, vars, root)) for (const p of [a, ...(a.includes('=') ? [a.slice(a.indexOf('=') + 1)] : [])]) {
      if (!p || p.startsWith('-') && !/^-[\\/]/.test(p)) continue;
      inTime();
      out.push(protectedLabel(hostPath(here, p), root));
    }
  }
  return out.filter(Boolean);
}

function isViewer(c) {
  if (VIEWERS.has(c.p)) return true;
  if (VIEW_IF_NO_INPLACE.has(c.p)) return !c.args.some(a => /^(-i|--in-place|-[a-zA-Z]*i)/.test(a) || a === 'inplace');
  if (c.p === 'git') return GIT_VIEW.has(positional(c.args)[0]);
  // The installing layer's CLI: hooks install, status, plan, config show and config check.
  const w = c.words, i = w.indexOf('hooks');
  return i >= 1 && (OWN_READ.test(w[i + 1] || '') || (w[i + 1] === 'config' && /^(show|check)$/.test(w[i + 2] || 'show')));
}

const positional = args => args.filter(a => !a.startsWith('-') || /^-[\\/]/.test(a));

// Protected paths that a snippet of code writes: a statement holding a write call and a path
// (directly, or through a variable assigned the path).
const FILE_TEXT = /(['"`])([\w.@~:\/\\ -]+\.\w{1,8})\1/g; // a quoted file name, relative to the folder the code runs in
function codeTargets(code, cwd, root, writes = CODE_WRITE) {
  const hits = [];
  inTime();
  const label = p => protectedLabel(hostPath(cwd, p), root);
  const vars = new Set();
  for (const m of code.matchAll(/(?:const|let|var|\b)\s*([A-Za-z_$][\w$]*)\s*=\s*([^;\n]*)/g)) {
    if (/read|require|parse|load|open\(|Get-Content/i.test(m[2])) continue; // the content of a file, not its path
    for (const t of m[2].matchAll(PATH_TEXT)) if (label(t[0])) vars.add(m[1]);
    for (const t of m[2].matchAll(FILE_TEXT)) if (label(t[2])) vars.add(m[1]);
  }
  for (const stmt of code.split(/[;\n]/)) {
    if (!writes.test(stmt)) continue;
    for (const t of stmt.matchAll(PATH_TEXT)) { const l = label(t[0]); if (l) hits.push(l); }
    for (const t of stmt.matchAll(FILE_TEXT)) { const l = label(t[2]); if (l) hits.push(l); }
    for (const v of vars) if (new RegExp(`(^|[^\\w$]|\\$)${v.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(stmt)) hits.push(protectedLabel(path.join(root, '.cadence', 'hooks'), root));
  }
  return hits;
}

// PowerShell's .NET calls that write, move or delete a file.
const NET_WRITE = /\[(?:System\.)?IO\.(?:File|Directory|FileInfo|StreamWriter|FileStream)\]::(?:Write|Append|Create|Open|Delete|Move|Copy|Replace|Set|new\b)|\bNew-Object\s+(?:System\.)?IO\.(?:StreamWriter|FileStream)/i;

// A path that means what is in the folder: with a separator or /. at its end, or the current folder.
const CONTENTS = /(?:^|[\\/])\.?$/;

// What a copy puts in place: the target itself, <target>/<source name> when the target is a folder, and
// for a folder copy the protected files that the source folder brings along.
function lands(from, to, folder, root) {
  const bare = from.replace(/[\\/]+\.?$/, ''), contents = bare !== from;
  const named = path.join(to, path.basename(bare));
  const plainly = protectedLabel(to, root) || protectedLabel(named, root);
  if (plainly || !folder) return plainly;
  for (const base of contents ? [to, named] : [named, ...(fs.existsSync(to) ? [] : [to])]) for (const p of rules.guardedPaths(root, process.env, activeCfg)) {
    // As named, and where both really lead: one folder can be spelled in two ways (a link, a short name).
    for (const [inner, outer] of [[p.path, base], [p.there, rules.real(base)]]) {
      if (!rules.inside(inner, outer)) continue;
      const rel = path.relative(outer, inner);
      if (fs.existsSync(bare) ? fs.existsSync(path.join(bare, rel)) : rel.split(/[\\/]/).length < 2) return p.label;
    }
  }
  return null;
}

// Starting another model session from a tool call: the claude CLI itself, or a script that runs it.
// A started session could carry other instructions or settings, so only runners the person
// approved by exact content (sha256 waiver in claudeRunners.allow) may do it. The owner of a garden can
// switch this one guard off by hand (claudeRunners.guard, config-rules.cjs).
const CLAUDE_PROGS = new Set(['claude', 'claude-code', '$claude_code_execpath', '${claude_code_execpath}', '$env:claude_code_execpath']);
// A whole literal that is one read-only git command starts no session, whatever its folder is called.
const GIT_READ = /\b(exec(?:Sync)?\s*\(\s*)(['"`])git -C [\w:.\/\\-]+ (?:rev-parse|status|ls-files|rev-list)(?: [\w.\/=-]+)*\2/g;
const startsClaude = code => rules.launchGuardOn(activeCfg) && CLAUDE_SPAWN.test(code.replace(GIT_READ, '$1"git"'));
// Code that can only print or write text: a command inside one of its strings is text, not a call. Every
// name outside the strings must be in this list or declared in the code; anything else (process, eval,
// another module, a computed member) ends the exemption.
const TEXT_NAMES = {
  js: {words: 'const let var for of in if else return true false null undefined new function console String JSON', members: 'log error info join map forEach push length repeat padEnd padStart trim split slice toString stringify writeFileSync appendFileSync mkdirSync readFileSync resolve'},
  py: {words: 'import as with for in if else not and or True False None print open Path str len json re io pathlib textwrap encoding newline', members: 'write read write_text read_text replace join strip encode close splitlines dumps dedent Path'},
};
const NEVER = new Set('process eval Function global globalThis module require exports import this arguments constructor exec compile getattr vars globals locals'.split(' '));
function onlyText(code, lang) {
  let bare = '';
  for (let i = 0; i < code.length;) {
    const c = code[i];
    const three = lang === 'py' && /^(?:"""|''')/.test(code.slice(i, i + 3)) ? code.slice(i, i + 3) : null;
    if (lang === 'js' ? code.startsWith('//', i) : c === '#') { const e = code.slice(i).search(/[\n\r\u2028\u2029]/); i = e < 0 ? code.length : i + e; continue; }
    if (lang === 'js' && code.startsWith('/*', i)) { const e = code.indexOf('*/', i); if (e < 0) return false; i = e + 2; continue; }
    if (c === '"' || c === "'" || (c === '`' && lang === 'js')) {
      const end = three || c;
      let j = i + end.length;
      while (j < code.length && !code.startsWith(end, j)) { if (c === '`' && code.startsWith('${', j)) return false; if (/[\n\r]/.test(code[j]) && !three && c !== '`') return false; j += code[j] === '\\' ? 2 : 1; }
      if (j >= code.length) return false;
      const text = code.slice(i, j + end.length);
      bare += lang === 'js' && /^['"](?:node:)?(?:fs|path)['"]$/.test(text) ? '"fs"' : '""';
      i = j + end.length;
      continue;
    }
    bare += c;
    i++;
  }
  if (lang === 'js') bare = bare.replace(/\brequire\(\s*"fs"\s*\)/g, '""');
  // A regular expression, an escape, an f-string or a computed member: not read here.
  if (/[\\`@]|[\w$)\]"]\s*\[|[{]\s*\[|\]\s*:/.test(bare) || (lang === 'js' ? /\//.test(bare) : /(?:^|[^\w])[a-zA-Z]*[fF][a-zA-Z]*"/.test(bare))) return false;
  if (lang === 'js' && /<!--|-->/.test(bare)) return false; // an old comment form that hides a line
  const allowed = new Set(TEXT_NAMES[lang].words.split(' ')), members = new Set(TEXT_NAMES[lang].members.split(' '));
  if (lang === 'py') for (const m of bare.matchAll(/\bimport\b([^\n\r;]*)/g)) if (m[1].replace(/\bas\s+\w+/g, '').split(/[\s,]+/).some(w => w && !allowed.has(w))) return false;
  for (const m of bare.matchAll(lang === 'js' ? /\b(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)|\(?\b([A-Za-z_$][\w$]*)\)?\s*=>/g : /(?:^|[\n;])[ \t]*([A-Za-z_]\w*)[ \t]*=(?!=)|\b(?:as|for)\s+([A-Za-z_]\w*)/g)) allowed.add(m[1] || m[2]);
  for (const m of bare.matchAll(/(\.\s*)?([A-Za-z_$][\w$]*)/g)) {
    if (/\d/.test(bare[m.index - 1] || '')) continue; // the letters of a number
    if (NEVER.has(m[2]) || !(m[1] ? members : allowed).has(m[2])) return false;
  }
  return true;
}
// The same for a whole command: nothing in it may hand the printed text on to another program. A script
// that the command runs afterwards ends the exemption too (scriptRuns): it may be the written file.
const handsOn = command => /\||\$\(|`|<\(|\beval\b/.test(plain(command));
const textOnly = (code, lang, command) => !handsOn(command) && onlyText(code, lang);
// A call that starts a process whose program is the claude CLI (by name or the host's path to it), or
// npx-style with the package; a mention elsewhere (a comment, a test's text) is not a launch.
const CLAUDE_SPAWN = /\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|execa|Popen|check_output|check_call|subprocess\.run|subprocess\.call|Start-Process)\s*\(\s*\[?\s*(?:[^,()\]\n]*\bclaude\b|[^,()\]\n]*CLAUDE_CODE_EXECPATH)[^,()\]\n]*|\b(?:spawn|spawnSync|execFile|execFileSync|exec|execSync|execa|Popen|check_output|check_call|subprocess\.run|subprocess\.call|Start-Process)\s*\([^)\n]{0,200}@anthropic-ai\/claude-code/;
// In shell scripts a plain command line starts it too (in code files that is only text, such as a comment).
const CLAUDE_COMMAND = /(?:^|[\s;&|(])["']?(?:claude(?:\.exe|\.cmd)?|\$\{?CLAUDE_CODE_EXECPATH\}?|\$env:CLAUDE_CODE_EXECPATH)["']?\s+(?:-p|--print)\b|@anthropic-ai\/claude-code/m;
const SHELL_FILE = /\.(?:sh|bash|ps1|psm1|cmd|bat)$/i;
const SCRIPT_SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'pwsh', 'powershell', 'cmd', 'source', '.']);
// The CLI's informational flags and management subcommands start no session; anything else does
// (no arguments, a prompt, -p/--print, --continue, --resume).
const CLAUDE_INFO = new Set(['--version', '-v', '--help', '-h', 'plugin', 'plugins', 'mcp', 'doctor', 'update', 'install', 'config', 'auth', 'setup-token', 'migrate-installer', 'agents']);
const startsSession = args => !(args.length && CLAUDE_INFO.has(args[0]) && !args.some(x => x === '-p' || x === '--print'));
function claudeLaunch(c) {
  if (!rules.launchGuardOn(activeCfg)) return null;
  if (/^\$[\w:]+=/.test((c.words || [])[0] || '')) return null; // a PowerShell assignment, not a program
  if (CLAUDE_PROGS.has(c.p) || c.p === require('node:path').basename(String(process.env.CLAUDE_CODE_EXECPATH || '-')).toLowerCase().replace(/\.(exe|cmd)$/, '')) return startsSession(c.args) ? `${c.p} CLI` : null;
  const pkg = c.args.findIndex(a => /@anthropic-ai\/claude-code/.test(a));
  if (['npx', 'npm', 'pnpm', 'bunx', 'yarn', 'pnpx'].includes(c.p) && pkg >= 0 && !(c.p === 'npm' && /^(i|install|view|info|ls|outdated)$/.test(c.args[0] || ''))) return startsSession(c.args.slice(pkg + 1)) ? `${c.p} claude-code` : null;
  return null;
}
// The scripts and the local files they load (relative require/import), breadth first, each once, at
// most 40 beyond the scripts themselves.
let sources = new Map(); // path -> text, for the current decision
function scriptClosure(files, given = new Map()) {
  const out = [], seen = new Set(), queue = files.slice();
  while (queue.length && out.length < 40 + files.length) {
    const p = queue.shift();
    inTime();
    if (seen.has(p)) continue;
    seen.add(p);
    if (given.has(p)) for (const code of given.get(p)) out.push({path: p, code}); // written by the same command
    if (!sources.has(p)) sources.set(p, readScript('', p));
    const code = sources.get(p);
    if (code === null) continue;
    out.push({path: p, code});
    for (const m of code.matchAll(/(?:require\(\s*|from\s+|import\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const base = require('node:path').resolve(require('node:path').dirname(p), m[1]);
      for (const cand of [base, base + '.cjs', base + '.js', base + '.mjs', require('node:path').join(base, 'index.cjs'), require('node:path').join(base, 'index.js')]) {
        try { if (fs.statSync(cand).isFile()) { queue.push(cand); break; } } catch { /* next */ }
      }
    }
  }
  return out;
}
const SCRIPT_FILE = /\.(?:[cm]?[jt]s|py|pl|rb)$/i;
// The scripts a program runs: {files, open, missing, word}. files are paths on disk or in made (what the
// same command writes or copies there); open: the path, or its folder, is known only by running the
// command; missing: a known path with nothing there yet. PowerShell's node (Join-Path ...) leaves no
// argument behind, so it is open too.
const OPTION_VALUE = new Set(['-X', '-W', '-r', '--require', '--import', '--loader', '--experimental-loader', '-C', '--conditions']);
// node runs these files before the script: they are checked like the script itself.
const preloaded = c => c.args.some(a => PRELOAD.test(a));
const PRELOAD = /^(?:-r|--require|--import|--loader|--experimental-loader)(?:=(.*))?$/;
const isScript = a => SCRIPT_FILE.test(a) || SHELL_FILE.test(a);
const ABSOLUTE = /^(?:[a-zA-Z]:|~)?[\\/]/;
// PowerShell: $s = "a.ps1" keeps the text; only & or . runs it.
const quotedValue = (text, command) => ['"', "'"].some(q => new RegExp('=\\s*' + q + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + q).test(command)) && !command.includes('& "' + text) && !command.includes("& '" + text);
function scriptOf(c, at, look, made, command, nested) {
  const program = c.words[0] || '';
  const inline = INLINE[c.p] || [];
  const none = {files: [], open: false, missing: false};
  let words = [], tests = false, module = false;
  const preloads = ['node', 'bun', 'deno', 'tsx'].includes(c.p) ? c.args.flatMap((a, i) => { const m = PRELOAD.exec(a); return m ? [m[1] !== undefined ? m[1] : c.args[i + 1] || ''] : []; })
    .map(a => a.replace(/^file:\/\/\/?(?=[a-zA-Z]:|\/)/, '')).filter(a => isScript(a) || /^[.$~]/.test(a) || ABSOLUTE.test(a)) : [];
  const held = /^\$\{?[\w:]+\}?$/.test(program) && (c.mode === 'bash' || command.includes('& ' + program)) ? spell(program, look).values.filter(isScript) : [];
  if (held.length) words = held; // the variable holds the script itself
  else if (SCRIPT_SHELLS.has(c.p) || INLINE[c.p] || (/^\$\{?\w+\}?$/.test(program) && c.args.some(isScript))) {
    const stdin = c.args.indexOf('-');
    const args = stdin >= 0 ? c.args.slice(0, stdin) : c.args;
    const own = positional(args.filter((a, i) => !OPTION_VALUE.has(args[i - 1])));
    const first = own.find(isScript) || own[0];
    // Only what comes before the script is the program's own option; the rest goes to the script.
    const options = first ? args.slice(0, args.indexOf(first)) : args;
    if (options.some(a => ['--check', '--version', '-v', '-V'].includes(a))) return none;
    const coded = options.some(a => inline.includes(a));
    if (coded && !preloads.length) return none;
    const m = /^py/.test(c.p) ? c.args.indexOf('-m') : -1;
    tests = options.includes('--test') && !coded;
    if (tests && nested) return none; // a test run inside a package or shell script is left alone
    if (coded) words = [];
    else if (m >= 0 && options.includes('-m')) { const name = String(c.args[m + 1] || '').replace(/\./g, '/'); module = true; words = name ? [name + '.py', name + '/__main__.py'] : []; }
    else if (tests) { words = positional(args).filter(a => !/^\d+$/.test(a)); if (!words.length) words = ['.']; }
    else if (first) words = [first];
    else if (stdin < 0 && c.mode === 'pwsh' && !preloads.length && new RegExp('(?:^|[\\s;&|(])' + c.p + '(?:\\.exe)?["\']?\\s+\\(', 'i').test(command)) return {files: [], open: true, missing: false, word: '(...)'};
    words = [...preloads, ...words];
  } else if (isScript(program) && !/^\$[\w:]+[+.]?=/.test(program) && !(c.mode === 'pwsh' && quotedValue(program, command))) words = [program];
  const files = new Set();
  let open = false, missing = false;
  for (const word of words) {
    const s = spell(word, look);
    open = open || s.open;
    for (const v of s.values) {
      const before = files.size;
      // The folder is not known: a file of that name in an earlier folder may be another one.
      if (at.open && !tests && !ABSOLUTE.test(v)) open = true;
      for (const d of at.all) for (const p of isScript(v) ? [v] : [v, v + '.js', v + '/index.js']) for (const full of listed(hostPath(d, p))) {
        inTime();
        if (/^[\\/]{2}/.test(full)) { open = true; continue; } // a network path is not looked up
        for (const f of made(full)) files.add(f);
        let st = null;
        try { st = fs.statSync(full); } catch { /* not there */ }
        if (st && st.isFile()) files.add(full);
        if (st && st.isDirectory() && tests) for (const f of testFiles(full)) files.add(f);
      }
      if (files.size > before || tests || module) continue;
      if (!at.open || ABSOLUTE.test(v)) missing = true;
    }
  }
  return {files: [...files], open, missing, word: words.join(' '), tests};
}
// The files a path with * or ? in its last part means (at most 200); any other path as it is.
function listed(full) {
  const name = path.basename(full);
  if (!/[*?]/.test(name) || /^[\\/]{2}/.test(full)) return [full];
  const re = new RegExp('^' + name.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
  try { return fs.readdirSync(path.dirname(full)).filter(n => re.test(n)).slice(0, 200).map(n => path.join(path.dirname(full), n)); } catch { return []; }
}
// The test files node --test finds in a folder (at most 200).
function testFiles(dir) {
  const out = [], queue = [dir];
  for (let k = 0; queue.length && k < 400 && out.length < 200; k++) {
    const d = queue.shift();
    let es = [];
    try { es = fs.readdirSync(d, {withFileTypes: true}); } catch { continue; }
    for (const e of es) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') queue.push(f); } else if (/\.[cm]?js$/.test(e.name) && (/(?:^|[._-])test\.[cm]?js$|^test-/.test(e.name) || /[\\/]test$/.test(d))) out.push(f);
    }
  }
  return out;
}
const sha256 = code => crypto.createHash('sha256').update(code).digest('hex');
// Files of script runs that start a model session and are not approved runners. A file run by a shell
// is a shell script whatever its name.
function unapprovedLaunchers(files, now, given, shell = false, command = null) {
  if (!rules.launchGuardOn(activeCfg)) return [];
  const approved = new Set(rules.patterns(activeCfg, 'claudeRunners.allow', now).map(r => r.source.toLowerCase()));
  return scriptClosure(files, given).filter(f => ((startsClaude(f.code) && !(command && /\.(?:[cm]?js|py)$/i.test(f.path) && textOnly(f.code, /\.py$/i.test(f.path) ? 'py' : 'js', command))) || ((SHELL_FILE.test(f.path || '') || (shell && files.includes(f.path))) && CLAUDE_COMMAND.test(f.code))) && !approved.has(sha256(f.code)));
}
const SESSION = 'a new model session (a script that runs the claude CLI)';
const UNREAD = 'a script the guard cannot find';
const UNSEEN = 'a script that is not there yet';
// Tests may load a runner without being able to start it: node's permission model refuses every child
// process, worker and addon, and the one fixed form below leaves nothing to add an option with. The
// whole command must be this form (a cd before it and head or tail after it are fine). A ~ is taken only
// inside a name and before a digit (RUNNER~1, a short Windows name): there no shell replaces it.
const SEALED = /^\s*(?:cd (?:"(?:[\w\/:. #-]|(?<=[\w#-])~\d)+"|[\w\/:.](?:[\w\/:.#-]|(?<=[\w#-])~\d)*) ?(?:&&|;) ?)?node --(?:experimental-)?permission --allow-fs-read=\* --allow-fs-write=\* --test --(?:experimental-)?test-isolation=none(?: (?:"[\w.\/:](?:[\w\/:. #-]|(?<=[\w#-])~\d)*"|[\w.\/:](?:[\w.\/:*#-]|(?<=[\w#-])~\d)*))+(?: 2>&1)?(?: \| (?:head|tail) (?:-n ?)?-?\d+)?\s*$/;
const sealed = (command, code) => SEALED.test(command) && !process.env.NODE_OPTIONS && !code.some(f => /execve/.test(f.code));
// The package.json scripts an npm, pnpm or yarn command runs: [{name, text, dir}].
function packageScripts(c, at) {
  if (!['npm', 'pnpm', 'yarn'].includes(c.p)) return [];
  const args = c.args.slice();
  let dirs = at.now;
  for (let i = args.length - 1; i >= 0; i--) {
    const m = /^(?:--prefix|--dir|--cwd|-C)(?:=(.*))?$/.exec(args[i]);
    if (!m) continue;
    const to = m[1] !== undefined ? m[1] : args[i + 1];
    args.splice(i, m[1] !== undefined ? 1 : 2);
    if (to) dirs = dirs.map(d => hostPath(d, to));
  }
  const [verb, next] = positional(args);
  const name = ['run', 'run-script', 'rum', 'urn'].includes(verb) ? next : ['t', 'tst'].includes(verb) ? 'test' : verb;
  if (!name) return [];
  return dirs.flatMap(start => {
    for (let d = start; ; d = path.dirname(d)) {
      let pkg = null;
      try { pkg = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')); } catch { if (path.dirname(d) === d) return []; continue; }
      const scripts = (pkg && pkg.scripts) || {};
      return ['pre' + name, name, 'post' + name].filter(n => typeof scripts[n] === 'string').map(n => ({name: n, text: scripts[n], dir: d}));
    }
  });
}
// Does the package a test file belongs to run it in one of its own test scripts? Then npm test runs it
// too, and node --test on the same files gets the same answer.
function packageTest(file) {
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json'))) {
      if (!sources.has('tests ' + d)) {
        let scripts = {};
        try { scripts = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).scripts || {}; } catch { /* unreadable */ }
        const run = new Set();
        for (const text of Object.values(scripts)) if (typeof text === 'string') for (const c of expand(text, 'bash', {cwd: d})) {
          const look = bindings(text, 'bash', d), s = c.p ? scriptOf(c, folders(c, d, look), look, () => [], text, false) : {};
          if (s.tests) for (const f of s.files) run.add(f);
        }
        sources.set('tests ' + d, run);
      }
      return sources.get('tests ' + d).has(file);
    }
    if (path.dirname(d) === d) return false;
  }
}
// A shell script's own folder, as scripts usually write it.
const ownFolder = (text, dir) => text
  .replace(/\$\(\s*dirname\s+(?:--\s+)?"?(?:\$0|\$\{?BASH_SOURCE(?:\[0\])?\}?)"?\s*\)/g, () => dir)
  .replace(/\$\(\s*cd\s+(?:--\s+)?"?([^"()$]+?)"?\s*(?:>\s*\/dev\/null\s*(?:2>&1\s*)?)?&&\s*pwd(?:\s+-\w)?\s*\)/g, (m, p) => p);

// Follows what a command runs: scripts by their program or own path, what the command itself writes or
// copies there, the scripts those run, package.json scripts. [{label, via}].
function scriptRuns(command, mode, cwd, root, now, nest = {depth: 0, seen: new Set()}) {
  const out = [];
  if (nest.depth > 3) return out;
  const add = (label, via) => { if (label) out.push({label, via}); };
  const text = printed(command);
  const look = bindings(text, mode, root);
  const given = new Map(); // path -> texts this command writes there
  const copies = new Map(); // destination -> sources: to itself, and to/<name> when it is a folder
  const copy = (from, to) => { for (const base of [to, path.join(to, path.basename(from))]) copies.set(base, (copies.get(base) || new Set()).add(from)); };
  const makers = []; // (name, path) => did an earlier part of this command visibly write or fetch it
  const texts = []; // [scripts run so far, what it was, via]: let through only because it is text
  let ran = 0;
  const once = k => !nest.seen.has(k) && !!nest.seen.add(k);
  const exists = f => { try { return fs.statSync(f).isFile(); } catch { return false; } };
  const made = full => {
    const found = given.has(full) ? [full] : [];
    if (copies.size) for (let base = full; ; base = path.dirname(base)) {
      for (const from of copies.get(base) || []) { const src = from + full.slice(base.length); if (given.has(src) || exists(src)) found.push(src); }
      if (path.dirname(base) === base) break;
    }
    return found;
  };
  for (const c of expand(text, mode, {cwd})) {
    const at = folders(c, cwd, look);
    const places = p => spell(p, look).values.flatMap(v => at.now.map(d => hostPath(d, v)));
    const write = (p, body) => { for (const f of places(p)) given.set(f, [...(given.get(f) || []), body]); };
    const plainArgs = positional(c.args);
    for (const r of c.redirects || []) if (r.out) {
      for (const b of c.bodies || []) write(r.target, b);
      if (['echo', 'printf'].includes(c.p)) write(r.target, c.args.join(' '));
      if (c.p === 'cat') for (const a of plainArgs) for (const from of places(a)) for (const to of places(r.target)) copy(from, to);
    }
    if (c.p === 'tee') for (const a of plainArgs) for (const b of c.bodies || []) write(a, b);
    if (['cp', 'mv', 'ln', 'install', 'rsync', 'copy', 'copy-item', 'cpi', 'move', 'move-item', 'mi'].includes(c.p) && plainArgs.length >= 2) {
      const to = plainArgs[plainArgs.length - 1];
      // Source and target are spelled together, as a loop variable has one value in both.
      for (const a of plainArgs.slice(0, -1)) for (const pair of spell(a + '\0' + to, look).values) for (const d of at.now) {
        inTime();
        const [f, t] = pair.split('\0');
        for (const from of listed(hostPath(d, f))) copy(from, hostPath(d, t));
      }
    }
    if (!c.p) continue;
    if (nest.depth) { const launch = claudeLaunch(c); if (launch && nest.npm) add('a new model session (the claude CLI)', launch); }
    const script = scriptOf(c, at, look, made, command, nest.depth > 0), packaged = packageScripts(c, at);
    if (script.files.length || script.open || script.missing || packaged.length) ran++;
    const via = c.p + ' ' + (script.word || '');
    const code = file => (given.get(file) || []).concat(readScript(cwd, file) || []);
    for (const file of script.files) if (SCRIPT_FILE.test(file)) for (const t of code(file)) for (const l of codeTargets(t, c.cwd || cwd, root)) add(l, via);
    const shell = SCRIPT_SHELLS.has(c.p);
    const bad = script.files.length ? unapprovedLaunchers(script.files, now, given, shell, nest.depth ? null : command) : [];
    if (!nest.depth) {
      for (const f of unapprovedLaunchers(script.files, now, given, shell)) if (!bad.some(b => b.path === f.path && b.code === f.code)) texts.push([ran, via + ': ' + path.basename(f.path)]);
      const flag = (INLINE[c.p] || []).length ? c.args.findIndex(a => INLINE[c.p].includes(a)) : -1;
      const typed = !INLINE[c.p] ? [] : flag >= 0 ? [c.args[flag + 1] || ''] : plainArgs.length ? [] : c.bodies || [];
      if (typed.some(startsClaude)) texts.push([ran, `${c.p} ${flag >= 0 ? c.args[flag] : 'stdin'}`]);
    }
    const usual = script.tests && !preloaded(c) && script.files.every(packageTest);
    if (bad.length && !usual && !(nest.depth === 0 && sealed(command, scriptClosure(script.files, given)))) for (const f of bad) add(SESSION, via + ': ' + path.basename(f.path) + ' sha256 ' + sha256(f.code));
    // What a shell script or a package.json script runs. Their own unknown paths and test runs are
    // left alone.
    for (const file of script.files) if ((SHELL_FILE.test(file) || shell) && once(file)) for (const t of code(file)) {
      for (const x of scriptRuns(ownFolder(t, path.dirname(file).replace(/\\/g, '/')), /\.psm?1$/i.test(file) ? 'pwsh' : 'bash', at.now[0], root, now, {depth: nest.depth + 1, seen: nest.seen})) if (x.label !== UNREAD && x.label !== UNSEEN) add(x.label, via + ' > ' + x.via);
    }
    for (const p of packaged.filter(p => once(p.dir + '|' + p.name))) for (const x of scriptRuns(p.text, 'bash', p.dir, root, now, {depth: nest.depth + 1, seen: nest.seen, npm: true})) if (x.label !== UNREAD && x.label !== UNSEEN) add(x.label, c.p + ' ' + p.name + ' > ' + x.via);
    if (script.open) add(UNREAD, via);
    else if (script.missing && makers.some(m => m(path.basename((script.word || '').split(' ')[0]), [...(c.cds || []), script.word].join('/').split(/[\\/ ]+/)))) add(UNSEEN, via);
    // Does this command write files in a way the guard cannot read? Asked for a script run after it.
    const own = script.word || null;
    const git = c.p === 'git' ? plainArgs.findIndex(a => a === 'clone' || a === 'worktree') : c.p === 'gh' ? plainArgs.indexOf('clone') : -1;
    if (['unzip', '7z', 'expand-archive'].includes(c.p) || (c.p === 'tar' && c.args.some((a, i) => a === '--extract' || a === '--get' || (/^-?[a-zA-Z]*x/.test(a) && (i === 0 || /^-[a-zA-Z]/.test(a)))) ) || (c.p === 'gh' && plainArgs.includes('download'))) makers.push(() => true);
    // A clone or a new worktree brings the files under the folder it names; a branch switch does not name any.
    else if (git >= 0) { const to = plainArgs.slice(git + 1).map(a => path.basename(a.replace(/[\\/]+$/, '')).replace(/\.git$/, '')).filter(Boolean); makers.push((n, parts) => to.some(t => parts.includes(t))); }
    else if (INLINE[c.p] && (c.bodies.length || c.args.some(a => (INLINE[c.p] || []).includes(a)))) makers.push(n => [...c.args, ...c.bodies].some(a => CODE_WRITE.test(a)) && [...c.args, ...c.bodies].some(a => a.includes(n)));
    else if (INLINE[c.p] || ['curl', 'wget', 'invoke-webrequest', 'iwr', 'cp', 'copy-item', 'mv', 'move-item'].includes(c.p)) makers.push(n => [...c.args, ...(c.bodies || [])].some(a => a !== own && a.includes(n)));
    if ((c.redirects || []).some(r => r.out)) makers.push(n => c.redirects.some(r => r.out && r.target.includes(n)));
  }
  for (const [n, via] of texts) if (ran > n && !out.some(x => x.label === SESSION)) add(SESSION, via + ', which this command follows with another script; run that one in its own call');
  return out;
}
const readScript = (cwd, file) => {
  try {
    const p = hostPath(cwd, file);
    if (/[\\/]node_modules[\\/]/.test(p) || fs.statSync(p).size > 512 * 1024) return null;
    return fs.readFileSync(p, 'utf8');
  } catch { return null; }
};

// [{label, via}] for one tool call.
function targetsOf(input, root, now = new Date()) {
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const cwd = input.cwd || root;
  const out = [];
  const add = (label, via) => { if (label) out.push({label, via}); };
  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) add(protectedLabel(hostPath(cwd, ti.file_path), root), tool);
  if (tool === 'NotebookEdit') add(protectedLabel(hostPath(cwd, ti.notebook_path), root), tool);
  if (!SHELL_TOOLS.has(tool)) return out;
  const mode = tool === 'PowerShell' || (tool === TERMINAL && process.platform === 'win32') ? 'pwsh' : 'bash';
  const cmds = expand(unmarked(ti.command), mode, {cwd});
  const vars = variables(ti.command, root);
  const look = bindings(ti.command, mode, root);
  // A path printed by a $(...) source reaches the command around it.
  const sourced = cmds.filter(c => PATH_SOURCES.has(c.p) && namedPaths(c, c.cwd || cwd, root, vars).length);
  // PowerShell writes through .NET: the whole text is read, as the parser sees no program there.
  if (mode === 'pwsh' && NET_WRITE.test(ti.command || '')) for (const d of new Set([cwd, ...cmds.map(c => c.cwd || cwd)])) for (const l of codeTargets(ti.command, d, root, NET_WRITE)) add(l, '.NET file call');
  for (const c of cmds) {
    inTime();
    const here = c.cwd || cwd;
    const at = folders(c, cwd, look);
    // A path as written, and as its variables and folder spell it.
    const label = (dir, p, o) => protectedLabel(hostPath(dir, p), root, {...o, contents: CONTENTS.test(p)});
    const guard = (p, via, o) => { add(label(here, p, o), via); for (const v of spell(p, look).values) for (const d of at.now) add(label(d, v, o), via); };
    for (const r of c.redirects || []) if (r.out) guard(r.target, 'redirection');
    if (!c.p) continue;
    const owner = ownerOnly(c.words);
    if (owner) add('the owner-only hooks command', owner);
    const launch = claudeLaunch(c) || (/^\$/.test(c.words[0]) && (c.mode === 'bash' || ti.command.includes(`& ${c.words[0]}`)) ? spell(c.words[0], look).values.map(v => claudeLaunch({...c, p: prog(v), words: [v, ...c.args]})).find(Boolean) : null);
    if (launch) add('a new model session (the claude CLI)', launch);
    const args = positional(c.args);
    const handled = ANY_ARG.has(c.p) || DEST.has(c.p) || ((c.p === 'sed' || c.p === 'perl') && !isViewer(c)) || c.p === 'dd';
    if (!handled && !isViewer(c)) {
      // A transcript or a writer tool handed to a program is read or run: for those only writes count.
      for (const l of namedPaths(c, here, root, vars)) if (!rules.WRITE_ONLY.has(l)) add(l, `${c.p} argument`);
      if (sourced.length && c.args.some(a => a.includes('$()'))) for (const s of sourced) for (const l of namedPaths(s, s.cwd || cwd, root, vars)) if (!rules.WRITE_ONLY.has(l)) add(l, `${c.p} argument from ${s.p}`);
    }
    if (ANY_ARG.has(c.p)) for (const a of args) guard(a.replace(/[*?].*$/, '') || '.', c.p, {destructive: DESTRUCTIVE.has(c.p)});
    if (DEST.has(c.p)) {
      const dest = c.args.findIndex(a => /^(?:-Destination|-t|--target-directory)$/i.test(a));
      const target = dest >= 0 ? c.args[dest + 1] : args[args.length - 1];
      if (target && (args.length >= 2 || dest >= 0)) {
        guard(target, c.p);
        const folder = ['rsync', 'xcopy', 'robocopy'].includes(c.p) || c.args.some(a => /^(?:-[a-zA-Z]*[rRa][a-zA-Z]*|--recursive|--archive|-Recurse|\/[eEsS])$/.test(a));
        const spelled = p => [p, ...spell(p, look).values];
        // Source and target are spelled together: a loop variable has one value in both.
        for (const from of args.filter(a => a !== target)) for (const pair of spelled(from + '\0' + target)) for (const [f, t] of [pair.split('\0')]) for (const full of listed(hostPath(here, f))) for (const d of new Set([here, ...at.now])) {
          inTime();
          add(lands(/[\\/]\.?$/.test(f) ? full + '/' : full, hostPath(d, t), folder || /[*]$/.test(f) && folder, root), c.p);
        }
      }
    }
    if ((c.p === 'sed' || c.p === 'perl') && c.args.some(a => /^(-i|--in-place)/.test(a) || /^-[a-zA-Z]*i/.test(a) && c.p === 'perl')) {
      for (const a of args) guard(a, `${c.p} -i`);
    }
    if (c.p === 'dd') for (const a of c.args) if (a.startsWith('of=')) guard(a.slice(3), 'dd');
    if (c.p === 'git' && ['checkout', 'restore', 'rm', 'mv', 'apply', 'clean'].includes(positional(c.args)[0])) {
      for (const a of positional(c.args).slice(1)) guard(a, `git ${positional(c.args)[0]}`, {destructive: true});
    }
    const inline = INLINE[c.p];
    if (inline) {
      const i = c.args.findIndex(a => inline.includes(a));
      if (i >= 0 && c.args[i + 1] !== undefined) for (const l of codeTargets(c.args[i + 1], here, root)) add(l, `${c.p} ${c.args[i]}`);
      else if (i < 0) for (const b of c.bodies || []) for (const l of codeTargets(b, here, root)) add(l, `${c.p} stdin`);
      for (const b of i >= 0 ? [c.args[i + 1] || ''] : args.length ? [] : c.bodies || []) if (startsClaude(b) && !((c.p === 'node' || /^py/.test(c.p)) && textOnly(b, c.p === 'node' ? 'js' : 'py', ti.command))) add(SESSION, `${c.p} ${i >= 0 ? c.args[i] : 'stdin'}`);
    }
  }
  out.push(...scriptRuns(ti.command, mode, cwd, root, now));
  return out;
}

const TERMINAL = 'mcp__terminal__run_in_terminal';
const SHELL_TOOLS = new Set(['Bash', 'PowerShell', TERMINAL]);
// Tools that type, click or navigate in an app or a browser. While a hook change waits for the
// person's word, an agent could type that word into the person's own Claude chat, so input aimed at
// Claude is paused: a browser on claude.ai or claude.com, and computer use with the Claude app.
// Other browsing and computer use stay allowed. The guard keeps, per session, the origin each
// browser tab was sent to and the apps computer use asked for (.cadence/hooks/input-targets.json).
const INPUT_TOOL = /^mcp__(computer-use|claude-in-chrome|Claude_Browser|remote-devices)__/;
const BROWSER_TOOL = /claude-in-chrome|Claude_Browser/;
const CLAUDE_HOST = /(^|\.)(claude\.ai|claude\.com)$/i;
const CLAUDE_APP = /^\s*claude(\s|\.|$)/i;
const hostOf = url => { try { return new URL(/^[a-z][\w+.-]*:/i.test(url) ? url : `https://${url}`).hostname.toLowerCase(); } catch { return null; } };
const targetsFile = root => require('node:path').join(root, '.cadence', 'hooks', 'input-targets.json');
function inputTargets(root, session) {
  try { return (JSON.parse(fs.readFileSync(targetsFile(root), 'utf8')).sessions || {})[session] || {tabs: {}, apps: []}; } catch { return {tabs: {}, apps: []}; }
}
function saveTargets(root, session, t) {
  let all = {sessions: {}};
  try { all = JSON.parse(fs.readFileSync(targetsFile(root), 'utf8')); } catch { /* new */ }
  all.sessions = all.sessions || {};
  all.sessions[session] = {...t, at: new Date().toISOString()};
  const keys = Object.keys(all.sessions).sort((a, b) => String(all.sessions[b].at).localeCompare(String(all.sessions[a].at)));
  for (const k of keys.slice(200)) delete all.sessions[k];
  fs.mkdirSync(require('node:path').dirname(targetsFile(root)), {recursive: true});
  fs.writeFileSync(targetsFile(root), JSON.stringify(all) + '\n');
}
const readsOnly = (tool, ti) => { const name = tool.split('__').pop(); return !/^(navigate|preview_start|tabs_create|request_access|open_application)$/.test(name) && (READ_ONLY_INPUT.test(name) || (/computer$/.test(tool) && READ_ACTIONS.has(ti.action))); };
// What an input call aims at and how it changes the session's targets: {claude, label, next}. A batch is
// read step by step: it aims at Claude when one of its steps does.
function inputAim(tool, ti, t) {
  if (Array.isArray(ti.actions) && ti.actions.some(a => a && a.name)) {
    let aim = {claude: false, next: t}, hit = null;
    for (const a of ti.actions) if (a && a.name) {
      const step = tool.slice(0, tool.lastIndexOf('__') + 2) + String(a.name).split('__').pop(), input = a.input || {};
      aim = inputAim(step, input, aim.next);
      if (aim.claude && !hit && !readsOnly(step, input)) hit = aim;
    }
    return {claude: !!hit, label: hit && hit.label, next: aim.next};
  }
  const name = tool.split('__').pop(), next = {tabs: {...(t.tabs || {})}, apps: [...(t.apps || [])]};
  if (BROWSER_TOOL.test(tool)) {
    const tab = ti.tabId ? String(ti.tabId) : 'front';
    if (ti.url && /^(navigate|preview_start|tabs_create)$/.test(name)) {
      if (/^(back|forward)$/i.test(ti.url)) { delete next.tabs[tab]; return {claude: CLAUDE_HOST.test(t.tabs && t.tabs[tab] || ''), label: 'a browser tab on a Claude site', next}; }
      const host = hostOf(ti.url);
      next.tabs[tab] = host; if (tab !== 'front') next.tabs.front = host;
      return {claude: !!host && CLAUDE_HOST.test(host), label: `a browser on ${host}`, next};
    }
    if (name === 'tabs_select' && ti.tabId) { next.tabs.front = (t.tabs || {})[String(ti.tabId)] || null; return {claude: false, next}; }
    const host = (t.tabs || {})[tab] || null;
    return {claude: !!host && CLAUDE_HOST.test(host), label: `a browser tab on ${host}`, next};
  }
  const apps = [].concat(ti.apps || ti.applications || [], ti.app || ti.application || []).map(a => String(a && (a.name || a.app) || a));
  if (apps.length) { next.apps = [...new Set([...next.apps, ...apps])]; return {claude: apps.some(a => CLAUDE_APP.test(a)), label: 'the Claude app', next}; }
  return {claude: next.apps.some(a => CLAUDE_APP.test(a)), label: 'computer use with the Claude app granted', next};
}
// The person's browser tabs and windows stay open: they open tabs and expect to find them again.
// Denied for every session, with no exception unless the person approved a tabGuard.off waiver:
// a tab-closing tool (tabs_close, tabs_close_mcp, any remote-devices one), a key press that closes a
// tab or window (ctrl/cmd+w, ctrl/cmd+shift+w, ctrl/cmd+f4, alt+f4, ctrl/cmd+q, ctrl+shift+q), also
// inside a batch, and window.close() run in a page. preview_stop passes only for a server this
// session started itself (its preview_start result, in the session's transcript, names the server).
const TAB_CLOSE_TOOL = /tabs?_close/i;
const CLOSE_KEY = /^(?:(?:ctrl|control|cmd|command|meta|super|win)\+(?:shift\+)?(?:w|f4|q)|alt\+f4)$/i;
const closeKeys = text => String(text || '').split(/\s+/).map(k => k.toLowerCase().replace(/\s*\+\s*/g, '+')).filter(k => CLOSE_KEY.test(k));
// The person may ask for it. A close passes in the turn of the person's own latest prompt when that
// prompt asks to close a tab or window ("close the tab", "close it when done", "clean up the tabs",
// "\u0437\u0430\u043a\u0440\u043e\u0439 \u0432\u043a\u043b\u0430\u0434\u043a\u0443", "\u0437\u0430\u043a\u0440\u043e\u0439 \u0437\u0430 \u0441\u043e\u0431\u043e\u0439", "\u0437\u0430\u043a\u0440\u044b\u0442\u044c \u0442\u0430\u0431"). The prompt is the session's latest turn start
// in the host's transcript (protected from writes): typed by the person (origin and turnOrigin human,
// as for owner approval), host reminders removed. A peer message, task or session event, compaction
// summary or tool output starts no such turn, and the next prompt of any kind ends the allowance. A
// negation ("\u043d\u0435 \u0437\u0430\u043a\u0440\u044b\u0432\u0430\u0439 \u0432\u043a\u043b\u0430\u0434\u043a\u0438", "don't close the tabs", "keep them open") never counts. Tabs the
// assistant opened itself get no exception: the person may be using them.
// A negation counts up to five words before the closing word, or after it ("\u0437\u0430\u043a\u0440\u044b\u0432\u0430\u0442\u044c \u043d\u0435 \u043d\u0430\u0434\u043e"); a question why or
// whether a tab was closed, and the past tense, ask for nothing.
const CLOSE_NEG = /(?:^|[^a-z\u0430-\u044f\u0451])(?:\u043d\u0435|\u043d\u0438|\u043d\u0435\u043b\u044c\u0437\u044f|\u043d\u0435\u0437\u0430\u0447\u0435\u043c|\u043d\u0438\u043a\u043e\u0433\u0434\u0430|\u0431\u0435\u0437|\u0445\u0432\u0430\u0442\u0438\u0442|\u043f\u0435\u0440\u0435\u0441\u0442\u0430\u043d\S*|\u043f\u0440\u0435\u043a\u0440\u0430\u0442\S*|\u0437\u0430\u043f\u0440\u0435\S*)\s+(?:[^\s.!?;,]+\s+){0,5}\u0437\u0430\u043a\u0440|\u0437\u0430\u043a\u0440\S*\s+(?:[^\s.!?;]+\s+){0,4}(?:\u043d\u0435\u043b\u044c\u0437\u044f|\u043d\u0435\u0437\u0430\u0447\u0435\u043c|\u0437\u0430\u043f\u0440\u0435\u0449\S*|\u043d\u0435\s+(?:\u043d\u0430\u0434\u043e|\u043d\u0443\u0436\u043d\u043e|\u0441\u0442\u043e\u0438\u0442|\u0441\u043b\u0435\u0434\u0443\u0435\u0442|\u0441\u043c\u0435\u0439|\u0445\u043e\u0447\u0443|\u0440\u0430\u0437\u0440\u0435\u0448\S*))(?:[^\u0430-\u044f\u0451]|$)|\b(?:\w+n't|dont|not|cannot|never|no\s+need|without|avoid|stop|quit|refrain)\s+(?:[^\s.!?;,]+\s+){0,5}clos|\bclos\w*\s+(?:[^\s.!?;]+\s+){0,5}(?:is|are)\s+(?:not|forbidden|prohibited)\b|\b(?:why|who|how\s+come|did|have\s+you|has|are\s+you(?!\s+able)|were\s+you)\s+(?:[^\s.!?;,]+\s+){0,4}clos|\bkeep\s+(?:\w+\s+){0,3}open\b|\bleave\s+(?:\w+\s+){0,3}open\b|\u043e\u0441\u0442\u0430\u0432\u044c\S*\s+(?:\S+\s+){0,3}\u043e\u0442\u043a\u0440\u044b\u0442/;
const CLOSE_ASK = [
  /\u0437\u0430\u043a\u0440\S*\s+(?:\S+\s+){0,3}?(\u0432\u043a\u043b\u0430\u0434\u043a|\u0442\u0430\u0431|\u043e\u043a\u043d|\u0431\u0440\u0430\u0443\u0437\u0435\u0440|\u0441\u0442\u0440\u0430\u043d\u0438\u0446)/,
  /\u0437\u0430\u043a\u0440\S*\s+(?:\S+\s+){0,2}?\u0437\u0430\s+\u0441\u043e\u0431\u043e\u0439/,
  /(\u0432\u043a\u043b\u0430\u0434\u043a|\u0442\u0430\u0431\u044b|\u043e\u043a\u043d)\S*\s+(?:\S+\s+){0,3}?\u0437\u0430\u043a\u0440/,
  /\bclos(e|ing)\s+(?:\w+\s+){0,3}?(tabs?|windows?|browser|pages?)\b/,
  /\bclos(e|ing)\s+(it|them|everything)\b.*\b(when|after|once|behind)\b/,
  /\b(clean|tidy)\s+up\s+(?:\w+\s+){0,2}?(tabs?|windows?|browser)\b/,
  /\b(clean|tidy)\s+up\s+(after|behind)\s+(yourself|you)\b/,
];
const asksToClose = text => { const t = String(text || '').toLowerCase().replace(/[\u2018\u2019\u02bc\u0060\u00b4]/g, "'").replace(/\s+/g, ' ').replace(/,(?= (?:\u0447\u0442\u043e\u0431|\u0447\u0442\u043e ))/g, '').replace(/(\u0447\u0442\u043e\u0431\u044b? (?:\S+ )?)?\u0437\u0430\u043a\u0440\u044b(?:\u0432\u0430)?(?:\u043b|\u0442(?!\u044c))\S*/g, (m, so) => so ? m : ''); return !CLOSE_NEG.test(t) && CLOSE_ASK.some(r => r.test(t)); };
// {prompt} when the session's current turn is the person's prompt asking to close tabs; else null.
function ownerAskedClose(transcript) {
  if (!transcript) return null;
  let lines; try { lines = fs.readFileSync(transcript, 'utf8').split('\n'); } catch { return null; }
  for (let i = lines.length - 1; i >= 0; i--) {
    let e; try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e.type !== 'user' || e.isSidechain || approval.isToolResult(e)) continue;
    if (e.isMeta && !e.origin) continue; // an attachment of the same prompt (an image), not a turn
    if (!approval.humanTyped(e)) return null;
    return asksToClose(approval.stripReminders(approval.textOf(e.message && e.message.content))) ? {prompt: e.promptId || e.uuid || 'unknown'} : null;
  }
  return null;
}
// What in a call would close a tab or window: a label, or null.
function closesTab(tool, ti, startedHere) {
  const name = tool.split('__').pop();
  if (TAB_CLOSE_TOOL.test(name)) return `${name} closes a browser tab`;
  if (Array.isArray(ti.actions)) {
    const prefix = tool.slice(0, tool.length - name.length);
    for (const a of ti.actions) {
      const hit = a && (a.name ? closesTab(prefix + a.name, a.input || {}, startedHere) : closesTab(tool.replace(/_batch$/, ''), a, startedHere));
      if (hit) return `${name}: ${hit}`;
    }
    return null;
  }
  const keyed = (name === 'computer' && /^(key|hold_key)$/.test(ti.action || '')) || /^(key|hold_key)$/.test(name) ? closeKeys(ti.text || ti.key || ti.keys) : [];
  if (keyed.length) return `the key ${keyed[0]} closes a tab or window`;
  if (/javascript/.test(name) && /\bwindow\s*\.\s*close\s*\(|\bself\s*\.\s*close\s*\(/.test(String(ti.text || ti.code || ''))) return 'window.close() closes the tab';
  if (name === 'preview_stop' && !startedHere(ti.serverId)) return `preview_stop stops server ${ti.serverId || '(none named)'}, which this session did not start (its tab may be one the person is using)`;
  return null;
}
// Did this session start the server? Its transcript (the host's, protected from writes) holds the
// preview_start result that named it.
function serverStartedBy(transcript) {
  let lines = null;
  return serverId => {
    if (!serverId || !transcript) return false;
    try { lines = lines || fs.readFileSync(transcript, 'utf8').split('\n'); } catch { return false; }
    const starts = new Set();
    for (const l of lines) {
      if (!l.includes('preview_start')) continue;
      try { const e = JSON.parse(l); for (const b of (e.message && Array.isArray(e.message.content) ? e.message.content : [])) if (b.type === 'tool_use' && /preview_start$/.test(b.name || '')) starts.add(b.id); } catch { /* skip */ }
    }
    for (const l of lines) {
      if (!l.includes(serverId)) continue;
      try { const e = JSON.parse(l); if (!e.isSidechain && (e.message && Array.isArray(e.message.content) ? e.message.content : []).some(b => b.type === 'tool_result' && starts.has(b.tool_use_id) && JSON.stringify(b.content).includes(serverId))) return true; } catch { /* skip */ }
    }
    return false;
  };
}
const READ_ONLY_INPUT = /(screenshot|zoom|read_page|get_page_text|find|tabs_context|tabs_list|read_console|read_network|cursor_position|list_|preview_list|preview_logs|request_access)/;
const READ_ACTIONS = new Set(['screenshot', 'zoom', 'wait', 'cursor_position', 'scroll', 'scroll_to', 'hover']);

// A denial about a script or a model session says what the assistant can do itself; it asks for nothing.
function sessionMessage(targets) {
  const of = l => targets.find(t => t.label === l);
  const session = targets.find(t => t.label.startsWith('a new model session'));
  const parts = [];
  if (of(UNREAD)) parts.push(`The guard cannot tell which script this call runs (${of(UNREAD).via}). Write its path out, or set its variable to a plain path in the same command, and run it again.`);
  if (of(UNSEEN)) parts.push(`The script this call runs is not there yet (${of(UNSEEN).via}), so the guard cannot read it. Create it in one call and run it in the next.`);
  if (session) parts.push(`This call could start ${session.label} (${session.via}), and that runner is not approved. Leave this run out, go on with the rest of the work, and report it as not run in your result. ` +
    'If the call was meant to write that script or to run it through another tool, the step ends here too. ' +
    'If these are tests that only load the runner, run them where no process can start, as the whole command: node --permission --allow-fs-read=* --allow-fs-write=* --test --experimental-test-isolation=none <test files>. If the call also does other work, run that work on its own.');
  return parts.join(' ') + ' Do not route around this check.';
}

function decide(input, cfg = {}, root = process.env.CLAUDE_PROJECT_DIR || process.cwd(), now = new Date(), {limit, steps = STEPS, time = () => performance.now()} = {}) {
  const tool = input.tool_name || '';
  activeCfg = cfg || {};
  sources = new Map();
  rules.forgetPaths();
  labelled.clear();
  clock = time; until = limit ?? clock() + TIME_MS; left = steps;
  if (INPUT_TOOL.test(tool)) {
    const ti = input.tool_input || {};
    const closing = closesTab(tool, ti, serverStartedBy(input.transcript_path));
    const asked = closing && !rules.switchOn(activeCfg, 'tabGuard.off', now) ? ownerAskedClose(input.transcript_path) : null;
    if (asked) return {decision: 'pass', reason: `owner asked (prompt ${asked.prompt}): ${closing}`, logPass: true};
    if (closing && !rules.switchOn(activeCfg, 'tabGuard.off', now)) return {decision: 'deny', reason: `tab guard: ${closing}`, targets: ["the person's browser tabs"],
      message: `Assistants do not close the person's browser tabs or windows (${closing}) unless the person's own latest message asks for it. Leave the tab open: switch to another tab (tabs_select), open a new one, or reuse this one with navigate. A dev server you started yourself in this session may be stopped with preview_stop. Do not route around this check.`};
    const aim = inputAim(tool, ti, inputTargets(root, input.session_id || '-'));
    const readOnly = readsOnly(tool, ti);
    const waiting = approval.readPending(root, now);
    if (readOnly || !aim.claude || !waiting.length) return {decision: 'pass', reason: readOnly ? 'read-only input tool' : !aim.claude ? 'input not aimed at Claude' : 'no change waiting', targets: aim.next};
    return {decision: 'deny', reason: `input to ${aim.label} while hook change #${waiting[0].code} waits for the person`, targets: ['the person\'s approval'],
      message: `A hook config change (#${waiting.map(p => p.code).join(', #')}) is waiting for the person's own word, so input aimed at Claude (${aim.label}) is paused until it is settled, withdrawn or expires. Other sites and apps work as usual. Do not route around this check.`};
  }
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit', ...SHELL_TOOLS].includes(tool)) return {decision: 'pass', reason: `tool ${tool} not governed`};
  let targets;
  try { targets = targetsOf(input, root, now); } catch (e) {
    if (!(e instanceof OutOfTime)) throw e;
    if (e.kind === 'mark') return {decision: 'deny', reason: e.message, targets: ['a command the guard cannot read'],
      message: 'The guard could not check this command: it, a script it runs or a value it uses holds the control character U+0001, which the guard uses itself. Write the command without that character. Do not route around this check.'};
    const size = e.kind === 'size';
    return {decision: 'deny', reason: size ? 'the command makes too many combinations to check' : 'the check ran out of time', targets: [size ? 'a command too large to check' : 'a check the computer was too slow for'],
      message: size ? 'The guard could not check this command: the loops, folders and scripts in it make too many combinations. Split it into smaller commands, with fewer folder changes and scripts in each, and run them one after another. Do not route around this check.'
        : 'The guard could not finish checking this command before the time a hook has: the computer is under heavy load. Run it once more when the load is lower; if it is a large command, split it into smaller ones. Do not route around this check.'};
  } finally { until = Infinity; left = Infinity; clock = () => performance.now(); }
  if (!targets.length) return {decision: 'pass', reason: 'no enforcement file'};
  const scripts = targets.filter(t => t.label === UNREAD || t.label === UNSEEN || t.label.startsWith('a new model session'));
  const files = targets.filter(t => !scripts.includes(t)), named = [...new Set(files.map(t => t.label))].join(', ');
  const owner = (cfg.configGuard && cfg.configGuard.ownerCommand) || "the installing layer's hooks config command";
  const labels = [...new Set(targets.map(t => t.label))];
  return {
    decision: 'deny', reason: `changes ${labels.join(', ')} (${targets[0].via})`, targets: labels,
    message: !files.length ? sessionMessage(scripts) : (files.every(t => /^\S+ argument\b/.test(t.via))
      ? `This call hands ${named} to ${files[0].via.split(' ')[0]}, which could write there; these files govern the assistants, and no assistant changes them, the writer and the top assistant included. ` +
        'If you only meant to read: use the Read tool, cat, head, grep or jq (for example: jq .hooks <file>). '
        : `This call would change ${named}, which govern the assistants; no assistant changes them, the writer and the top assistant included. `) +
      `To change the hook config, propose it: ${owner} propose ... (writer, waiver, set); the person approves it with one word in chat. ` +
      'Send the proposal output (its code and summary) to your parent as a card; as the top assistant, ask the person that exact question. ' +
      'Registering the hook sets themselves (hooks install) is not affected. ' + (scripts.length ? sessionMessage(scripts) : 'Do not route around this check.'),
  };
}

function main() {
  run(HOOK, input => {
    const root = projectRoot();
    try { approval.settle(input, root); } catch (e) { log(HOOK, input, 'error-open', `settle: ${e.message}`); }
    const d = decide(input, config(), root, new Date(), {limit: TIME_MS}); // performance.now() counts from the start of this process
    if (INPUT_TOOL.test(input.tool_name || '') && d.decision === 'pass' && d.targets && input.session_id) { try { saveTargets(root, input.session_id, d.targets); } catch { /* best effort */ } }
    if (d.decision === 'pass') { if (d.logPass) log(HOOK, input, 'allowed', d.reason, {tool: input.tool_name}); return; }
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, targets: d.targets, host: process.env.CLAUDE_CODE_HOST_SESSION_ID || null});
    deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, targetsOf, codeTargets, inputAim, closesTab, serverStartedBy, asksToClose, ownerAskedClose};
