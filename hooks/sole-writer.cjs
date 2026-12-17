#!/usr/bin/env node
'use strict';
// Hook - Sole writer (PreToolUse on Bash, PowerShell and MCP tools). One session in the project is
// its sole writer: it alone makes outward writes, behind its own egress scan and write trail. Any
// other session's outward write is denied and redirected to that writer as a Request card.
// Outward writes: gh write subcommands (pr, issue, release, repo, project, label, gist, secret,
// variable, workflow, run, cache), gh api with a write method, implicit POST fields or a GraphQL
// mutation, git push to a remote (a local path and --dry-run pass), npm/pnpm/yarn/bun publish and
// registry changes, curl/wget/httpie/Invoke-RestMethod writes to the GitHub API or the npm
// registry, and write tools of GitHub MCP servers. Commands are parsed as a shell would split
// them: env prefixes, wrappers (env, sudo, xargs, timeout, wsl ...), &&/||/;/| chains, subshells,
// $(...) and backtick substitutions, bash -c / pwsh -Command / cmd /c / eval strings, heredocs
// fed to a shell, extra spaces and quoted or path-qualified program names. Read-only commands pass.
// This is a speed bump, not a credential boundary: a script that calls the API itself passes.
// Config (.cadence/hooks/config.json, key soleWriter; the hook is inactive until a writer is named):
//   writerSessions  session ids of the writer: the host session id (CLAUDE_CODE_HOST_SESSION_ID)
//                   or the hook input's session_id;
//   writerRoles     delegate roles (from the delegate marker) that are writers;
//   channel         the redirect target named in the denial (default: rulesCard.writeChannel);
//   allow           regular-expression sources; a write whose command text matches one passes;
//   mcpServers      regular-expression sources for MCP server names to govern (default: github);
//   off             true disables the hook.
const fs = require('node:fs');
const path = require('node:path');
const {run, delegateOf, deny, log, config} = require('./hook-lib.cjs');
const HOOK = 'sole-writer';
const MAX_DEPTH = 4;

// ---- Shell parsing: a list of simple commands {words, bodies}; bodies are heredoc and herestring
// texts attached to the command that reads them. Substitutions and subshells become commands too.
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
  let cmd = {words: [], bodies: []};
  let word = null;
  let redirect = false; // the next word is a redirection target
  let hereString = false; // the next word is a herestring body
  let pending = []; // heredocs declared on this line
  const endWord = () => {
    if (word === null) return;
    if (hereString) { cmd.bodies.push(word); hereString = false; }
    else if (redirect) redirect = false;
    else cmd.words.push(word);
    word = null;
  };
  const endCmd = () => { endWord(); if (cmd.words.length || cmd.bodies.length) out.push(cmd); cmd = {words: [], bodies: []}; };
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
      let amp = false;
      while (P.i < s.length && /[<>&|]/.test(s[P.i])) { amp = s[P.i] === '&'; P.i++; }
      if (amp) { while (P.i < s.length && /[\d-]/.test(s[P.i])) P.i++; } else redirect = true;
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

