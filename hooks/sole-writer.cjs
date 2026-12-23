#!/usr/bin/env node
'use strict';
// Hook - Sole writer (PreToolUse on Bash, PowerShell, the Terminal panel and MCP tools). One session in the project is
// its sole writer: it alone makes outward writes, behind its own egress scan and write trail. Any
// other session's outward write is denied and redirected to that writer as a Request card.
// Outward writes: gh write subcommands (pr, issue, release, repo, project, label, gist, secret,
// variable, workflow, run, cache), gh api with a write method, implicit POST fields or a GraphQL
// mutation, git push to a remote (--dry-run passes, and so does a remote that resolves to a local path,
// also one that the same script sets up), npm/pnpm/yarn/bun publish and
// registry changes, curl/wget/httpie/Invoke-RestMethod writes to the GitHub API or the npm
// registry, and write tools of GitHub MCP servers. Commands are parsed as a shell would split
// them: env prefixes, wrappers (env, sudo, xargs, timeout, wsl ...), &&/||/;/| chains, subshells,
// $(...) and backtick substitutions, bash -c / pwsh -Command / cmd /c / eval strings, heredocs
// fed to a shell, extra spaces and quoted or path-qualified program names. Read-only commands pass.
// This is a speed bump, not a credential boundary: a script that calls the API itself passes.
// Config (.cadence/hooks/config.json, key soleWriter; the hook is inactive until a writer is named;
// the person sets it from their own terminal, config-guard keeps assistants from changing it):
//   writerDirs      writer folders (relative to the project): a session that runs there is the
//                   writer. The host sets CLAUDE_PROJECT_DIR when the session starts and no tool
//                   call changes it, so a restarted writer needs nothing from the person;
//   writerSessions  pinned session ids of the writer: the host session id
//                   (CLAUDE_CODE_HOST_SESSION_ID, which a `claude -p` child inherits) or the hook
//                   input's session_id. A role is not accepted: a session declares its own role,
//                   so any session could claim it;
//   channel         the redirect target named in the denial (default: rulesCard.writeChannel);
//   allow           waivers [{pattern, expires, reason}]; a write whose command text matches passes;
//   mcpServers      regular-expression sources for MCP server names to govern (default: github);
//   off             waiver {expires, reason} that disables the hook until it expires.
// Waivers without expires and reason, or past their date, are ignored (config-rules.cjs).
// A config that exists and cannot be read names nobody: outward writes then wait, for every session.
const fs = require('node:fs');
const path = require('node:path');
const {run, deny, log, config, projectRoot, DAMAGED} = require('./hook-lib.cjs');
const {parseScript, expand, hostPath} = require('./shell-parse.cjs');
const {switchOn, patterns, writerDirs, inside} = require('./config-rules.cjs');
const HOOK = 'sole-writer';


// ---- Classification.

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
const GIT_VAL = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);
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


