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

## Communication hooks

Assistants talk to each other only with cards, and a delegate asks only its parent. The
package ships Claude Code hooks that enforce this in the host. They are declared in
`hooks/hooks.json` (export `@cadence-garden/assistant-base/hooks`); a top assistant's installer
registers them with the garden owner's consent.

| Hook | Event | What it does |
|---|---|---|
| `parent-channel` | PreToolUse: `AskUserQuestion`, `mcp__ccd_turn__wrap_up` | In a delegate session, redirects a question to the person into a Request card for the parent. |
| `owner-ask-gate` | PreToolUse: `AskUserQuestion`, `mcp__ccd_turn__wrap_up` | For the top assistant, denies a question that offers its own work (add, fix, build, implement, improve, check, update, in English or Russian) as "yes or later" or "now or later" and names nothing only the person holds: credentials, a second factor or sign-in, a payment, a go-ahead the host enforces (release, run, publish, merge), an account or access setting, a product decision, private facts. A choice between real alternatives passes. The reason carries the pre-ask checklist. |
| `sole-writer` | PreToolUse: `Bash`, `PowerShell`, `mcp__*` | Once the project names its sole writer, denies an outward write from any other session and redirects it to the writer as a Request card: `gh` write subcommands (pr, issue, release, repo, project, label, gist, secret, variable, workflow, run, cache), `gh api` with a write method, implicit POST fields or a GraphQL mutation, `git push` to a remote that is not a local path, npm/pnpm/yarn/bun publish and registry changes, curl/wget/httpie/Invoke-RestMethod writes to the GitHub API or the npm registry, and write tools of GitHub MCP servers. Commands are parsed as a shell splits them (env prefixes, wrappers such as `env`, `sudo`, `xargs`, `timeout`, `wsl`, chains, subshells, substitutions, `bash -c`, `pwsh -Command`/`-EncodedCommand`, `cmd /c`, `eval`, heredocs fed to a shell, quoted or path-qualified program names). Read-only commands, local commits, dry runs and pushes to local paths pass. It is a speed bump, not a credential boundary: a script that calls the API itself, a `git` alias or a program the hook does not know passes; only a write token held by the writer alone makes the boundary deterministic. |
| `ticket-channel` | PreToolUse: `SendMessage` | Lets through only a Request card (with the Callback when a reply is required), a filled Callback or a question card; a question carries `sources_checked`. |
| `rules-card` | UserPromptSubmit; SessionStart `startup`, `resume`, `compact` | Puts the delegate's identity and communication rules in its context at every turn. |
| `identity-anchor` | SessionStart `startup`, `resume`, `compact`; UserPromptSubmit | Restates the top assistant's registered identity: at session start and after compaction the identity block (who it is, the startup resolution to run first, the instructions file); at each turn one line of at most 25 words. Not for delegates. |

- **Delegate session.** The brief's first line is `Cadence delegate: role=<role> parent=<id>`. As a fallback, `CADENCE_DELEGATE=1` with `CADENCE_ROLE` and `CADENCE_PARENT` marks a delegate. A session with neither is the top assistant: it is not touched, except that `ticket-channel` checks its messages too.
- **Redirect, don't wall.** A hook denies only the call that breaks the contract, and says which card to send instead. If the hook itself fails, it allows the call.
- **Log.** Every decision (for `sole-writer`, every detected outward write, allowed or denied) is one JSON line in `.cadence/hooks/events.jsonl` with time, hook, session, decision and reason.
- **Config.** `.cadence/hooks/config.json` is optional:
  - `parentChannel.askTools` and `parentChannel.fieldTools`: which tools and fields ask the person;
  - `ownerAskGate.off` (true disables the gate) and `ownerAskGate.ownerHeld` (extra regular-expression sources that mark an item the person holds);
  - `soleWriter.writerSessions` (session ids of the writer: the host session id `CLAUDE_CODE_HOST_SESSION_ID` or the hook input's `session_id`), `soleWriter.writerRoles` (delegate roles that write), `soleWriter.channel` (the redirect target; default `rulesCard.writeChannel`), `soleWriter.allow` (regular-expression sources; a matching command passes), `soleWriter.mcpServers` (MCP server name patterns; default `github`) and `soleWriter.off`. Without a writer the hook does nothing;
  - `ticketChannel.tools` and `ticketChannel.scope` (`all` or `delegates`);
  - `rulesCard.writeChannel`, `rulesCard.commitIdentity` and `rulesCard.lines`: the garden's own lines on the delegate card (its write channel, its commit identity, anything else). Without them the card holds only the contract's generic rules. It stays at most 10 lines;
  - `identity`: `{name, text, turn?, startup?, entry?, layer?}`, the top assistant's identity. The layer that owns the top assistant registers it; without it `identity-anchor` does nothing.

## Test mode

An invocation whose first prompt starts with the line
`Cadence test: run=<id> call=<id> parent=<id|root> depth=<n>` and one fenced JSON
envelope runs in test mode: the assistant reports the chain it would run (identity,
Skill, context, resolved compute, handoffs with ticket kinds) as one JSON trace and
executes nothing. The contract is `payload/agents/base-assistant/modules/test-mode.md`;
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
