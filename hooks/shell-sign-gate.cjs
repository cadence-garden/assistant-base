#!/usr/bin/env node
'use strict';
// Hook - Shell-sign gate (PreToolUse: Bash, PowerShell, the terminal). On Windows a starter such as Volta hands the words
// of `node`, `npm` and `npx` to the Windows shell as one line. A sign of that shell in a word can then start a command or
// empty a file: `node x.js 'a>b'` makes a file `b`. Such a call is refused before it runs; one that arrives whole is not.
// - The starter quotes only a word that is empty or holds a blank or a tab. The shell acts on a sign when an even number of
//   quotation marks stands before it in the line.
// - It guards against a slip, not against intent: its own error, and a command that cannot be read, let the call pass.
// - It never answers `allow`, so it takes nothing back that another hook refuses.
const fs = require('node:fs');
const path = require('node:path');
const {run, log, deny} = require('./hook-lib.cjs');
const {expand, parseScript, hostPath} = require('./shell-parse.cjs');
const HOOK = 'shell-sign-gate';
const PROGRAMS = new Set(['node', 'npm', 'npx']);
const SHELL = 'volta-shim.exe'; // lies beside the programs of the starter
const SHOWN = 60; // characters of a word in the reason
const DOES = {'|': 'run what follows as a command', '&': 'run what follows as a command', '>': 'write into a file of that name', '<': 'read from a file of that name', '^': 'drop the sign'};

// ---- What the command says.
// Two forms of PowerShell that the shared parser does not know, rewritten into ones it knows: a here-string becomes a
// string in single quotes or one with escaped marks, and `""` inside a string becomes an escaped mark.
function plainPowerShell(src) {
  const here = /@(['"])[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?\1@/y;
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i];
    here.lastIndex = i;
    const m = c === '@' && here.exec(src);
    if (m) { const body = m[2] || ''; out += m[1] === '\'' ? `'${body.replace(/'/g, '\'\'')}'` : `"${body.replace(/`?"/g, '`"')}"`; i = here.lastIndex; continue; }
    if (c === '`') { out += src.slice(i, i + 2); i += 2; continue; }
    if (c === '#' && /(?:^|[\s;|&(){}])$/.test(src.slice(Math.max(0, i - 1), i))) { while (i < src.length && src[i] !== '\n') out += src[i++]; continue; }
    out += c; i++;
    if (c !== '\'' && c !== '"') continue;
    while (i < src.length) {
      if (c === '"' && src[i] === '`') { out += src.slice(i, i + 2); i += 2; continue; }
      if (src[i] !== c) { out += src[i++]; continue; }
      if (src[i + 1] !== c) { out += c; i++; break; }
      out += c === '"' ? '`"' : '\'\''; i += 2;
    }
  }
  return out;
}

// The simple commands of a script, or null when a quotation mark, a bracket or a heredoc in it stays open: then a last
// command put behind it is not read as one.
function commandsOf(src, mode, cwd) {
  const text = mode === 'pwsh' ? plainPowerShell(src) : src, END = 'end-of-this-command';
  const last = parseScript(`${text}\n${END}`, mode).pop();
  return last && last.words.length === 1 && last.words[0] === END ? expand(text, mode, {cwd}) : null;
}

// ---- What the Windows shell does with the words.
// The first sign that it would act on, with its word: {sign, word, at}, or null.
function spoiled(words) {
  let open = false;
  for (const word of words) {
    const quoted = word === '' || /[ \t]/.test(word);
    if (quoted) open = !open;
    for (let at = 0; at < word.length; at++) {
      if (word[at] === '"') open = !open; // written as \", and the shell counts the mark all the same
      else if (!open && '|&<>^'.includes(word[at])) return {sign: word[at], word, at};
    }
    if (quoted) open = !open;
  }
  return null;
}

// ---- Whether the starter is there.
const holds = (dir, name) => { try { return fs.statSync(path.join(dir, name)).isFile(); } catch { return false; } };
const folders = env => String(env.PATH || '').split(path.delimiter).map(d => d.replace(/^"|"$/g, '').trim()).filter(Boolean);
function throughStarter(command, {p, cwd}, env) {
  if (/[\\/]/.test(command)) return holds(path.dirname(hostPath(cwd, command)), SHELL);
  // Volta takes its own folder out of the PATH of what it starts, and the host starts this hook through it. This stays.
  if (env._VOLTA_TOOL_RECURSION) return true;
  const first = folders(env).find(d => holds(d, `${p}.exe`) || holds(d, `${p}.cmd`));
  return Boolean(first) && holds(first, SHELL);
}

function reason({p}, {sign, word, at}, env) {
  const from = Math.max(0, Math.min(at - SHOWN / 2, word.length - SHOWN)), part = word.slice(from, from + SHOWN).replace(/\s+/g, ' ');
  const real = folders(env).find(d => holds(d, 'node.exe') && !holds(d, SHELL)), node = real ? `\`${path.join(real, 'node.exe').replaceAll('\\', '/')}\`` : 'the real `node.exe`';
  const way = p === 'node' ? `the full path of ${node}` : `the full path of ${node} with \`${p}-cli.js\` behind it`;
  return `\`${p}\` goes through a starter here, and the Windows shell would act on \`${sign}\` in the word \`${part}\`: it would ${DOES[sign]}. Nothing has run. Put the text into a script file, or give it in a file${p === 'node' ? '' : ' such as `package.json`'} or on the standard input, or call ${way}.`;
}

function decide(input, env = process.env) {
  if (process.platform !== 'win32') return;
  const tool = input.tool_name, src = input.tool_input && input.tool_input.command;
  if (!['Bash', 'PowerShell', 'mcp__terminal__run_in_terminal'].includes(tool) || typeof src !== 'string') return;
  if (!/node|np[mx]/i.test(src) || !/[|&<>^]/.test(src)) return;
  const commands = commandsOf(src, tool === 'Bash' ? 'bash' : 'pwsh', input.cwd);
  if (!commands) return log(HOOK, input, 'unread', 'a quotation mark, a bracket or a heredoc stays open; the call passes');
  for (const c of commands) {
    if (!PROGRAMS.has(c.p)) continue;
    const found = spoiled(c.args);
    if (!found || !throughStarter(c.words[0], c, env)) continue;
    log(HOOK, input, 'refused', `${c.p}: ${found.sign} in a word`);
    return deny(reason(c, found, env));
  }
}

const main = () => run(HOOK, decide);
if (require.main === module) main();

module.exports = {main, decide, commandsOf, spoiled, plainPowerShell};