// A URL that still holds a variable or a substitution is unknown, so it is not local.
const isLocalUrl = u => LOCAL_REMOTE.test(u) || !/[:$`]/.test(u);

// The remotes a script sets up itself: name -> every URL it gives that name, in any order, because
// a function may run later than it is written. '*' holds for every name.
function declaredRemotes(commands) {
  const out = new Map();
  const add = (name, url) => out.set(name, [...(out.get(name) || []), url || '$unknown']);
  const setting = (key, value) => {
    const m = /^remote\.(.+)\.(push)?url$/i.exec(key);
    if (m) add(m[1], value);
    else if (/^(url\.|include)/i.test(key)) add('*');
  };
  for (const c of commands) {
    if (c.p !== 'git') continue;
    const a = c.args;
    let i = 0;
    while (i < a.length && a[i].startsWith('-')) {
      if (a[i] === '-c') { const [k, ...v] = String(a[i + 1] || '').split('='); setting(k, v.join('=')); }
      i += GIT_VAL.has(a[i]) ? 2 : 1;
    }
    const sub = a[i], rest = a.slice(i + 1);
    if (sub === 'remote') {
      const at = rest.findIndex(x => !x.startsWith('-')), verb = rest[at], more = rest.slice(at + 1), pos = [];
      for (let j = 0; j < more.length; j++) { if (['-t', '-m'].includes(more[j])) j++; else if (!more[j].startsWith('-')) pos.push(more[j]); }
      if (verb === 'add' || verb === 'set-url') add(pos[0], pos[1]);
      else if (verb === 'rename') add(pos[1]);
    } else if (sub === 'clone') {
      const pos = [];
      let name = 'origin';
      for (let j = 0; j < rest.length; j++) {
        if (['-o', '--origin'].includes(rest[j])) name = rest[++j];
        else if (rest[j].startsWith('--origin=')) name = rest[j].slice(9);
        else if (['-b', '--branch', '-c', '--config', '--depth', '-j', '--jobs', '--reference', '--separate-git-dir', '--template', '-u', '--upload-pack', '--filter'].includes(rest[j])) j++;
        else if (!rest[j].startsWith('-')) pos.push(rest[j]);
      }
      add(name, pos[0]);
    } else if (sub === 'config') {
      const at = rest.findIndex(x => /^(remote|url|include|includeif)\./i.test(x));
      if (at >= 0) setting(rest[at], rest[at + 1]);
    }
  }
  return out;
}

// The script with each variable replaced that it sets exactly once, to a plain value. A quoted value may hold
// spaces (a folder such as "My work"); putting it in shows only text the shell would also see. A value with a
// quote character, or with # at the start of a word, is left out: once put in, the parser would read a quote or a
// comment where the shell reads plain text, and could miss what follows. A value
// may use another such variable (B="$A/x"), so this runs until nothing changes, five times at most.
function withKnownValues(src) {
  let out = String(src || '');
  for (let round = 0, before = null; round < 5 && before !== out; round++) {
    before = out;
    for (const [, name, dq, sq, bare] of [...out.matchAll(/(?:^|[\n;&(]|\bexport\s)[ \t]*([A-Za-z_]\w*)=(?:"([^"$`\\\n]*)"|'([^'\n]*)'|([\w:\/.#~-]+))(?=[ \t]*(?:[;&\n]|$))/g)]) {
      if ((out.match(new RegExp(`(?<![\\w$])(?<!\\$\\{)${name}(?!\\w|:[\\\\/])`, 'g')) || []).length !== 1) continue; // C:/ is a drive, not the variable C
      if (/["']|(^|\s)#/.test(dq || sq || bare || '')) continue;
      out = out.replace(new RegExp(`\\$(?:${name}(?!\\w)|\\{${name}\\})`, 'g'), () => dq || sq || bare || '');
    }
  }
  return out;
}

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
  let i = 0, dir = ctx.cwd;
  while (i < args.length && args[i].startsWith('-')) { if (args[i] === '-C') dir = hostPath(dir, args[i + 1]); i += GIT_VAL.has(args[i]) ? 2 : 1; }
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
  // Every URL the remote may have, in its repository and in this script, must be a local path.
  if (!/[$`]/.test(dir || '')) {
    const name = remote || 'origin', known = ctx.remotes || new Map();
    const urls = [remoteUrl(dir || process.cwd(), name), ...(known.get(name) || []), ...(known.get('*') || [])].filter(Boolean);
    if (urls.length && urls.every(isLocalUrl)) return [];
  }
  return [W('git push', words)];
}

// The words of a package manager's command without options and their values. Of an option that is not
// listed here, the next word is its value unless it is a command ("npm --foreground-scripts publish").
const PKG_VAL = /^(-C|-F|-j|--(workspace|prefix|dir|cwd|filter|filter-prod|registry|tag|access|otp|userconfig|globalconfig|cache|cache-folder|loglevel|scope|package|script-shell|omit|include|exclude|from|jobs|reporter|location|auth-type|store-dir|modules-folder|workspace-concurrency|network-concurrency|network-timeout|proxy|https-proxy|provenance-file))$/;
const PKG_COMMAND = new Set(('publish unpublish deprecate undeprecate dist-tag dist-tags tag owner author access team org star unstar hook npm workspace workspaces ' +
  'run run-script test t tst start stop restart install i ci install-test it add remove rm uninstall un update up upgrade link ln unlink exec x dlx pack version view info show v ls list ll la outdated audit ' +
  'config c get set init create rebuild rb whoami login adduser logout ping help search find why explain prune dedupe ddp doctor fund root bin prefix cache pkg query docs home repo bugs issues edit explore ' +
  'completion diff shrinkwrap stars token profile sbom trust build store env deploy fetch import patch patch-commit recursive multi m licenses server setup node plugin constraints stage').split(' '));
const PKG_RUNNERS = new Set(['npx', 'pnpx', 'bunx', 'corepack']);
function pkgWords(p, args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i], next = args[i + 1];
    if (!a.startsWith('-')) out.push(a);
    else if (PKG_VAL.test(a) || (a === '-w' && p === 'npm') || (a === '-p' && p === 'npx')) i++;
    else if (!out.length && !PKG_RUNNERS.has(p) && a !== '--' && !a.includes('=') && next && !next.startsWith('-') && !PKG_COMMAND.has(next)) i++;
  }
  return out;
}

function pkgManager(p, args, words, remotes) {
  if (args.includes('--dry-run') || args.includes('--help')) return [];
  let pos = pkgWords(p, args);
  // yarn workspace <name> ..., yarn workspaces foreach ..., yarn npm ...; pnpm recursive ...
  if (p === 'yarn' && (pos[0] === 'workspace' || pos[0] === 'workspaces' && pos[1] === 'foreach')) pos = pos.slice(2);
  if (p === 'yarn' && pos[0] === 'npm' || p === 'pnpm' && /^(recursive|multi|m)$/.test(pos[0])) pos = pos.slice(1);
  // Another program that it only starts: npx npm ..., pnpm exec npm ..., corepack npm ...
  const direct = PKG_RUNNERS.has(p), started = direct ? pos[0] : /^(exec|x|dlx)$/.test(pos[0]) ? pos[1] : null;
  if (started) {
    const from = args.indexOf(started, direct ? 0 : args.indexOf(pos[0]) + 1);
    return classify({p: started.replace(/(.)@.*$/, '$1'), args: args.slice(from + 1), bodies: [], words}, remotes);
  }
  const [sub, verb] = pos;
  const writes = {
    publish: true, unpublish: true, deprecate: true, undeprecate: true,
    'dist-tag': ['add', 'rm', 'remove', 'set'], 'dist-tags': ['add', 'rm', 'remove', 'set'], tag: ['add', 'remove'],
    owner: ['add', 'rm', 'remove'], author: ['add', 'rm'], access: ['grant', 'revoke', 'set', 'public', 'restricted'],
    team: ['create', 'destroy', 'add', 'rm'], org: ['set', 'rm'], star: true, unstar: true, hook: ['add', 'rm', 'update'],
  }[sub];
  const write = writes === true || (Array.isArray(writes) && writes.includes(verb));
  return write ? [W(`${p} ${sub}${writes === true ? '' : ' ' + verb}`, words)] : [];
}

// curl reads joined short options letter by letter (-sXPOST, -sd x): a letter that takes a value takes
// the rest of the word, or the next word. Case counts: -f is not -F, and -x is not -X.
function curl(args) {
  let method = null, data = false, get = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^--(request|request=.*)$/.test(a)) method = a.length > 9 ? a.slice(10) : args[++i] || '';
    else if (/^--(get|head)$/.test(a)) get = true;
    else if (/^--(data|form|json|upload-file)/.test(a)) { data = true; if (!a.includes('=')) i++; }
    else if (/^-[^-]/.test(a)) {
      for (let k = 1; k < a.length; k++) {
        if (a[k] === 'G' || a[k] === 'I') get = true;
        if (!'AbcCdDeEFHKmoPQrtTuUwxXyYz'.includes(a[k])) continue;
        const value = a.slice(k + 1) || args[++i] || '';
        if (a[k] === 'X') method = value;
        if ('dFT'.includes(a[k])) data = true;
        break;
      }
    }
  }
  return {method, data, get};
}

function http(p, args, words) {
  if (!args.some(a => API_HOST.test(a))) return [];
  let method = null, data = false, get = false;
  // In Windows PowerShell, curl is another name for Invoke-WebRequest, with its options.
  if (p === 'curl' && !args.some(a => /^-(Method|Body|InFile|Uri|Headers)$/i.test(a))) ({method, data, get} = curl(args));
  else for (let i = 0; i < args.length; i++) {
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

function classify(c, remotes) {
  const ctx = {cwd: c.cwd, remotes};
  if (c.p === 'gh') return gh(c.args, c.bodies, ctx, c.words);
  if (c.p === 'git') return git(c.args, c.words, ctx);
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(c.p) || PKG_RUNNERS.has(c.p)) return pkgManager(c.p, c.args, c.words, remotes);
  if (HTTP.has(c.p)) return http(c.p, c.args, c.words);
  return [];
}

function analyze(src, mode, ctx) {
  const judge = text => { const all = expand(text, mode, ctx), remotes = declaredRemotes(all); return all.flatMap(c => classify(c, remotes)); };
  const writes = judge(src), isPush = w => w.kind === 'git push';
  if (mode !== 'bash' || !writes.some(isPush)) return writes;
  const known = withKnownValues(src);
  return known === src || judge(known).some(isPush) ? writes : writes.filter(w => !isPush(w));
}

// The outward writes a tool call would make: [{kind, text}].
function writesOf(input, opts = {}) {
  const tool = input.tool_name || '';
  const ti = input.tool_input || {};
  const ctx = {cwd: input.cwd};
  if (tool === 'Bash') return analyze(ti.command, 'bash', ctx);
  if (tool === 'PowerShell') return analyze(ti.command, 'pwsh', ctx);
  // The person's Terminal panel: PowerShell on Windows, as in config-guard.
  if (/^mcp__.*__run_in_terminal$/.test(tool)) return analyze(ti.command, process.platform === 'win32' ? 'pwsh' : 'bash', {cwd: ti.cwd || input.cwd});
  if (tool.startsWith('mcp__')) {
    const parts = tool.split('__');
    const server = parts[1] || '';
    const op = parts.slice(2).join('__');
    const servers = (opts.mcpServers && opts.mcpServers.length ? opts.mcpServers : ['github']).flatMap(s => { try { return [new RegExp(s, 'i')]; } catch { return []; } });
    if (servers.some(r => r.test(server)) && WRITE_OP.test(op)) return [{kind: `mcp ${server} ${op}`, text: tool}];
  }
  return [];
}

function decide(input, cfg = {}, env = process.env, now = new Date(), root = projectRoot(env)) {
  if (cfg[DAMAGED]) {
    const w = writesOf(input);
    return w.length ? {decision: 'deny', reason: 'the hook config cannot be read', writes: w.map(x => x.kind),
      message: `Outward write (${w[0].kind}) waits: ${cfg[DAMAGED]}, so nobody can tell which session is this project's sole writer. ` +
        'Nothing is lost, and the file was left as it is. Go on with everything that stays on this computer, and say once in your report that this file has to be restored from its last good version; after that the same command works again. ' +
        'Assistants do not change this file themselves, and do not route around this check.'} : {decision: 'pass', reason: 'no outward write'};
  }
  const opts = cfg.soleWriter || {};
  if (switchOn(cfg, 'soleWriter.off', now)) return {decision: 'pass', reason: 'hook off by waiver'};
  const sessions = Array.isArray(opts.writerSessions) ? opts.writerSessions : [];
  const dirs = writerDirs(cfg, root);
  if (!sessions.length && !dirs.length) return {decision: 'pass', reason: 'no writer configured'};
  const writes = writesOf(input, opts);
  if (!writes.length) return {decision: 'pass', reason: 'no outward write'};
  const ids = [env.CLAUDE_CODE_HOST_SESSION_ID, input.session_id].filter(Boolean);
  const kinds = writes.map(x => x.kind);
  if (env.CLAUDE_PROJECT_DIR && dirs.some(d => inside(env.CLAUDE_PROJECT_DIR, d) && inside(d, env.CLAUDE_PROJECT_DIR))) return {decision: 'allow', reason: 'sole writer (writer folder)', writes: kinds};
  if (ids.some(id => sessions.includes(id))) return {decision: 'allow', reason: 'sole writer', writes: kinds};
  const allow = patterns(cfg, 'soleWriter.allow', now);
  const blocked = writes.filter(x => !allow.some(r => r.test(x.text)));
  if (!blocked.length) return {decision: 'allow', reason: 'allowlisted', writes: kinds};
  const owner = (cfg.configGuard && cfg.configGuard.ownerCommand) || "the installing layer's hooks config command";
  const channel = opts.channel || (cfg.rulesCard && cfg.rulesCard.writeChannel) || "the project's sole writer";
  const first = blocked[0];
  return {
    decision: 'deny', reason: `outward write outside the sole writer (${first.kind})`, writes: blocked.map(x => x.kind),
    message: `Outward write (${first.kind}): only this project's sole writer makes outward writes, and this session is not it. ` +
      `External writes go only through ${channel}. Send it a Request card with the exact command or change, its target and its intent; ` +
      'the writer runs its egress scan, makes the write and returns a Callback. Read-only commands, local commits and pushes to a local path are not affected (write that path out when a variable hides it). ' +
      'Do not route around this check.' +
      (dirs.length ? ` The writer is the session started in ${opts.writerDirs.join(', ')}; a writer session that runs elsewhere is not the writer.` : '') +
      (env.CLAUDE_CODE_HOST_SESSION_ID && !dirs.length ? ` If this session is the sole writer itself (for example after a restart), propose the re-pin for the person's approval: ${owner} propose writer --session ${env.CLAUDE_CODE_HOST_SESSION_ID}.` : ''),
  };
}

function main() {
  run(HOOK, input => {
    const d = decide(input, config());
    if (d.decision === 'pass') return;
    log(HOOK, input, d.decision, d.reason, {tool: input.tool_name, writes: d.writes, host: process.env.CLAUDE_CODE_HOST_SESSION_ID || null});
    if (d.decision === 'deny') deny(d.message);
  });
}
if (require.main === module) main();

module.exports = {main, decide, writesOf, analyze, parseScript};
