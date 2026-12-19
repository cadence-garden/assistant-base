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
const protectedLabel = (t, r, o = {}) => rules.protectedLabel(t, r, {...o, cfg: activeCfg});
const HOOK = 'config-guard';

// Programs whose every path argument may be written or removed.
const ANY_ARG = new Set(['rm', 'rmdir', 'unlink', 'truncate', 'tee', 'touch', 'shred', 'chmod', 'chown', 'mv', 'del', 'erase', 'rd',
  'remove-item', 'ri', 'clear-content', 'clc', 'set-content', 'sc', 'add-content', 'ac', 'out-file', 'new-item', 'ni', 'rename-item', 'rni', 'ren',
  'move-item', 'mi', 'move', 'set-itemproperty', 'sp']);
const DESTRUCTIVE = new Set(['rm', 'rmdir', 'unlink', 'shred', 'mv', 'del', 'erase', 'rd', 'remove-item', 'ri', 'move-item', 'mi', 'move', 'rename-item', 'rni', 'ren']);
// Programs that write only their destination (the last path argument).
const DEST = new Set(['cp', 'install', 'rsync', 'ln', 'copy', 'copy-item', 'cpi', 'xcopy', 'robocopy', 'scp']);
const INLINE = {node: ['-e', '--eval', '-p', '--print'], deno: ['eval'], bun: ['-e', '--eval'], python: ['-c'], python3: ['-c'], py: ['-c'], perl: ['-e', '-E'], ruby: ['-e']};
const CODE_WRITE = /(writeFile|appendFile|createWriteStream|\brmSync|\brm\(|unlink|rename|copyFile|cpSync|truncate|write_text|write_bytes|shutil\.(copy\w*|move|rmtree)|os\.(remove|replace|rename|unlink)|open\([^)]*['"][wax+]|Set-Content|Out-File|\.write\()/;
const PATH_TEXT = /[^\s'"`;,()[\]{}]*(\.cadence[\/\\]+hooks[^\s'"`;,()[\]{}]*|\.claude[\/\\]+settings(\.local)?\.json)/gi;
// The owner-only subcommands, as separate arguments (a quoted message that mentions them is one word).
function ownerOnly(words) {
  for (let i = 0; i < words.length - 1; i++) {
    if (words[i] !== 'hooks') continue;
    if (words[i + 1] === 'remove') return 'hooks remove';
    if (words[i + 1] === 'config' && words[i + 2] && !['show', 'check', 'status', 'propose', 'pending', 'withdraw'].includes(words[i + 2])) return `hooks config ${words[i + 2]}`;
  }
  return null;
}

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

// Path arguments of a program that is not a known viewer: each argument and each --flag=value part.
function namedPaths(c, here, root, vars) {
  const out = [];
  const inline = INLINE[c.p] || [];
  const code = c.args.findIndex(a => inline.includes(a));
  for (const [i, raw] of c.args.entries()) {
    if (code >= 0 && i === code + 1) continue; // inline code: codeTargets reads it
    for (const a of substitute(raw, vars, root)) for (const p of [a, ...(a.includes('=') ? [a.slice(a.indexOf('=') + 1)] : [])]) {
      if (!p || p.startsWith('-') && !/^-[\\/]/.test(p)) continue;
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

// A `node -e '<code>' <path>...` that can only read: the one program, besides the viewers, that may be
// handed an enforcement file. Proof by a closed vocabulary, not by looking for writes: every token
// must be known, `require` appears only as require("fs").readFileSync(, `process` only as
// process.argv, only the listed functions are called, and nothing is reached by a computed name. One
// unknown token, a node option, or anything in the command that could change what `node` means (a
// function, an alias, PATH, NODE_*, a sourced file) and the call is judged as before.
const READ_CALLS = new Set(['log', 'readFileSync', 'parse', 'stringify', 'keys', 'entries', 'values', 'map', 'filter', 'slice', 'join', 'split', 'includes', 'trim', 'String', 'Number', 'Boolean']);
const READ_NAMES = new Set(['const', 'let', 'for', 'of', 'if', 'else', 'null', 'undefined', 'true', 'false', 'typeof', 'JSON', 'Object', 'console', 'String', 'Number', 'Boolean']);
const READ_NEVER = new Set(['constructor', 'prototype', '__proto__', '__defineGetter__', '__defineSetter__', 'call', 'apply', 'bind']);
const NODE_CHANGED = /\b(?:PATH|Path|NODE_\w+|BASH_ENV)\s*\+?=|\bnode\s*\(\s*\)|(?:^|[\s;&|(){}])(?:function|alias|source|eval|hash|enable|export|declare|typeset|\.)\s/;
function readsOnly(c, command) {
  if (c.p !== 'node' || c.mode !== 'bash' || c.args.length < 3 || NODE_CHANGED.test(String(command || ''))) return false;
  if (!['-e', '--eval', '-p', '--print'].includes(c.args[0]) || c.args.slice(2).some(a => a.startsWith('-'))) return false;
  // Tokens: plain strings, names, whole numbers and these marks. No template, regular expression,
  // comment, escape or assignment to a property.
  const tokens = [];
  const re = /\s+|"[^"\\\n]*"|'[^'\\\n]*'|[A-Za-z_]\w*|\d+|=>|===|!==|==|!=|&&|\|\||\?\?|\?\.|[-+().,;:?!{}[\]=<>]/y;
  const code = c.args[1];
  while (re.lastIndex < code.length) { const m = re.exec(code); if (!m) return false; if (m[0].trim()) tokens.push(m[0]); }
  const t = i => tokens[i] || '';
  const name = s => /^[A-Za-z_]/.test(s);
  const own = new Set();
  tokens.forEach((x, i) => { if (name(x) && (['const', 'let'].includes(t(i - 1)) || t(i + 1) === '=>')) own.add(x); });
  for (const x of own) if (READ_NAMES.has(x) || READ_CALLS.has(x) || x === 'require' || x === 'process') return false;
  for (let i = 0; i < tokens.length; i++) {
    const x = t(i), before = t(i - 1), after = t(i + 1);
    if (x === '(' && !(name(before) ? READ_CALLS.has(before) || ['if', 'for', 'of', 'typeof'].includes(before) || (before === 'require' && t(i - 2) !== '.') : ['', '(', ',', '=', '=>', ';', '{', '}', '?', ':', '!', '&&', '||', '??', '+', '===', '!==', '==', '!='].includes(before))) return false;
    if (x === '[' && !(/^\d+$/.test(after) && t(i + 2) === ']')) return false; // an index, never a computed name
    if (x === '=' && !(name(before) && ['const', 'let'].includes(t(i - 2)))) return false;
    if (!name(x)) continue;
    if (READ_NEVER.has(x)) return false;
    if (before === '.' || before === '?.') continue;
    if (x === 'require') { if (!(after === '(' && /^["'](?:node:)?fs["']$/.test(t(i + 2)) && t(i + 3) === ')' && t(i + 4) === '.' && t(i + 5) === 'readFileSync' && t(i + 6) === '(')) return false; continue; }
    if (x === 'process') { if (!(after === '.' && t(i + 2) === 'argv')) return false; continue; }
    if (after === ':' && ['{', ','].includes(before)) continue; // a key of an object literal
    if (!READ_NAMES.has(x) && !own.has(x)) return false;
  }
  return true;
}

// Protected paths that a snippet of code writes: a statement holding a write call and a path
// (directly, or through a variable assigned the path).
function codeTargets(code, cwd, root) {
  const hits = [];
  const label = p => protectedLabel(hostPath(cwd, p), root);
  const vars = new Set();
  for (const m of code.matchAll(/(?:const|let|var|\b)\s*([A-Za-z_$][\w$]*)\s*=\s*([^;\n]*)/g)) {
    if (/read|require|parse|load|open\(|Get-Content/i.test(m[2])) continue; // the content of a file, not its path
    for (const t of m[2].matchAll(PATH_TEXT)) if (label(t[0])) vars.add(m[1]);
  }
  for (const stmt of code.split(/[;\n]/)) {
    if (!CODE_WRITE.test(stmt)) continue;
    for (const t of stmt.matchAll(PATH_TEXT)) { const l = label(t[0]); if (l) hits.push(l); }
    for (const v of vars) if (new RegExp(`(^|[^\\w$])${v.replace(/\$/g, '\\$')}([^\\w$]|$)`).test(stmt)) hits.push(protectedLabel(path.join(root, '.cadence', 'hooks'), root));
  }
  return hits;
}

// Starting another model session from a tool call: the claude CLI itself, or a script that runs it.
// A started session could carry other instructions or settings, so only runners the person
// approved by exact content (sha256 waiver in claudeRunners.allow) may do it.
const CLAUDE_PROGS = new Set(['claude', 'claude-code', '$claude_code_execpath', '${claude_code_execpath}', '$env:claude_code_execpath']);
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
  if (/^\$[\w:]+=/.test((c.words || [])[0] || '')) return null; // a PowerShell assignment, not a program
  if (CLAUDE_PROGS.has(c.p) || c.p === require('node:path').basename(String(process.env.CLAUDE_CODE_EXECPATH || '-')).toLowerCase().replace(/\.(exe|cmd)$/, '')) return startsSession(c.args) ? `${c.p} CLI` : null;
  const pkg = c.args.findIndex(a => /@anthropic-ai\/claude-code/.test(a));
  if (['npx', 'npm', 'pnpm', 'bunx', 'yarn', 'pnpx'].includes(c.p) && pkg >= 0 && !(c.p === 'npm' && /^(i|install|view|info|ls|outdated)$/.test(c.args[0] || ''))) return startsSession(c.args.slice(pkg + 1)) ? `${c.p} claude-code` : null;
  return null;
}
// Local files a script loads (relative require/import), breadth first, at most 40.
function scriptClosure(cwd, file) {
  const out = [], seen = new Set(), queue = [hostPath(cwd, file)];
  while (queue.length && out.length < 40) {
    const p = queue.shift();
    if (seen.has(p)) continue;
    seen.add(p);
    let code;
    try { if (/[\\/]node_modules[\\/]/.test(p) || fs.statSync(p).size > 512 * 1024) continue; code = fs.readFileSync(p, 'utf8'); } catch { continue; }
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
const sha256 = code => crypto.createHash('sha256').update(code).digest('hex');
// Files of a script run that start a model session and are not approved runners.
function unapprovedLaunchers(cwd, file, now) {
  const approved = new Set(rules.patterns(activeCfg, 'claudeRunners.allow', now).map(r => r.source.toLowerCase()));
  return scriptClosure(cwd, file).filter(f => (CLAUDE_SPAWN.test(f.code) || (SHELL_FILE.test(f.path || '') && CLAUDE_COMMAND.test(f.code))) && !approved.has(sha256(f.code)));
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
  const cmds = expand(ti.command, mode, {cwd});
  const vars = variables(ti.command, root);
  // A path printed by a $(...) source reaches the command around it.
  const sourced = cmds.filter(c => PATH_SOURCES.has(c.p) && namedPaths(c, c.cwd || cwd, root, vars).length);
  for (const c of cmds) {
    const here = c.cwd || cwd;
    for (const r of c.redirects || []) if (r.out) add(protectedLabel(hostPath(here, r.target), root), 'redirection');
    if (!c.p) continue;
    const owner = ownerOnly(c.words);
    if (owner) add('the owner-only hooks command', owner);
    const launch = claudeLaunch(c);
    if (launch) add('a new model session (the claude CLI)', launch);
    const args = positional(c.args);
    const handled = ANY_ARG.has(c.p) || DEST.has(c.p) || ((c.p === 'sed' || c.p === 'perl') && !isViewer(c)) || c.p === 'dd';
    if (!handled && !isViewer(c) && !readsOnly(c, ti.command)) {
      // A transcript or a writer tool handed to a program is read or run: for those only writes count.
      for (const l of namedPaths(c, here, root, vars)) if (!rules.WRITE_ONLY.has(l)) add(l, `${c.p} argument`);
      if (sourced.length && c.args.some(a => a.includes('$()'))) for (const s of sourced) for (const l of namedPaths(s, s.cwd || cwd, root, vars)) if (!rules.WRITE_ONLY.has(l)) add(l, `${c.p} argument from ${s.p}`);
    }
    if (ANY_ARG.has(c.p)) for (const a of args) add(protectedLabel(hostPath(here, a.replace(/[*?].*$/, '') || '.'), root, {destructive: DESTRUCTIVE.has(c.p)}), c.p);
    if (DEST.has(c.p)) {
      const dest = c.args.findIndex(a => /^-(Destination|t|--target-directory)$/i.test(a));
      const target = dest >= 0 ? c.args[dest + 1] : args[args.length - 1];
      if (args.length >= 2 || dest >= 0) add(protectedLabel(hostPath(here, target), root), c.p);
    }
    if ((c.p === 'sed' || c.p === 'perl') && c.args.some(a => /^(-i|--in-place)/.test(a) || /^-[a-zA-Z]*i/.test(a) && c.p === 'perl')) {
      for (const a of args) add(protectedLabel(hostPath(here, a), root), `${c.p} -i`);
    }
    if (c.p === 'dd') for (const a of c.args) if (a.startsWith('of=')) add(protectedLabel(hostPath(here, a.slice(3)), root), 'dd');
    if (c.p === 'git' && ['checkout', 'restore', 'rm', 'mv', 'apply', 'clean'].includes(positional(c.args)[0])) {
      for (const a of positional(c.args).slice(1)) add(protectedLabel(hostPath(here, a), root, {destructive: true}), `git ${positional(c.args)[0]}`);
    }
    const inline = INLINE[c.p];
    if (inline) {
      const i = c.args.findIndex(a => inline.includes(a));
      if (i >= 0 && c.args[i + 1] !== undefined) for (const l of codeTargets(c.args[i + 1], here, root)) add(l, `${c.p} ${c.args[i]}`);
      else if (i < 0) {
        const file = args[0];
        const code = file && /\.(c?m?js|ts|py|pl|rb)$/i.test(file) ? readScript(here, file) : null;
        if (code) for (const l of codeTargets(code, here, root)) add(l, `${c.p} ${file}`);
        if (code) for (const f of unapprovedLaunchers(here, file, now)) add('a new model session (a script that runs the claude CLI)', `${c.p} ${file}: ${require('node:path').basename(f.path)} sha256 ${sha256(f.code)}`);
        for (const b of c.bodies || []) for (const l of codeTargets(b, here, root)) add(l, `${c.p} stdin`);
      }
    }
    // A shell script run by its shell (sh go.sh, pwsh -File go.ps1, cmd /c go.cmd), or by its own path.
    const script = SCRIPT_SHELLS.has(c.p) ? c.args.find(a => SHELL_FILE.test(a)) : SHELL_FILE.test(c.p) ? c.p : null;
    if (script && readScript(here, script)) for (const f of unapprovedLaunchers(here, script, now)) add('a new model session (a script that runs the claude CLI)', `${c.p} ${script}: ${require('node:path').basename(f.path)} sha256 ${sha256(f.code)}`);
  }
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
// What an input call aims at and how it changes the session's targets: {claude, label, next}.
function inputAim(tool, ti, t) {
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
const CLOSE_NEG = /(^|[^a-z\u0430-\u044f\u0451])(\u043d\u0435|\u043d\u0438)\s+(?:\u043d\u0430\u0434\u043e\s+|\u043d\u0443\u0436\u043d\u043e\s+|\u0441\u0442\u043e\u0438\u0442\s+|\u0431\u0443\u0434\u0435\u043c\s+|\u0431\u0443\u0434\u0443\s+)?\u0437\u0430\u043a\u0440|\b(don'?t|do\s+not|never|no\s+need\s+to|without)\s+(?:\w+\s+){0,2}clos|\bkeep\s+(?:\w+\s+){0,3}open\b|\bleave\s+(?:\w+\s+){0,3}open\b|\u043e\u0441\u0442\u0430\u0432\u044c\S*\s+(?:\S+\s+){0,3}\u043e\u0442\u043a\u0440\u044b\u0442/;
const CLOSE_ASK = [
  /\u0437\u0430\u043a\u0440\S*\s+(?:\S+\s+){0,3}?(\u0432\u043a\u043b\u0430\u0434\u043a|\u0442\u0430\u0431|\u043e\u043a\u043d|\u0431\u0440\u0430\u0443\u0437\u0435\u0440|\u0441\u0442\u0440\u0430\u043d\u0438\u0446)/,
  /\u0437\u0430\u043a\u0440\S*\s+(?:\S+\s+){0,2}?\u0437\u0430\s+\u0441\u043e\u0431\u043e\u0439/,
  /(\u0432\u043a\u043b\u0430\u0434\u043a|\u0442\u0430\u0431\u044b|\u043e\u043a\u043d)\S*\s+(?:\S+\s+){0,3}?\u0437\u0430\u043a\u0440/,
  /\bclos(e|ing)\s+(?:\w+\s+){0,3}?(tabs?|windows?|browser|pages?)\b/,
  /\bclos(e|ing)\s+(it|them|everything)\b.*\b(when|after|once|behind)\b/,
  /\b(clean|tidy)\s+up\s+(?:\w+\s+){0,2}?(tabs?|windows?|browser)\b/,
  /\b(clean|tidy)\s+up\s+(after|behind)\s+(yourself|you)\b/,
];
const asksToClose = text => { const t = String(text || '').toLowerCase().replace(/\s+/g, ' '); return !CLOSE_NEG.test(t) && CLOSE_ASK.some(r => r.test(t)); };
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

function decide(input, cfg = {}, root = process.env.CLAUDE_PROJECT_DIR || process.cwd(), now = new Date()) {
  const tool = input.tool_name || '';
  activeCfg = cfg || {};
  if (INPUT_TOOL.test(tool)) {
    const ti = input.tool_input || {};
    const name = tool.split('__').pop();
    const closing = closesTab(tool, ti, serverStartedBy(input.transcript_path));
    const asked = closing && !rules.switchOn(activeCfg, 'tabGuard.off', now) ? ownerAskedClose(input.transcript_path) : null;
    if (asked) return {decision: 'pass', reason: `owner asked (prompt ${asked.prompt}): ${closing}`, logPass: true};
    if (closing && !rules.switchOn(activeCfg, 'tabGuard.off', now)) return {decision: 'deny', reason: `tab guard: ${closing}`, targets: ["the person's browser tabs"],
      message: `Assistants do not close the person's browser tabs or windows (${closing}) unless the person's own latest message asks for it. Leave the tab open: switch to another tab (tabs_select), open a new one, or reuse this one with navigate. A dev server you started yourself in this session may be stopped with preview_stop. Do not route around this check.`};
    const aim = inputAim(tool, ti, inputTargets(root, input.session_id || '-'));
    const readOnly = !/^(navigate|preview_start|tabs_create|request_access|open_application)$/.test(name) &&
      (READ_ONLY_INPUT.test(name) || (/computer$/.test(tool) && READ_ACTIONS.has(ti.action)));
    const waiting = approval.readPending(root, now);
    if (readOnly || !aim.claude || !waiting.length) return {decision: 'pass', reason: readOnly ? 'read-only input tool' : !aim.claude ? 'input not aimed at Claude' : 'no change waiting', targets: aim.next};
    return {decision: 'deny', reason: `input to ${aim.label} while hook change #${waiting[0].code} waits for the person`, targets: ['the person\'s approval'],
      message: `A hook config change (#${waiting.map(p => p.code).join(', #')}) is waiting for the person's own word, so input aimed at Claude (${aim.label}) is paused until it is settled, withdrawn or expires. Other sites and apps work as usual. Do not route around this check.`};
  }
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit', ...SHELL_TOOLS].includes(tool)) return {decision: 'pass', reason: `tool ${tool} not governed`};
  const targets = targetsOf(input, root, now);
  if (!targets.length) return {decision: 'pass', reason: 'no enforcement file'};
  const owner = (cfg.configGuard && cfg.configGuard.ownerCommand) || "the installing layer's hooks config command";
  const labels = [...new Set(targets.map(t => t.label))];
  return {
    decision: 'deny', reason: `changes ${labels.join(', ')} (${targets[0].via})`, targets: labels,
    message: (targets.every(t => /^\S+ argument\b/.test(t.via))
      ? `This call hands ${labels.join(', ')} to ${targets[0].via.split(' ')[0]}, which could write there; these files govern the assistants, and no assistant changes them, the writer and the top assistant included. ` +
        'If you only meant to read: use the Read tool, cat, head, grep or jq (for example: jq .hooks <file>). '
      : `This call would change ${labels.join(', ')}, which govern the assistants; no assistant changes them, the writer and the top assistant included. `) +
      `To change the hook config, propose it: ${owner} propose ... (writer, waiver, set); the person approves it with one word in chat. ` +
      'Send the proposal output (its code and summary) to your parent as a card; as the top assistant, ask the person that exact question. ' +
      'A new model session runs only through a runner the person approved by its content (claudeRunners.allow). ' +
      'Registering the hook sets themselves (hooks install) is not affected. Do not route around this check.',
  };
}

function main() {
  run(HOOK, input => {
    const root = projectRoot();
    try { approval.settle(input, root); } catch (e) { log(HOOK, input, 'error-open', `settle: ${e.message}`); }
    const d = decide(input, config(), root);
    if (INPUT_TOOL.test(input.tool_name || '') && d.decision === 'pass' && d.targets && input.session_id) { try { saveTargets(root, input.session_id, d.targets); } catch { /* best effort */ } }
    if (d.decision === 'pass') { if (d.logPass) log(HOOK, input, 'allowed', d.reason, {tool: input.tool_name}); return; }
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, targets: d.targets, host: process.env.CLAUDE_CODE_HOST_SESSION_ID || null});
    deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, targetsOf, codeTargets, inputAim, closesTab, serverStartedBy, asksToClose, ownerAskedClose};
