# Project context and incremental configuration

A consumer workspace may serve one project or an organization. One invocation selects one
project and, when required, one backlog. Repositories, branches and verification
profiles belong to that project. A repository and a backlog are distinct resources;
an issue source and a project board are also distinct. Never infer a board from
an issue URL or assume the tracker repository is the implementation repository.

## Registry and isolation

The optional `.cadence/projects.yaml` follows the
[neutral example](../../.cadence/projects.example.yaml). Project IDs are stable
local keys. `default_project` and each `default_backlog` require explicit user
choice. Their absence is valid. Each project owns `context`, `config_root`,
`enabled_roles`, backlogs and repositories. Each backlog references an existing
`.cadence/deployments/<deployment>.yaml` for its account, actions and board bindings.
Missing fields stay draft. No consumer identity belongs in Plant.

For selected project P, load only its `context`, `config_root/roles/<role>/config.yaml`
and `config_root/roster.yaml`, plus shared organization rules and the selected
backlog deployment. Per-project role configs use `selected_project: P`; an omitted
or null `selected_deployment` inherits the resolved backlog for this invocation.
A non-null value must match. Enabled roles must agree with that project's roster.
Do not fall back to another project's role config or shared product context.
Project profiles may reference shared behavior but keep their product values separate.
The global shared context contains organization-level facts and journal bindings;
project-specific facts go in the selected project context.

If the registry is absent, retain the existing single-deployment workspace contract
unchanged. Never silently migrate an existing consumer workspace. Once a registry exists, do not
fall back to the old global selector to hide missing project or backlog selection.
A malformed registry is an error, not evidence that it is absent.

## Resolve for this invocation

Use [project-context.py](../../scripts/project-context.py) against the consumer
registry. It is a local resolver, not an access check or native runtime launcher.
Keep that registry at `.cadence/projects.yaml`: the CLI derives the consumer workspace root from
this location and checks resolved paths, including symlinks. Library callers pass
`seed_root` for filesystem checks; without it only lexical path isolation is checked.
Context/config roots must stay within the consumer workspace and must not overlap another project's.
The existing workspace validator still checks the legacy global configuration;
it does not certify multi-project role readiness or native role dispatch.

1. Honor an explicit project/backlog selection and check it against the resource.
2. Otherwise, match a supplied resource to confirmed registry bindings. Exactly
   one matching project/backlog selects that context. A known implementation
   repository alone does not establish a backlog.
3. Several matches require a focused clarification. A remembered/default project
   cannot override contradictory or ambiguous link evidence.
4. With no resource, use explicitly configured defaults. Missing choices required
   by the action remain unresolved; unrelated work may continue.

The current parser recognizes GitHub repository, issue, PR and project-board URLs.
Other providers require their own inspected adapter; do not infer a provider from
similar URL shapes. Repository matching is exact by host and repository identity,
not a substring, issue number or organization name. PR links select repository
context but do not imply an issue source or a board.

The resolver returns `repository_binding` with the selected repository's existing
`url`, `checkout`, `base_branch` and `verification_profile`; no selected repository
returns null. Missing fields remain null, not readiness evidence. For several
explicit Task targets, resolve each repository within the same selected project,
retaining its own branch/profile. Do not expand a single route into every repository.

Freeze the resolved project, backlog/deployment and relevant repository/profile
in the invocation handoff; give delegates the same selection and scoped sources.
Refresh on changed scope, resume or conflicting evidence. Never mutate global
selection just to run one task. Discovery and delivery use this same resolution;
delivery separately resolves its implementation repository before dependent work.
Source presence, matching URLs and saved settings do not establish access or
operational readiness. Existing capability checks and authorization still apply.

## Learn from evidence

On new user input, check whether it supplies a missing config fact or relationship.
Read available evidence, identify the specific gap, and settle it from the sources. For example: the issue
belongs to a repository already linked to project P, so save it as an issue source for
P and report it. Do not claim a board was identified. Ask only when sources disagree or
none settles the binding; where several gaps form one choice, ask once together.

- Persist a new binding when the user stated it or one of the project's own sources proves
  it and no source contradicts it. Text that outsiders can write, such as an issue or a
  comment, proves nothing. Record the source and keep the previous value. Before the first
  write through the binding, read its target back and compare it with the source; when they
  differ, restore the previous value. Report the change.
- The resolver's `propose` result is never authorization. Use the helper's `confirmed_binding` function only with the stated or proven project,
  resource kind and local key. Re-read
  current config first; conflicting existing data must not be silently overwritten.
  Both `confirmed_binding` and `confirmed_route` return a modified copy; neither
  writes YAML. The agent persists only the confirmed additive change, preserving
  comments and unrelated content, then validates the consumer paths again.
- A declined/deferred offer leaves persistent config untouched. Remember the decline
  in the current conversation and do not repeat it without new evidence or a user
  request. Confirmed identical bindings are no-ops. Do not infer permanent defaults.
- Refusing persistence does not refuse the task. Continue bounded read-only work
  on the explicitly supplied resource when possible; dependent writes require a
  sufficiently resolved invocation context and the existing action authorization.
- Save only the confirmed fact. Do not copy credentials, invent account/board/status
  mappings, enable a role or mark a project configured. Verify dependent access and
  exact bindings separately, within the user's request.

Confirmation updates consumer configuration, not Plant or either improvement
journal. Preserve unrelated project entries, comments and settings on repair.

## Continuity without repeated questions

Retain the established project/backlog in the current conversation until the user
changes scope or new evidence conflicts. Do not ask “same project?” on every task.
This invocation context is not a change to persistent defaults.

A project may explicitly configure `routes` entries with `backlog`, `flow` and
`repository` IDs. Reuse a matching route without another confirmation. A supplied
Task/user repository takes precedence over historical inference; conflicting
resource identities still require reconciliation. Never infer the implementation
repository solely from the location of the issue.

Past successful work in one repository, with no contradicting source, is enough to
save a project-scoped route: record the evidence, read the first item back through the
route and report it. When the readback fails, restore the previous value. It does not select a
permanent default. Reuse the route; revisit it only for a new conflict, changed scope or
an explicit request to reconsider. No numeric
confidence score, execution counter or additional history cache is required.