// ---- Classification.
const prog = w => String(w || '').replace(/^.*[\/\\]/, '').toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, '');
const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const KEYWORDS = new Set(['do', 'then', 'else', 'elif', 'if', 'while', 'until', '!', 'time']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash']);
const PWSH = new Set(['pwsh', 'powershell']);
const SIMPLE_WRAPPERS = new Set(['sudo', 'doas', 'nohup', 'time', 'command', 'exec', 'nice', 'stdbuf', 'unbuffer', 'chronic', 'caffeinate', 'start-process']);
const WRAPPER_VAL = new Set(['-n', '-u', '-g', '-C', '-p', '-o', '-e', '-i', '-FilePath']);
const XARGS_VAL = new Set(['-I', '-i', '-n', '-P', '-L', '-l', '-d', '-s', '-a', '-E', '-e', '--max-args', '--max-procs', '--delimiter', '--arg-file', '--replace', '--max-lines']);
const WSL_VAL = new Set(['-d', '--distribution', '-u', '--user', '--cd']);

const GH = {
  pr: {writes: ['create', 'merge', 'edit', 'comment', 'close', 'reopen', 'ready', 'review', 'lock', 'unlock', 'update-branch', 'revert']},
  issue: {writes: ['create', 'new', 'edit', 'comment', 'close', 'reopen', 'delete', 'transfer', 'pin', 'unpin', 'lock', 'unlock', 'develop']},
  release: {reads: ['list', 'ls', 'view', 'download', 'verify', 'verify-asset']},
  repo: {writes: ['create', 'new', 'edit', 'delete', 'rename', 'archive', 'unarchive', 'fork', 'sync'], sub: {'deploy-key': ['add', 'delete'], autolink: ['create', 'delete']}},
  project: {writes: ['create', 'edit', 'delete', 'close', 'copy', 'link', 'unlink', 'mark-template', 'field-create', 'field-delete', 'item-add', 'item-archive', 'item-create', 'item-delete', 'item-edit']},
  label: {writes: ['create', 'edit', 'delete', 'clone']},
  gist: {writes: ['create', 'new', 'edit', 'delete', 'rename']},
  secret: {writes: ['set', 'delete', 'remove']},
  variable: {writes: ['set', 'delete', 'remove']},
  workflow: {writes: ['run', 'enable', 'disable']},
  run: {writes: ['rerun', 'cancel', 'delete']},
  cache: {writes: ['delete']},
  ruleset: {writes: []},
};
const GH_VAL = new Set(['-R', '--repo', '--hostname']);
const GH_API_VAL = new Set(['-H', '--header', '-q', '--jq', '-t', '--template', '--hostname', '-p', '--preview', '--cache']);
const LOCAL_REMOTE = /^(\.{1,2}([\/\\]|$)|[\/\\]|~[\/\\]|[A-Za-z]:[\/\\]|file:)/;
const API_HOST = /(^|\/\/|@)(api\.github\.com|uploads\.github\.com|registry\.npmjs\.org)(\/|$|:)/i;
const HTTP = new Set(['curl', 'wget', 'http', 'https', 'xh', 'invoke-restmethod', 'irm', 'invoke-webrequest', 'iwr']);
const WRITE_OP = /^(create|update|add|merge|push|delete|fork|submit|request|assign|remove|reprioritize|dismiss|mark|cancel|rerun|run|close|reopen|lock|unlock|set|edit|transfer|star|unstar|archive|unarchive|enable|disable|manage|resolve|unresolve|approve|comment|write|upload|publish|rename|move)(_|$)|_(write|create|update|delete|add|remove|merge|edit)(_|$)/i;

const W = (kind, words) => ({kind, text: words.join(' ').slice(0, 200)});

function readSource(spec, ctx, bodies) {
  if (spec === '-') return bodies.length ? bodies.join('\n') : null;
  try { return fs.readFileSync(path.resolve(ctx.cwd || process.cwd(), spec), 'utf8'); } catch { return null; }
}

function ghApi(args, bodies, ctx, words) {
  let method = null, endpoint = null, input = null;
  const fields = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-X' || a === '--method') method = args[++i] || '';
    else if (/^-X./.test(a)) method = a.slice(2);
    else if (a.startsWith('--method=')) method = a.slice(9);
    else if (a === '-f' || a === '--raw-field') fields.push({raw: true, v: args[++i] || ''});
    else if (a === '-F' || a === '--field') fields.push({raw: false, v: args[++i] || ''});
    else if (/^--(raw-)?field=/.test(a)) fields.push({raw: a.startsWith('--raw'), v: a.replace(/^--(raw-)?field=/, '')});
    else if (/^-[fF]./.test(a)) fields.push({raw: a[1] === 'f', v: a.slice(2)});
    else if (a === '--input') input = args[++i] || '';
    else if (a.startsWith('--input=')) input = a.slice(8);
    else if (GH_API_VAL.has(a)) i++;
    else if (!a.startsWith('-') && endpoint === null) endpoint = a;
  }
  const m = method && method.toUpperCase();
  if (m) return m === 'GET' || m === 'HEAD' ? [] : [W(`gh api ${m}`, words)];
  if (endpoint && /^\/?graphql$/i.test(endpoint)) {
    const texts = [];
    for (const f of fields) {
      if (!/^query=/.test(f.v)) continue;
      const v = f.v.slice(6);
      texts.push(!f.raw && v.startsWith('@') ? readSource(v.slice(1), ctx, bodies) : v);
    }
    if (input !== null) texts.push(readSource(input, ctx, bodies));
    if (texts.some(t => t === null)) return [W('gh api graphql (query not readable)', words)];
    if (texts.some(t => /\bmutation\b/.test(t))) return [W('gh api graphql mutation', words)];
    return [];
  }
  if (endpoint && /^\/?markdown(\/raw)?$/i.test(endpoint)) return []; // renders text, changes nothing
  if (fields.length || input !== null) return [W('gh api POST', words)];
  return [];
}

