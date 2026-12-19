# Assistant Base

Shared runtime for [Cadence](https://github.com/cadence-garden) assistants:

- the role loader that composes installed packages, resolves roles, capabilities and
  their context;
- the **Base Assistant** every Cadence role extends, with the general assistant
  conduct (core instructions and conditional modules);
- shared tool roles (Publisher, Source Reader, Instance CRUD, Documentation
  Maintainer, Evidence Judge), exported as `@cadence-garden/assistant-base/toolshed`;
- the Cadence patterns the Base Assistant cites (from the public Cadence Patterns).

You do not normally install it yourself: Gardener and Agentic Scrum bring it in.

```js
const base = require('@cadence-garden/assistant-base');
base.verify();            // installed files match the manifest
base.roles();             // ['base-assistant']
```

Authoring tools for new assistants are not part of this package.

## Requirements

- **Node.js 22** or later.
- **Python 3.11 or later with PyYAML**, for the Publisher: its egress check and the publication
  validators are Python scripts (they use `tomllib` and `yaml`). Without it a garden cannot
  publish anything. Install it with:
  - macOS: `brew install python pyyaml` (macOS has no `python` command of its own, and its
    `/usr/bin/python3` is older than 3.11 or only asks to install the developer tools);
  - Debian or Ubuntu: `sudo apt install python3 python3-yaml` (Debian 12, Ubuntu 23.04 or later);
  - Fedora: `sudo dnf install python3 python3-pyyaml`;
  - Windows: `winget install Python.Python.3.12`, then `py -3 -m pip install pyyaml`.

  The scripts never call a bare `python`. They run through one resolver,
  `cadence-assistant-base python <script> [args]`, which uses `CADENCE_PYTHON` when it is set,
  else `python3`, then `python` (on Windows `python`, `py -3`, then `python3`), and takes the
  first that is 3.11+ with PyYAML. `cadence-assistant-base python` alone prints what it found and
  exits 1 when nothing fits; `npx cadence-gardener doctor` reports the same as a problem, with the
  install steps for your system. The resolver is also exported as
  `@cadence-garden/assistant-base/python` (`findPython()`).

## Communication hooks

Assistants talk to each other only with cards, and a delegate asks only its parent. The
package ships Claude Code hooks that enforce this in the host. They are declared in
`hooks/hooks.json` (export `@cadence-garden/assistant-base/hooks`); a top assistant's installer
registers them with the garden owner's consent.

| Hook | Event | What it does |
|---|---|---|
| `parent-channel` | PreToolUse: `AskUserQuestion`, `mcp__ccd_turn__wrap_up` | In a delegate session, redirects a question to the person into a Request card for the parent. |
| `owner-ask-gate` | PreToolUse: `AskUserQuestion`, `mcp__ccd_turn__wrap_up` | For the top assistant, lets a question through only when the person alone can settle it, and only once. A question states `Case:` (`decision`, `fact`, `act`, `effect` or `protection`), `Step:`, `Looked:`, `Recommend:` and `Without an answer:`, in the question or in the wrap-up's recap, in English or Russian; with all of them the case decides, not the verbs in the question. Without them the question is refused: a step that can be undone the assistant decides itself, any other it parks. `Undo: <how>` is optional and says that the step can be undone. The same question (the same text apart from small words, about the same object, in the same chat) is asked once; in doubt it passes. A message about something else is no answer: a step goes on with the recommendation only when it is recognised as one that can be undone: a change to a local file with a copy, a branch, a draft, or a setting with its old value noted, with an `Undo:` that fits. Every other step, known or not, stays parked and is never carried out on the recommendation alone; the rest of the work goes on. A step also stays parked when its case is `effect`, `act` or `protection`, or when it names something final or outward, such as delete, publish, send, pay, access, terms or protection. Questions are kept in `.cadence/hooks/asks.jsonl` without a time limit, until they are answered or the asking chat writes `Settled: <step>` in a recap. When the person asks what is waiting, `rules-card` gives the top assistant the whole list, with the questions of other chats, and open questions may be repeated in that turn. A waiting hook change may be shown again when the person asks, or with a new code. |
| `sole-writer` | PreToolUse: `Bash`, `PowerShell`, `mcp__*` (also commands for the Terminal panel) | Once the project names its sole writer, denies an outward write from any other session and redirects it to the writer as a Request card: `gh` write subcommands (pr, issue, release, repo, project, label, gist, secret, variable, workflow, run, cache), `gh api` with a write method, implicit POST fields or a GraphQL mutation, `git push` to a remote that is not a local path, npm/pnpm/yarn/bun publish and registry changes, curl/wget/httpie/Invoke-RestMethod writes to the GitHub API or the npm registry, and write tools of GitHub MCP servers. Commands are parsed as a shell splits them (env prefixes, wrappers such as `env`, `sudo`, `xargs`, `timeout`, `wsl`, chains, subshells, substitutions, `bash -c`, `pwsh -Command`/`-EncodedCommand`, `cmd /c`, `eval`, heredocs fed to a shell, quoted or path-qualified program names). Read-only commands, local commits, dry runs and pushes to local paths pass. It is a speed bump, not a credential boundary: a script that calls the API itself, a `git` alias or a program the hook does not know passes; only a write token held by the writer alone makes the boundary deterministic. |
| `config-guard` | PreToolUse: `Edit`, `Write`, `MultiEdit`, `NotebookEdit`, `Bash`, `PowerShell`, `mcp__terminal__run_in_terminal`, computer-use and browser tools | No assistant changes the files that govern it: `.cadence/hooks/` (config, records, log, session state, pending changes, approvals), the session transcripts (`~/.claude/projects/`, which carry the host's record of who typed a prompt; writes only, since reading them is routine, and each project's `memory/` folder stays the assistants' own), the writer folders' `CLAUDE.md`, `AGENTS.md`, `.claude/` and `tools/` (the writer's tooling, such as its write-trail tool: writes only, so running it still works), `.claude/settings.json`, `.claude/settings.local.json`, the user's Claude settings and the installed hook scripts. Denies, for every session (the writer and the top assistant included), an edit or write tool call on them, a shell redirection, `tee`, `dd`, `cp`/`install`/`ln`/`rsync` onto them, `rm`/`mv`/`truncate`/`touch` on them or a parent, `sed -i`/`perl -i`, `git checkout`/`restore` of them, PowerShell `Set-Content`/`Add-Content`/`Out-File`/`Remove-Item`/`Copy-Item`/`Move-Item`, a node/python/perl/ruby snippet, heredoc or script file that writes them (directly or through a variable), and the owner-only commands `hooks remove` and `hooks config <change>`. Beyond those, any program that is not a known viewer (`cat`, `head`, `tail`, `grep`, `rg`, `jq`, `less`, `wc`, `diff`, `sha256sum`, `sed` without `-i`, `git diff`/`log`/`show`, `Get-Content`, `Select-String`, path printers such as `cygpath`) is denied when one of its arguments names those files: a script or tool handed the path (relative, absolute, backslashed, through `$CLAUDE_PROJECT_DIR`, an assigned or loop variable, a `--flag=` value or a `$(...)` that prints it) may write it. The denial then names the ways to read the file (`cat`, `jq` and the other viewers). The same checks cover commands typed into the person's terminal panel (`run_in_terminal`). Starting a new model session from a tool call (the `claude` CLI by any spelling with a prompt, `-p`/`--print`, `--continue` or no arguments; `--version`, `--help`, `plugin` and `mcp` start none and pass; or a script whose own files call it as a process, including a shell script run by its shell) is denied unless the launching file is an approved runner by its sha256 (`claudeRunners.allow`). The guard follows what the command runs: variables it assigns or the environment holds (in script paths, `cd`, program names and the paths of writes), scripts it writes or copies before running them, `python -m`, shell scripts and `package.json` scripts (their own test runs excepted; `node --test` on the same files gets the same answer), files that node preloads, and variables that hold the script itself. A script whose path only running the command would tell, or that the same command visibly writes or fetches in a way the guard cannot read, is denied; the denial says to write the path out, or to create the script in one call and run it in the next. Tests that only load a runner pass as `node --permission --allow-fs-read=* --allow-fs-write=* --test --experimental-test-isolation=none <files>`, since node then starts no process. Code that can only print or write text is not a session, even when a string in it names the CLI. The check has its own time limit, well below the host's: a command too large to check in that time is denied, with the advice to split it. Paths count under every name that leads to the file (links, Windows short names, a trailing dot, a data stream). While a proposed hook change waits for the person's word, input aimed at Claude itself is paused, since it could type that word into the person's chat: a browser tool that navigates to, types or clicks in a tab on `claude.ai` or `claude.com`, and computer use that asks for or opens the Claude app (or acts while it is granted), also as steps of one batch. Other sites and apps work as usual, and screenshots and reads always do. Tab guard: no assistant closes a browser tab or window, in any session and whether or not a change waits, since the person opens tabs and expects to find them again. Denied: `tabs_close` (the built-in browser), `tabs_close_mcp` (Claude in Chrome), any `remote-devices` tab-closing tool, a key press that closes a tab or window (ctrl/cmd+w, ctrl/cmd+shift+w, ctrl/cmd+f4, alt+f4, ctrl/cmd+q, ctrl+shift+q) in the browser tools or computer use, also inside a batch, and `window.close()` run in a page. The assistant is told to leave the tab open and switch tabs, open a new one or reuse it with navigate. `preview_stop` passes only for a dev server the same session started (its `preview_start` result in the session transcript names the server). The person may ask for it: a close passes in the turn of the person's own latest prompt when it asks to close a tab or window ("close the tab", "close it when done", "clean up the tabs", or the Russian for close the tab, close the tabs behind you); the prompt must be typed by the person (origin and turnOrigin `human` in the session transcript, as for owner approval), and a negation ("don't close the tabs", "stop closing tabs", "keep them open") or a question about a tab that was closed never counts. A peer message, task or session event, compaction summary or tool output starts no such turn, and the next prompt ends the allowance. Each allowed close is logged in `events.jsonl` with the reason `owner asked (prompt <id>)`. Tabs the assistant opened itself get no other exception. Otherwise the only exception is a `tabGuard.off` waiver the person approved through the usual propose and approve flow. The guard remembers each session's tab origins and granted apps in `.cadence/hooks/input-targets.json`. Registering and reading the hook sets (`hooks install`, `status`, `config show`, `config check`) and proposing a change (`config propose`, `pending`, `withdraw`) are unaffected. An assistant proposes a config change with the installing layer's CLI; the person approves it with one word in chat (`owner-approval`), or changes the config from their own terminal. A speed bump, not a sandbox: a program that finds the path itself, without being handed it, can still write the files. |
| `owner-approval` | UserPromptSubmit; Stop | Applies a proposed hook config change (`.cadence/hooks/pending/<code>.json`) after the person's own one-word approval in chat ("yes", "ok", "confirm", "confirmed", "approve" or the Russian "da" and "podtverzhdayu", optionally with the change's code before or after it, with or without `#`). It counts only if the person's text in the prompt is that word (reminder blocks the app adds to a message are ignored), the host recorded the prompt as typed by the person (`origin.kind` and `turnOrigin` are `human` in the session transcript the host names; messages from other sessions, task and CI events, compaction summaries, start briefs and `claude -p` prompts carry other origins), and the change is still pending: 24 hours by default, or `ownerApproval.windowHours` (a whole number from 1 to 168; an invalid value is reported and 24 is used), so a person who answers hours later is still heard; the code and the summary bound to it keep the word from being misread. Each proposal gets a fresh random code that the garden never used (the same change keeps its code only while it waits), so an old reply never approves a later proposal of the same change. Proposals, withdrawals and expiries are recorded in `approvals.jsonl`, so a reply naming a code that no longer waits is told which: already applied, withdrawn, or expired at a given time; for an expired change the assistant is told to propose it again and ask again in the same turn. With the code ("da 3f2a", "approve #3f2a"), the word counts in any session of the garden. A bare word answers only the question shown right before it in that session: the turn shows the change's code and exact summary, that question ("<summary>. Approve?") is the last paragraph of the turn's text or its wrap-up box or AskUserQuestion question, and the turn puts no other question to the person (so a "yes" to something else never carries a change along). A reply button under the wrap-up question counts: its click arrives as the person's own prompt. `propose` checks the change strictly first: an unknown field, a wrong type, a change that names nothing to do, has no description or leaves the config as it is is refused, so a malformed change can never be read as "clear". A change that takes something away (a writer session or folder that loses write access, a check turned off or let through) carries a WARNING in its summary, which is the question the person approves. It returns the reply that approves from any session (`reply`: the Russian "da" and the code). Never silent: a short prompt that looks like an approval and is not taken gets a logged reason and prompt context telling the assistant to tell the person at once (a reply with the code and other words is told to send the reply alone; a "yes" with other words after a turn that showed no hook change, such as an answer to another question, is only logged); every settled outcome is logged in `approvals.jsonl` and `events.jsonl` and, at the turn's end, the assistant is asked to tell the person the result. Without a prompt id from the host the prompt is matched by session, text and time. Each prompt settles at most one change; a settled or expired change is gone, so replay does nothing. The transcript entry is written after the prompt hook, so it settles at the turn's end or the next guarded tool call. |
| `ticket-channel` | PreToolUse: `SendMessage` | Lets through only a Request card (with the Callback when a reply is required), a filled Callback or a question card; a question carries `sources_checked`. |
| `rules-card` | UserPromptSubmit; SessionStart `startup`, `resume`, `compact` | Puts the delegate's identity and communication rules in its context at every turn. |
| `identity-anchor` | SessionStart `startup`, `resume`, `compact`; UserPromptSubmit | Restates the top assistant's registered identity: at session start and after compaction the identity block (who it is, the startup resolution to run first, the instructions file); at each turn one line of at most 25 words. Not for delegates. |

- **Delegate session.** The brief's first line is `Cadence delegate: role=<role> parent=<id>`, optionally with ` operation=<id>` after it. As a fallback, `CADENCE_DELEGATE=1` with `CADENCE_ROLE` and `CADENCE_PARENT` marks a delegate. A session with neither is the top assistant: it is not touched, except that `ticket-channel` checks its messages too.
- **Redirect, don't wall.** A hook denies only the call that breaks the contract, and says which card to send instead. If the hook itself fails, it allows the call.
- **Time limit.** Every hook has 30 seconds; on a loaded computer, starting a process can take most of that. A run the host cancels at the limit checks nothing and the call goes on; it is logged as `timed-out` at the next prompt or the end of the turn.
- **Log.** Every decision (for `sole-writer`, every detected outward write, allowed or denied) is one JSON line in `.cadence/hooks/events.jsonl` with time, hook, session, decision and reason.
- **Config.** `.cadence/hooks/config.json` is optional. It may be saved as UTF-8 with or without a byte order mark, or as UTF-16. A file that exists and cannot be read is never taken for an empty one: outward writes wait for every session, and an approved hook change leaves the file as it is and goes on waiting:
  - `parentChannel.askTools` and `parentChannel.fieldTools`: which tools and fields ask the person;
  - `ownerAskGate.off` and `ownerAskGate.ownerHeld` (waivers: disable the gate, or add regular-expression patterns that mark an item the person holds);
  - `soleWriter.writerDirs` (writer folders inside the project: the session the host started there is the writer, so a restarted writer needs nothing from the person; the installing layer registers the hooks in each folder with `--garden`, so they read the project's config), `soleWriter.writerSessions` (pinned session ids: the host session id `CLAUDE_CODE_HOST_SESSION_ID`, which a `claude -p` child inherits, or the hook input's `session_id`), `soleWriter.channel` (the redirect target; default `rulesCard.writeChannel`), `soleWriter.allow` and `soleWriter.off` (waivers), `soleWriter.mcpServers` (MCP server name patterns; default `github`). Without a writer the hook does nothing. A writer role is not accepted: a session declares its own role, so any session could claim it. After the writer's session is replaced, the person re-pins it (the denial names the command and the new id);
  - **Waivers.** `off` is `{expires, reason}` and `allow`/`ownerHeld` entries are `{pattern, expires, reason}`, with `expires` a date (YYYY-MM-DD) at most 90 days ahead when set. An entry without them, or past its date, is ignored by the hooks and reported by `configProblems` (`@cadence-garden/assistant-base/hooks/config-rules`), which the installing layer's status and doctor show;
  - `configGuard.ownerCommand`: the config command named in denials (propose, approve, owner-run changes), registered by the installing layer; `claudeRunners.allow`: waivers whose `pattern` is the sha256 of a file that runs the `claude` CLI, which an approved runner (such as an evaluation runner) needs;
  - `ticketChannel.tools` and `ticketChannel.scope` (`all` or `delegates`);
  - `rulesCard.writeChannel`, `rulesCard.commitIdentity` and `rulesCard.lines`: the garden's own lines on the delegate card (its write channel, its commit identity, anything else). Without them the card holds only the contract's generic rules. It stays at most 10 lines; the log entry says how many were cut (`linesCut`);
  - `roleCommand`: `{command, roles?, rolesFrom?, layer?}`, the command that loads a delegate's role, with `{role}` in it, registered by the installing layer. `roles` lists the installed roles: a delegate with any other role gets the card without the command. That holds only while the files in `rolesFrom` (path and sha256: what the list was made from) are unchanged; otherwise, or without `rolesFrom`, every delegate gets the command, so a role installed later is never left without it. In a writer folder the line also names the project's folder, where the command has to run. The second line of the card names it (`--operation <id>` is added when the marker names one; only ids of `a-z`, `0-9`, `.` and `-` are put into it); it shares that line with a generic rule, so the garden's own lines keep their room. The garden's own `rulesCard.roleCommand` (a text) comes first; `false` leaves the command out;
  - `identity`: `{name, text, turn?, startup?, entry?, layer?}`, the top assistant's identity. The layer that owns the top assistant registers it; without it `identity-anchor` does nothing.

## Test mode

An invocation whose first prompt starts with the line
`Cadence test: run=<id> call=<id> parent=<id|root> depth=<n>` and one fenced JSON
envelope runs in test mode: the assistant reports the chain it would run (identity,
Skill, context, resolved compute, handoffs with ticket kinds) as one JSON trace and
executes nothing but the commands that load its instructions. The contract is `payload/agents/base-assistant/modules/test-mode.md`;
the schema is `payload/schemas/test-trace.schema.json`.

`require('@cadence-garden/assistant-base/test-trace')` checks shape and correlation:
`readEnvelope(prompt, env)`, `envelopeProblems(envelope)`, `traceProblems(trace, envelope)`,
`childEnvelope(parent, handoff, {callsUsed, input})` and `formatEnvelope(envelope)`.
Comparing a trace with an expected one is left to the test runner.

## Public interface and compatibility

These parts of Cadence are a stable public interface. They follow semantic versioning.
Until 1.0, a breaking change comes only in a new minor version (0.x → 0.y) and always
with a migration (`npx cadence-gardener migrate`); from 1.0 on, only in a new major
version.

- **Garden settings:** the `cadence` section of the garden's `package.json`, plus the
  Gardener settings file `.cadence/custom/gardener/settings.json` (operating mode and
  usage guard, from 0.1.6). Custom modes live in
  `.cadence/custom/gardener/modes/<id>.json`. The garden's own extension catalog is
  `.cadence/custom/gardener/extensions.json` (from 0.1.12).
- **Operating modes:** `accountable`, and custom modes that build on it through
  `extends` (from 0.1.6).
- **Publisher formats:** the Publisher request, publication package and binding
  formats, and the files under `.cadence/publisher/`: the bindings and the
  private-terms list format.
- **Command line:** the `cadence-gardener` commands and their options.
- **Test mode:** the test-mode envelope and trace formats
  (`payload/schemas/test-trace.schema.json`) and the `./test-trace` export (from 0.1.11).

Everything else, including the wording of assistant instructions and internal file
layout, may change in any release.

## Licence

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
