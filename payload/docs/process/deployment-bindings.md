# Deployment bindings

## Resolve the project first

Apply [project context](project-context.md) before loading product
facts. With `.cadence/projects.yaml`, resolve an explicit selection or confirmed
resource match; load only that project's context, config_root, roster and enabled
roles. Its backlog selects the deployment; non-null role selectors must match.
Save new relationships only after confirmation; reuse confirmed routes without
reasking. Missing or conflicting choices require clarification. Freeze this
selection for delegates; never change a global default for one invocation.

## Legacy single-project workspaces

Without a registry, resolve `selected_deployment` from `.cadence/workspace.yaml`
under `.cadence/deployments/`, never from `status: active`. A malformed registry
cannot fall back to legacy mode. In either mode, ordinary work requires configured
state, matching role/shared-context/roster selections, resolved capabilities and
verified account/repository pairing. A flow-specific deployment override must pass
the same checks. Draft inspection follows the bootstrap exception below.

Skills name `{placeholder}` bindings rather than concrete project values or
provider commands. Resolve each binding from the selected deployment.

**Bootstrap exception:** `/plant` and `/plant-debug` may inspect existing local
configuration without activating a role. After the user has selected the target,
they may verify authentication and run a read-only smoke test against that draft
deployment. Resolve every argument and verify the account/repository pairing
first; an unbound action stays unavailable. This exception permits no tracker
writes and no ordinary role execution. It lets planting verify the configuration
before setting `state: configured`.

| Placeholder | Deployment source |
|-------------|-------------------|
| `{tracker.repository}` | `tracker.organization`/`tracker.repository` (owner/name) |
| `{tracker.organization}` | `tracker.organization` |
| `{tracker.repository_name}` | `tracker.repository` |
| `{project.number}` / `{project.owner}` / `{project.url}` | `tracker.project.*` |
| `{default_branch}` | `tracker.default_branch` |
| `{release_branch}` | deployment release-branch entry (when defined) |
| `{implementation_repos.default}` / `{implementation_repos.release}` | deployment `implementation_repos` (local working trees per base branch) |
| `{meeting_notes.<key>}` | `consumer_conventions.meeting_notes.<key>` |
| `consumer_conventions.<key>` | deployment `consumer_conventions.<key>` |
| `lists.<name>` | deployment `lists.<name>` (Project Type + Status filters) |
| `statuses.defaults.<type>` | deployment `statuses.defaults` |
| `bindings.<route>` | deployment `bindings.<route>`: the owner (role, Skill and ticket) an Assistant Base rule hands to. Used routes: `unresolved_owner` (unresolved questions after the role routes), `bug_filing` (a confirmed defect's filing ticket and owner), `release_update` (updates the local instance before release), `knowledge_registry` (where knowledge-refresh candidates are proposed). Unbound ⇒ prepare the handoff, do not send it, and name the route. |

Rules:

1. **Never execute with an unresolved placeholder** — no guessing, no
   defaults from examples.
2. **No configured selection or conflicting bindings → stop normal execution** and point the user to `/plant`
   (Project Configuration Agent). Example files under `deployments/examples/`
   are references, never fallbacks.
3. Verify `tracker.account` against the authenticated account and the selected
   repository before any tracker operation. Never change accounts by guesswork.
   A single-repo deployment may omit `implementation_repos` — then
   `{implementation_repos.default}` is the workspace root and release-branch
   working trees do not apply.

## Commands are bindings too

A skill names an **action**; the deployment binds it to a command. Full action
list: [provider-actions.md](provider-actions.md). Write actions are executed only
by Publisher; every other skill sends them to Publisher as a write request.

```
skill:       write request to Publisher: comment.add on {item}, accepted body {file}
deployment:  comment.add: <provider command template, read only by Publisher's binding>
```

4. **Never write a provider command in a skill, rule, or role** — no CLI
   invocation, API request or tool call against any provider; not in a step, a
   fenced example, or a checklist. `tracker.schema.yaml` calls itself provider-agnostic; a command in a
   skill is what makes that untrue.
5. **No `provider_actions` entry ⇒ the action is unavailable.** Stop and name the
   unbound action. Do not improvise, and do not fall back to a provider you happen
   to know. Not every tracker has every concept. For a write action the stop is
   Publisher's `blocked` result, which starts the learning flow of the
   [publication contract](publication-contract.md).
6. **Report the action, not the command,** in summaries and execution logs.

**One exception.** The runtime **permission baseline** in `.claude/settings.json`
must name real commands, because the harness matches on command strings —
`/plant` regenerates it from the deployment's provider. It lists read commands
only; provider writes stay with Publisher. Nowhere else. A provider-configurator
decides what to set up and hands every write to Publisher.
