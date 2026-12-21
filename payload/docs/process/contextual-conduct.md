# Contextual assistant loading

Contextual loading is the default wherever the composition
declares a contextual profile. `resolveConduct({consumer})`, `resolveContext` and
`resolveRole` then return the assistant core plus the role's own layers; callers
select explicit semantic `contexts` before operations. `profile: 'legacy'` is an
explicit opt-out for one release; it too loads `instructions/assistant-core.md`
first. A composition with no contextual profile keeps legacy loading. The resolver returns descriptors; it never loads them into a host,
performs business effects, activates a role or silently changes a deployment.

```js
const entry = plant.resolveConduct({consumer, profile: 'contextual'});
const authoring = plant.resolveContext({consumer, capabilityId: 'role-create',
  profile: 'contextual', contexts: ['authoring', 'execution', 'storage']});
const parent = plant.resolveInterface({consumer, roleId: 'author'});
// The child resolves its own role/capability and all applicable operation contexts.
```

Select all contexts that apply, including conditional branches encountered later.
`contexts` accept catalog module IDs or exact declared semantic trigger IDs; no
English keyword heuristic chooses authority or bypasses a requirement. Unknown
IDs fail. Transitive `requires` load before their dependants. No loaded-set cache
is kept: resolve again after a source change, continuation or context loss. The
response's `contextProfile` includes `id`, `version`, `revision`, `catalog`,
`selected`, requested `contexts` and `legacyOwners`. A role that only named roles may
call declares them in its catalog entry (`"callers": ["publisher"]`); `catalog` then
repeats `callers` on each of that role's modules. It is a declaration for the reader,
not an access check. This is resolution evidence,
not a receipt proving a host read or obeyed those resources.

## Package declaration and composition

`resource-catalog.json` may declare `contextualConduct` against
[the v1 schema](../../schemas/contextual-conduct.schema.json):

```json
{"version":1,"core":["instructions/assistant-core.md"],"modules":[
  {"id":"writing","triggers":["artifact.write"],
   "resources":["instructions/project-storage.md"],"requires":[]}
]}
```

Every core and module resource must be allowlisted in its authoritative owner.
The builder validates the declaration before replacing its output. The runtime
validates duplicate IDs, unknown dependencies, cycles, paths and selected content
integrity. Module IDs are unique across a composition; conflicting owners fail.
Dependencies resolve within their owner's declaration. An unconverted package
keeps its complete legacy baseline and ordinary context; `legacyOwners` makes
that compatibility cost explicit. No process rules are inferred or discarded.
An entirely unconverted composition rejects the contextual profile.

`manifest().contextualOwners` provides composed owner/version/profile declarations
and legacy references. `role.interface` is an optional nonempty resource list.
`resolveInterface` requires it and loads that interface instead of the role entry,
context or delegation implementation. Role extensions may declare their own
`interface`; an extension with context/delegation but no interface blocks interface
resolution until its owner supplies one. Existing mirrored local role constraints
remain last even when their package behavior is deferred. It does not imply dispatch. Existing roles
without an interface remain fully compatible with `resolveRole`, but cannot be
silently treated as compact delegates through the interface API. Established
roles may use the explicit [legacy compatibility route](role-compatibility.md),
loading their full selected role/task contract in the parent while preserving
the selected shared profile and all applicable contexts, without claiming a
compact interface. This does not relax fresh bounded dispatch or failure gates.

## Consumer precedence and required context

Existing `AGENTS.md`, `.cadence/shared-conduct.md`, mirrored additions and confirmed
unscoped `projectAdditions` remain last, including mirrors of legacy baseline files that
contextual loading deferred. This conservative behavior prevents a migration from
silently dropping local constraints. Last means above every package text and below the
garden's laws, as they stand in this garden with any change its owner made knowingly.
Consumers seeking further reduction must explicitly classify their own additions; no
historical document is rewritten.

An addition may contain `path`, `capabilityId`, `roleId`, `flowId`, `contexts` and
`required`. Identity filters combine with AND; a nonempty `contexts` list matches
any requested semantic ID or selected module ID. Missing optional files remain
valid. A matching `required: true` file must exist, otherwise resolution fails
before returning any result. Required additions in a different declared scope do
not load. Consumer path, credential, symlink and hardlink protections still apply.
`projectContexts` supplies additional validated semantic IDs from an owning wrapper
solely for project-addition matching; it never selects or authorizes package modules.
The wrapper must resolve its own requirements before supplying those IDs.
The caller owns correct operation selection; this API cannot intercept unrelated
host tools or enforce that a caller resolves before effects.

## Acceptance and measurement