function gh(args, bodies, ctx, words) {
  if (args.includes('--help') || args.includes('-h')) return [];
  const pos = [];
  let apiAt = -1;
  for (let i = 0; i < args.length && pos.length < 3; i++) {
    const a = args[i];
    if (a === '--') continue;
    if (a.startsWith('-')) { if (GH_VAL.has(a)) i++; continue; }
    pos.push(a);
    if (pos.length === 1 && a === 'api') { apiAt = i; break; }
  }
  if (apiAt >= 0) return ghApi(args.slice(apiAt + 1), bodies, ctx, words);
  const [group, verb, third] = pos;
  const rule = GH[group];
  if (!rule || verb === undefined) return [];
  const write = rule.reads ? !rule.reads.includes(verb)
    : rule.writes.includes(verb) || !!(rule.sub && rule.sub[verb] && rule.sub[verb].includes(third));
  return write ? [W(`gh ${group} ${verb}`, words)] : [];
}

// A path as the shell gives it (Git Bash /c/... on Windows), resolved against a directory.
function hostPath(base, p) {
  let q = String(p || '');
  if (process.platform === 'win32') q = q.replace(/^\/([a-zA-Z])(\/|$)/, (m, d) => d.toUpperCase() + ':/');
  if (q === '~' || q.startsWith('~/')) q = require('node:os').homedir() + q.slice(1);
  return path.resolve(base || process.cwd(), q);
}

const isLocalUrl = u => LOCAL_REMOTE.test(u) || !u.includes(':');

// The push URL of a named remote, from the repository that holds dir; null when not found.
function remoteUrl(dir, name) {
  try {
    let d = dir, gitDir = null;
    for (let k = 0; k < 40 && d; k++) {
      const g = path.join(d, '.git');
      if (fs.existsSync(g)) {
        gitDir = fs.statSync(g).isDirectory() ? g : path.resolve(d, fs.readFileSync(g, 'utf8').replace(/^gitdir:\s*/, '').trim());
        break;
      }
      if (fs.existsSync(path.join(d, 'HEAD')) && fs.existsSync(path.join(d, 'config')) && fs.existsSync(path.join(d, 'objects'))) { gitDir = d; break; }
      const up = path.dirname(d);
      if (up === d) break;
      d = up;
    }
    if (!gitDir) return null;
    const common = path.join(gitDir, 'commondir');
    if (fs.existsSync(common)) gitDir = path.resolve(gitDir, fs.readFileSync(common, 'utf8').trim());
    const text = fs.readFileSync(path.join(gitDir, 'config'), 'utf8');
    let inRemote = false, url = null, pushurl = null;
    for (const line of text.split(/\r?\n/)) {
      const sec = /^\s*\[\s*remote\s+"([^"]*)"\s*\]/.exec(line);
      if (sec) { inRemote = sec[1] === name; continue; }
      if (/^\s*\[/.test(line)) { inRemote = false; continue; }
      const kv = inRemote && /^\s*(url|pushurl)\s*=\s*(.*?)\s*$/i.exec(line);
      if (kv) { if (kv[1].toLowerCase() === 'pushurl') pushurl = pushurl || kv[2]; else url = url || kv[2]; }
    }
    return pushurl || url;
  } catch { return null; }
}

