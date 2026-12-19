'use strict';
// Shell parsing for the hooks: splits a Bash or PowerShell command the way the shell would into
// simple commands, and expands what runs inside them. Handles quotes, escapes, &&/||/;/| chains,
// subshells, $(...) and backtick substitutions, heredocs and herestrings (as bodies of the
// command that reads them), redirections (their targets are kept), env prefixes and wrappers
// (env, sudo, nohup, timeout, xargs, wsl ...), bash -c, pwsh -Command / -EncodedCommand, cmd /c
// and eval, and cd. Dependency-free; a speed bump, not a sandbox: it does not run anything.
const path = require('node:path');
const MAX_DEPTH = 4;

// ---- Parsing: a list of simple commands {words, bodies, redirects}; bodies are heredoc and
// herestring texts attached to the command that reads them; redirects are {out, target}.
function parseScript(src, mode = 'bash') {
  const P = {src: String(src || ''), i: 0, mode};
  const out = [];
  parseList(P, null, out);
  return out;
}

function readHeredocs(P, pending) {
  for (const h of pending) {
    let body = '';
    while (P.i < P.src.length) {
      let end = P.src.indexOf('\n', P.i);
      if (end < 0) end = P.src.length;
      const line = P.src.slice(P.i, end);
      P.i = end + 1;
      const cmp = (h.strip ? line.replace(/^\t+/, '') : line).replace(/\r$/, '');
      if (cmp === h.delim) break;
      body += line + '\n';
    }
    h.cmd.bodies.push(body);
  }
}