Verify empty entry, each operation, compound operations, missing prerequisites,
corrupt selected resources, legacy callers and composed packages. Inspect excluded
context as well as required context. Test parent interface and child body separately.
Test deterministic work, inline work and real isolated dispatch independently.
Schema/unit tests establish supported contracts, not native execution readiness.
Do not claim token savings from file sizes: measure fresh comparable host runs,
include parent/child/setup costs and disclose missing telemetry and sample limits.

## Capability-scoped representations

An established role may declare `contextual: {when: {capabilityIds, flowIds?},
entry, context, delegation, interface, contextMap}`. Explicit contextual callers
match the exact capability and, when present, exact flow identity together. A
missing or different identity retains the original complete role. This is an
explicit scoped migration, not fallback after validation failure. Capabilities
may independently declare `contextual: {entry, context}`; extensions retain their
original process contracts and interface requirements. Resolution reports
`roleRepresentation` separately from the selected shared profile.

The role contextMap is the budgeted v1 authoring map; its core must be exactly
the scoped entry and its modules must be registered unchanged in the owning
catalog. Build and runtime verify map integrity, required resources, registration
and core budgets. Select all applicable modules before effects, including later
operations; the resolver remains a descriptor API, not a tool interceptor.
A registered role module (`{role}.{task}` of a role with a context map) is
selected only while that role is resolved (named, or the capability's actor);
`resolveConduct` alone never loads a role's module without its core.
When a scoped role is selected for a capability, its map modules whose triggers
include that capability's exact ID load with its core, together with their
`requires` (Author, formerly Author,:
one module per owned Skill, named by the card). Other modules still need an
explicit context. Both original and selected task/role mirrored consumer additions apply last,
including during parent-interface dispatch. Optional absence remains valid.

A semantic module may declare optional `projectMirrors: [path, ...]` when splitting
an existing procedure. Each path must remain a registered safe resource of that
module's owning package. Validation fails closed for unknown or foreign paths.
Only the selected module closure checks these consumer-owned copies; it does not
load the old package bodies. Existing copies apply with other project additions
last and are deduplicated; absent optional copies create no files or obligation.
Required consumer additions still fail closed. Legacy calls are unchanged.

A process may declare an empty shared core to register only conditional modules;
this does not replace any dependency core or permit a scoped assistant core to
be empty. Existing legacy baseline resources remain available to legacy callers.
Prepare's shared mechanical roles accept the explicit process identity
`source-discovery-meeting` and its public capability alias `discovery-meeting-prepare`.
The caller supplies the actual selected flow identity; omission does not infer it.

## Derived roles (Base Assistant)

A role or capability built on an inheritable layer declares
`extends: {id, revision, patterns?}`. The resolver walks the parent chain from the
root (`base-assistant`)
to the leaf and adds each parent's core, its context map and the modules the
operation selects, after the shared baseline and before the task and role. Nothing
is copied into the role. Each parent's map is the v1 schema plus a `layer` block:
definition source and revision, prior revisions, default invocation triggers and
pinned Patterns. Every base descriptor carries its owner, `sha256:` revision and,
on the core, the pin status: `current`, `older` (a recorded prior revision; it
still loads) or an exact gap for an unknown revision. Missing parents, missing
maps or resources, integrity failures and cycles are reported as
`Base Assistant gap: …` before any context is returned. `patterns: "installed"`
requires the installed Public Patterns layer and, when present, the matching
Internal layer. Parent-interface dispatch is unchanged: the caller loads the
interface; the receiving role resolves its own chain.

A parent module may declare `when: {roleTrait: "<trait>:<value>"}`. It is selectable
only for a role whose catalog entry resolves that trait: its own value, else the
nearest value up its `extends` chain; a derived role overrides it by declaring its
own. The one trait today is `mindset` (`senior` or `leaf`, default `leaf`),
which gates `base-assistant.senior`.
A role without the trait that requests the module, or one of its operations, gets
the exact gap `unknown-module` (`error.code`, with module, role and resolved value)
and no module bytes load. The resolved traits are reported as `inheritance.traits`.

A role authored by `role-create`
may also carry an `authored` block in its map: request identity, skill and contract
revisions, authority, the `extends` pin, installed Patterns versions and every
loaded source with owner and `sha256:` revision. Like `layer`, it is an annotation:
conduct selection, build and the resolver validate the v1 profile without it.

## Core growth guard (budgets)

Optional v1 budget declares positive maxCoreBytes and maxCoreResources, and may
declare maxModuleBytes, which bounds each module's resources together. Build and
resolution fail when core source bytes/resource count or a module's bytes exceed
those chosen limits. role-create takes the budget from the ticket or the extended
map, never from the authored output, and defaults a new role to 4096/1/4096.
Each assistant selects its own justified budget; changes require placement and
owner review. Assistant Base currently chooses 4096 bytes and one core resource to allow
small safety clarification while keeping operation bodies in modules. This is a
source regression guard, never measured host context or token consumption. Legacy
profiles without budgets remain supported; new agent authoring supplies one.