function git(args, words, ctx = {}) {
  const GLOBAL_VAL = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);
  let i = 0, dir = ctx.cwd;
  while (i < args.length && args[i].startsWith('-')) { if (args[i] === '-C') dir = hostPath(dir, args[i + 1]); i += GLOBAL_VAL.has(args[i]) ? 2 : 1; }
  if (args[i] !== 'push') return [];
  const rest = args.slice(i + 1);
  if (rest.some(a => a === '--dry-run' || a === '--help' || (/^-[a-zA-Z]+$/.test(a) && a.includes('n')))) return [];
  let remote = null;
  for (let j = 0; j < rest.length; j++) {
    const a = rest[j];
    if (a.startsWith('--repo=')) { remote = a.slice(7); break; }
    if (a === '--repo') { remote = rest[j + 1] || null; break; }
    if (['-o', '--push-option', '--receive-pack', '--exec'].includes(a)) { j++; continue; }
    if (a.startsWith('-')) continue;
    remote = a; break;
  }
  if (remote && LOCAL_REMOTE.test(remote)) return [];
  const url = remoteUrl(dir || process.cwd(), remote || 'origin');
  if (url && isLocalUrl(url)) return [];
  return [W('git push', words)];
}

function pkgManager(p, args, words) {
  if (args.includes('--dry-run') || args.includes('--help')) return [];
  const pos = args.filter(a => !a.startsWith('-'));
  const [sub, verb] = p === 'yarn' && pos[0] === 'npm' ? pos.slice(1) : pos;
  const writes = {
    publish: true, unpublish: true, deprecate: true, undeprecate: true,
    'dist-tag': ['add', 'rm', 'remove', 'set'], 'dist-tags': ['add', 'rm', 'remove', 'set'], tag: ['add', 'remove'],
    owner: ['add', 'rm', 'remove'], author: ['add', 'rm'], access: ['grant', 'revoke', 'set', 'public', 'restricted'],
    team: ['create', 'destroy', 'add', 'rm'], org: ['set', 'rm'], star: true, unstar: true, hook: ['add', 'rm', 'update'],
  }[sub];
  const write = writes === true || (Array.isArray(writes) && writes.includes(verb));
  return write ? [W(`${p} ${sub}${writes === true ? '' : ' ' + verb}`, words)] : [];
}

function http(p, args, words) {
  if (!args.some(a => API_HOST.test(a))) return [];
  let method = null, data = false, get = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^(-X|--request|-Method|--method)$/i.test(a)) method = args[++i] || '';
    else if (/^-X[A-Za-z]/.test(a)) method = a.slice(2);
    else if (/^--(request|method)=/i.test(a)) method = a.replace(/^--\w+=/, '');
    else if (/^(-G|--get)$/.test(a)) get = true;
    else if (/^(-d|-F|-T|--data.*|--form.*|--upload-file|--json|--post-data.*|--post-file.*|--body-data.*|-Body|-InFile)(=.*)?$/i.test(a)) data = true;
    else if (/^(POST|PUT|PATCH|DELETE)$/.test(a)) method = a;
  }
  const m = method && method.toUpperCase();
  const write = m ? !['GET', 'HEAD', 'OPTIONS'].includes(m) : data && !get;
  return write ? [W(`${p} ${m || 'POST'} to an API host`, words)] : [];
}

function analyze(src, mode, ctx, depth = 0) {
  if (depth > MAX_DEPTH) return [];
  const local = {...ctx};
  return parseScript(src, mode).flatMap(c => analyzeCommand(c, mode, local, depth));
}