function parseList(P, close, out) {
  const s = P.src;
  let cmd = {words: [], bodies: [], redirects: []};
  let word = null;
  let redirect = null; // the next word is a redirection target: {out}
  let hereString = false; // the next word is a herestring body
  let pending = []; // heredocs declared on this line
  const endWord = () => {
    if (word === null) return;
    if (hereString) { cmd.bodies.push(word); hereString = false; }
    else if (redirect) { cmd.redirects.push({out: redirect.out, target: word}); redirect = null; }
    else cmd.words.push(word);
    word = null;
  };
  const endCmd = () => { endWord(); if (cmd.words.length || cmd.bodies.length || cmd.redirects.length) out.push(cmd); cmd = {words: [], bodies: [], redirects: []}; };
  const sub = () => { const inner = []; parseList(P, ')', inner); out.push(...inner); };
  while (P.i < s.length) {
    const c = s[P.i];
    if (close && c === close) { P.i++; endCmd(); return; }
    if (c === '\n') { P.i++; const keep = pending; pending = []; endCmd(); if (keep.length) readHeredocs(P, keep); continue; }
    if (c === ' ' || c === '\t' || c === '\r') { P.i++; endWord(); continue; }
    if (c === '#' && word === null) { while (P.i < s.length && s[P.i] !== '\n') P.i++; continue; }
    if (c === ';' || c === '|' || (c === '&' && word === null) || (c === '&' && s[P.i + 1] === '&')) {
      while (P.i < s.length && /[;|&]/.test(s[P.i])) P.i++;
      endCmd(); continue;
    }
    if (c === '&') { P.i++; endCmd(); continue; }
    if (c === '(' && word === null) { P.i++; endCmd(); sub(); continue; }
    if (c === ')' && !close) { P.i++; endCmd(); continue; }
    if ((c === '{' || c === '}') && word === null) { P.i++; endCmd(); continue; }
    if (c === '<' || c === '>') {
      if (word !== null && /^\d+$/.test(word)) word = null; else endWord();
      if ((c === '<' || c === '>') && s[P.i + 1] === '(') { P.i += 2; sub(); continue; }
      if (s.startsWith('<<<', P.i)) { P.i += 3; hereString = true; continue; }
      if (s.startsWith('<<', P.i)) {
        P.i += 2;
        const strip = s[P.i] === '-';
        if (strip) P.i++;
        while (s[P.i] === ' ' || s[P.i] === '\t') P.i++;
        let delim = '';
        while (P.i < s.length && !/[\s;|&<>()]/.test(s[P.i])) { if (s[P.i] !== '\'' && s[P.i] !== '"' && s[P.i] !== '\\') delim += s[P.i]; P.i++; }
        pending.push({delim, strip, cmd});
        continue;
      }
      let amp = false, gt = false;
      while (P.i < s.length && /[<>&|]/.test(s[P.i])) { amp = s[P.i] === '&'; gt = gt || s[P.i] === '>'; P.i++; }
      if (amp) { while (P.i < s.length && /[\d-]/.test(s[P.i])) P.i++; } else redirect = {out: gt};
      continue;
    }
    if (c === '\'') {
      P.i++;
      let t = '';
      while (P.i < s.length) {
        if (s[P.i] === '\'') { if (P.mode === 'pwsh' && s[P.i + 1] === '\'') { t += '\''; P.i += 2; continue; } P.i++; break; }
        t += s[P.i++];
      }
      word = (word || '') + t; continue;
    }
    if (c === '"') {
      P.i++;
      let t = '';
      while (P.i < s.length && s[P.i] !== '"') {
        const d = s[P.i];
        if (P.mode === 'bash' && d === '\\' && /[$`"\\\n]/.test(s[P.i + 1] || '')) { t += s[P.i + 1]; P.i += 2; continue; }
        if (P.mode === 'pwsh' && d === '`') { t += s[P.i + 1] || ''; P.i += 2; continue; }
        if (d === '$' && s[P.i + 1] === '(') { P.i += 2; sub(); t += '$()'; continue; }
        if (P.mode === 'bash' && d === '`') { P.i++; backtick(P, out); t += '$()'; continue; }
        t += d; P.i++;
      }
      P.i++;
      word = (word || '') + t; continue;
    }
    if (c === '$' && s[P.i + 1] === '(') { P.i += 2; sub(); word = (word || '') + '$()'; continue; }
    if (P.mode === 'bash' && c === '`') { P.i++; backtick(P, out); word = (word || '') + '$()'; continue; }
    if (P.mode === 'bash' && c === '\\') { if (s[P.i + 1] === '\n') { P.i += 2; continue; } word = (word || '') + (s[P.i + 1] || ''); P.i += 2; continue; }
    if (P.mode === 'pwsh' && c === '`') { if (s[P.i + 1] === '\n' || s[P.i + 1] === '\r') { P.i += 2; continue; } word = (word || '') + (s[P.i + 1] || ''); P.i += 2; continue; }
    word = (word || '') + c; P.i++;
  }
  const keep = pending;
  endCmd();
  if (keep.length) readHeredocs(P, keep);
}

function backtick(P, out) {
  let t = '';
  while (P.i < P.src.length && P.src[P.i] !== '`') { if (P.src[P.i] === '\\' && P.src[P.i + 1] === '`') { t += '`'; P.i += 2; continue; } t += P.src[P.i++]; }
  P.i++;
  out.push(...parseScript(t, 'bash'));
}

// ---- Expansion.
const prog = w => String(w || '').replace(/^.*[\/\\]/, '').toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const PWSH = new Set(['pwsh', 'powershell']);
const SIMPLE_WRAPPERS = new Set(['sudo', 'doas', 'nohup', 'time', 'command', 'exec', 'nice', 'stdbuf', 'unbuffer', 'chronic', 'caffeinate', 'start-process']);
const WRAPPER_VAL = new Set(['-n', '-u', '-g', '-C', '-p', '-o', '-e', '-i', '-FilePath']);
const XARGS_VAL = new Set(['-I', '-i', '-n', '-P', '-L', '-l', '-d', '-s', '-a', '-E', '-e', '--max-args', '--max-procs', '--delimiter', '--arg-file', '--replace', '--max-lines']);
const WSL_VAL = new Set(['-d', '--distribution', '-u', '--user', '--cd']);

// A path as the shell gives it (Git Bash /c/..., WSL /mnt/c/... on Windows), resolved against a directory.
function hostPath(base, p) {
  let q = String(p || '');
  if (process.platform === 'win32') q = q.replace(/^(?:\/mnt)?\/([a-zA-Z])(\/|$)/, (m, d) => d.toUpperCase() + ':/');
  else q = q.replace(/\\/g, '/'); // PowerShell takes \ as a separator on every platform
  if (q === '~' || q.startsWith('~/')) q = require('node:os').homedir() + q.slice(1);
  return path.resolve(base || process.cwd(), q);
}

// The simple commands a script runs, after wrappers, with nested shell strings expanded:
// [{p, args, words, bodies, redirects, cwd, cds, mode}]. cwd follows cd within the script, with
// variables left as written; cds lists the cd targets so far, for a caller that knows the variables.
function expand(src, mode = 'bash', ctx = {}, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  const local = {...ctx};
  return parseScript(src, mode).flatMap(c => expandCommand(c, mode, local, depth));
}

function expandCommand({words, bodies, redirects}, mode, ctx, depth) {
  const here = {p: '', args: [], words: [], bodies, redirects, cwd: ctx.cwd, cds: ctx.cds || [], mode};
  const w = words.slice();
  for (let guard = 0; guard < 12 && w.length; guard++) {
    const p = prog(w[0]);
    if (ASSIGN.test(w[0]) || KEYWORDS.has(w[0])) { w.shift(); continue; }
    if (/^\$[\w:]+$/.test(w[0]) && /^[+.]?=$/.test(w[1] || '')) { w.splice(0, 2); continue; } // PowerShell: $x = command
    if (/^\$[\w:]+[+.]?=$/.test(w[0])) { w.shift(); continue; }
    if (p === 'env') {
      w.shift();
      while (w.length && (w[0].startsWith('-') || ASSIGN.test(w[0]))) {
        const f = w.shift();
        if (f === '-S' || f === '--split-string') return expand(w.join(' '), 'bash', ctx, depth + 1);
        if (['-u', '--unset', '-C', '--chdir'].includes(f)) w.shift();
      }
      continue;
    }
    if (SIMPLE_WRAPPERS.has(p)) {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const f = w.shift(); if (WRAPPER_VAL.has(f) && w.length > 1) w.shift(); }
      continue;
    }
    if (p === 'timeout') {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const f = w.shift(); if (['-s', '--signal', '-k', '--kill-after'].includes(f)) w.shift(); }
      w.shift();
      continue;
    }
    if (p === 'xargs') {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const f = w.shift(); if (XARGS_VAL.has(f)) w.shift(); }
      continue;
    }
    if (p === 'wsl') {
      w.shift();
      while (w.length && w[0].startsWith('-')) { const f = w.shift(); if (WSL_VAL.has(f)) w.shift(); if (f === '--' || f === '-e' || f === '--exec') break; }
      continue;
    }
    break;
  }
  if (!w.length) return redirects.length ? [here] : [];
  const p = prog(w[0]);
  const self = {...here, p, args: w.slice(1), words: w};
  const args = w.slice(1);
  if (SHELLS.has(p)) {
    const ci = args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    if (ci >= 0 && args[ci + 1] !== undefined) return expand(args[ci + 1], 'bash', ctx, depth + 1);
    if (!args.some(a => !a.startsWith('-'))) return bodies.flatMap(b => expand(b, 'bash', ctx, depth + 1));
    return [self];
  }
  if (PWSH.has(p)) {
    for (let i = 0; i < args.length; i++) {
      const a = args[i].toLowerCase();
      if (/^-(e|ec|enc|encodedcommand|en|enco|encod|encode|encoded|encodedc\w*)$/.test(a) && args[i + 1]) {
        let text = '';
        try { text = Buffer.from(args[i + 1], 'base64').toString('utf16le'); } catch { /* unreadable */ }
        return expand(text, 'pwsh', ctx, depth + 1);
      }
      if (/^-(c|co|com|comm|comma|comman|command)$/.test(a)) return expand(args.slice(i + 1).join(' '), 'pwsh', ctx, depth + 1);
    }
    if (!args.some(a => !a.startsWith('-'))) return bodies.flatMap(b => expand(b, 'pwsh', ctx, depth + 1));
    return [self];
  }
  if (['cd', 'pushd', 'chdir', 'set-location', 'sl'].includes(p)) {
    const to = args.filter(a => !a.startsWith('-'))[0];
    if (to) { ctx.cwd = hostPath(ctx.cwd, to); ctx.cds = [...(ctx.cds || []), to]; }
    return [self];
  }
  if (p === 'cmd') {
    const ci = args.findIndex(a => /^\/{1,2}[ck]$/i.test(a)); // Git Bash writes cmd //c
    // cmd has no backslash escape: there it only separates folders.
    return ci >= 0 ? expand(args.slice(ci + 1).join(' ').replace(/\\/g, '/'), 'bash', ctx, depth + 1) : [self];
  }
  if (p === 'eval' || p === 'invoke-expression' || p === 'iex') return expand(args.join(' '), mode, ctx, depth + 1);
  return [self];
}

module.exports = {parseScript, expand, prog, hostPath};
