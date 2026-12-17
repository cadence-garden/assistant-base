#!/usr/bin/env node
'use strict';
// Hook - Config guard (PreToolUse on Edit, Write, MultiEdit, NotebookEdit, Bash and PowerShell).
// The hooks govern the assistants, so no assistant changes them: an edit, a write, a shell
// redirection, a copy, move or delete, an in-place sed or perl, a PowerShell content cmdlet or a
// node/python/perl/ruby snippet or script that writes one of the enforcement files (see
// config-rules.cjs: .cadence/hooks/, .claude/settings*.json, the user Claude settings, the
// installed hook scripts) is denied, for every session, the writer and the top assistant included.
// So are the owner-only commands `hooks remove` and `hooks config <change>`. Registering the
// hook sets (`hooks install`) runs as before. The person makes config changes from their own
// terminal (no hook runs there) with the installing layer's CLI, named in configGuard.ownerCommand.
// A speed bump, not a sandbox: a program the guard does not know can still write the files.
const fs = require('node:fs');
const path = require('node:path');
const {run, deny, log, config} = require('./hook-lib.cjs');
const {expand, prog, hostPath} = require('./shell-parse.cjs');
const {protectedLabel} = require('./config-rules.cjs');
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
    if (words[i + 1] === 'config' && words[i + 2] && !['show', 'check', 'status'].includes(words[i + 2])) return `hooks config ${words[i + 2]}`;
  }
  return null;
}

const positional = args => args.filter(a => !a.startsWith('-') || /^-[\\/]/.test(a));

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

const readScript = (cwd, file) => {
  try {
    const p = hostPath(cwd, file);
    if (/[\\/]node_modules[\\/]/.test(p) || fs.statSync(p).size > 512 * 1024) return null;
    return fs.readFileSync(p, 'utf8');
  } catch { return null; }
};

// [{label, via}] for one tool call.
function targetsOf(input, root) {
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const cwd = input.cwd || root;
  const out = [];
  const add = (label, via) => { if (label) out.push({label, via}); };
  if (['Edit', 'Write', 'MultiEdit'].includes(tool)) add(protectedLabel(hostPath(cwd, ti.file_path), root), tool);
  if (tool === 'NotebookEdit') add(protectedLabel(hostPath(cwd, ti.notebook_path), root), tool);
  if (tool !== 'Bash' && tool !== 'PowerShell') return out;
  for (const c of expand(ti.command, tool === 'PowerShell' ? 'pwsh' : 'bash', {cwd})) {
    const here = c.cwd || cwd;
    for (const r of c.redirects || []) if (r.out) add(protectedLabel(hostPath(here, r.target), root), 'redirection');
    if (!c.p) continue;
    const owner = ownerOnly(c.words);
    if (owner) add('the owner-only hooks command', owner);
    const args = positional(c.args);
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
        for (const b of c.bodies || []) for (const l of codeTargets(b, here, root)) add(l, `${c.p} stdin`);
      }
    }
  }
  return out;
}

function decide(input, cfg = {}, root = process.env.CLAUDE_PROJECT_DIR || process.cwd()) {
  const tool = input.tool_name || '';
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell'].includes(tool)) return {decision: 'pass', reason: `tool ${tool} not governed`};
  const targets = targetsOf(input, root);
  if (!targets.length) return {decision: 'pass', reason: 'no enforcement file'};
  const owner = (cfg.configGuard && cfg.configGuard.ownerCommand) || "the installing layer's hooks config command";
  const labels = [...new Set(targets.map(t => t.label))];
  return {
    decision: 'deny', reason: `changes ${labels.join(', ')} (${targets[0].via})`, targets: labels,
    message: `This call would change ${labels.join(', ')}, which govern the assistants; no assistant changes them, the writer and the top assistant included. ` +
      `The person makes such a change from their own terminal with ${owner} (show, writer, waiver). ` +
      'Send the exact change and its reason to your parent as a card; as the top assistant, ask the person in one question with the exact command. ' +
      'Registering the hook sets themselves (hooks install) is not affected. Do not route around this check.',
  };
}

function main() {
  run(HOOK, input => {
    const d = decide(input, config());
    if (d.decision === 'pass') return;
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, targets: d.targets, host: process.env.CLAUDE_CODE_HOST_SESSION_ID || null});
    deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, targetsOf, codeTargets};