function analyzeCommand({words, bodies}, mode, ctx, depth) {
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
        if (f === '-S' || f === '--split-string') return analyze(w.join(' '), 'bash', ctx, depth + 1);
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
  if (!w.length) return [];
  const p = prog(w[0]);
  const args = w.slice(1);
  if (SHELLS.has(p)) {
    const ci = args.findIndex(a => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    if (ci >= 0 && args[ci + 1] !== undefined) return analyze(args[ci + 1], 'bash', ctx, depth + 1);
    if (!args.some(a => !a.startsWith('-'))) return bodies.flatMap(b => analyze(b, 'bash', ctx, depth + 1));
    return [];
  }
  if (PWSH.has(p)) {
    for (let i = 0; i < args.length; i++) {
      const a = args[i].toLowerCase();
      if (/^-(e|ec|enc|encodedcommand|en|enco|encod|encode|encoded|encodedc\w*)$/.test(a) && args[i + 1]) {
        let text = '';
        try { text = Buffer.from(args[i + 1], 'base64').toString('utf16le'); } catch { /* unreadable */ }
        return analyze(text, 'pwsh', ctx, depth + 1);
      }
      if (/^-(c|co|com|comm|comma|comman|command)$/.test(a)) return analyze(args.slice(i + 1).join(' '), 'pwsh', ctx, depth + 1);
    }
    if (!args.some(a => !a.startsWith('-'))) return bodies.flatMap(b => analyze(b, 'pwsh', ctx, depth + 1));
    return [];
  }
  if (['cd', 'pushd', 'chdir', 'set-location', 'sl'].includes(p)) {
    const to = args.filter(a => !a.startsWith('-'))[0];
    if (to) ctx.cwd = hostPath(ctx.cwd, to);
    return [];
  }
  if (p === 'cmd') {
    const ci = args.findIndex(a => /^\/[ck]$/i.test(a));
    return ci >= 0 ? analyze(args.slice(ci + 1).join(' '), 'bash', ctx, depth + 1) : [];
  }
  if (p === 'eval' || p === 'invoke-expression' || p === 'iex') return analyze(args.join(' '), mode, ctx, depth + 1);
  if (p === 'gh') return gh(args, bodies, ctx, w);
  if (p === 'git') return git(args, w, ctx);
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(p)) return pkgManager(p, args, w);
  if (HTTP.has(p)) return http(p, args, w);
  return [];
}

// The outward writes a tool call would make: [{kind, text}].
function writesOf(input, opts = {}) {
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const ctx = {cwd: input.cwd};
  if (tool === 'Bash') return analyze(ti.command, 'bash', ctx);
  if (tool === 'PowerShell') return analyze(ti.command, 'pwsh', ctx);
  if (tool.startsWith('mcp__')) {
    const parts = tool.split('__');
    const server = parts[1] || '';
    const op = parts.slice(2).join('__');
    const servers = (opts.mcpServers && opts.mcpServers.length ? opts.mcpServers : ['github']).flatMap(s => { try { return [new RegExp(s, 'i')]; } catch { return []; } });
    if (servers.some(r => r.test(server)) && WRITE_OP.test(op)) return [{kind: `mcp ${server} ${op}`, text: tool}];
  }
  return [];
}

function decide(input, delegate, cfg = {}, env = process.env) {
  const opts = cfg.soleWriter || {};
  if (opts.off === true) return {decision: 'pass', reason: 'hook off in config'};
  const sessions = opts.writerSessions || [];
  const roles = opts.writerRoles || [];
  if (!sessions.length && !roles.length) return {decision: 'pass', reason: 'no writer configured'};
  const writes = writesOf(input, opts);
  if (!writes.length) return {decision: 'pass', reason: 'no outward write'};
  const ids = [env.CLAUDE_CODE_HOST_SESSION_ID, input.session_id].filter(Boolean);
  const kinds = writes.map(x => x.kind);
  const dlg = typeof delegate === 'function' ? delegate() : delegate;
  if (ids.some(id => sessions.includes(id)) || (dlg && roles.includes(dlg.role))) return {decision: 'allow', reason: 'sole writer', writes: kinds};
  const allow = (opts.allow || []).flatMap(s => { try { return [new RegExp(s, 'i')]; } catch { return []; } });
  const blocked = writes.filter(x => !allow.some(r => r.test(x.text)));
  if (!blocked.length) return {decision: 'allow', reason: 'allowlisted', writes: kinds};
  const channel = opts.channel || (cfg.rulesCard && cfg.rulesCard.writeChannel) || "the project's sole writer";
  const first = blocked[0];
  return {
    decision: 'deny', reason: `outward write outside the sole writer (${first.kind})`, writes: blocked.map(x => x.kind),
    message: `Outward write (${first.kind}): only this project's sole writer makes outward writes, and this session is not it. ` +
      `External writes go only through ${channel}. Send it a Request card with the exact command or change, its target and its intent; ` +
      'the writer runs its egress scan, makes the write and returns a Callback. Read-only commands, local commits and pushes to local paths are not affected. ' +
      'Do not route around this check.',
  };
}

function main() {
  run(HOOK, input => {
    const d = decide(input, () => delegateOf(input), config());
    if (d.decision === 'pass') return;
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, writes: d.writes, host: process.env.CLAUDE_CODE_HOST_SESSION_ID || null});
    if (d.decision === 'deny') deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, writesOf, analyze, parseScript};
