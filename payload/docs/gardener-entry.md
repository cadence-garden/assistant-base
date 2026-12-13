# Task discovery

The user's Gardener selects capabilities from ordinary intent. Read the installed
package's `capabilities()` metadata: identity, description, actor, entry and
prerequisites. This metadata proves availability only. Check project bindings,
authority and runtime access before execution.

Load shared baseline and project context, then only the selected task's contract.
`context(id)` describes bounded package references without reading or executing
them. Resolve effective selected context through the consumer-aware methods below. Follow conditional links in that contract when its task needs them.
Authoring contracts stay dormant during ordinary process execution. A request to
create an assistant loads authoring; a request to conduct a meeting loads that
process's meeting contract.

Use `resolveContext({consumer, capabilityId: id, roleId, flowId})` for the selected
identity, supplying only applicable IDs. It returns owner/path/absolute/layer
descriptors, not loaded content. Read package contracts and existing applicable
consumer additions last. `resolveConduct({consumer})` supplies the shared baseline;
`resolveRole({consumer, roleId, capabilityId, flowId})` supplies selected role context.
Missing optional project additions or native wrappers are normal. First entry
creates no mirror tree, empty defaults, work plan, retro journals or config templates;
persist only actual requested customization, work or confirmed bindings.
Use `projectAdditions: [{path, capabilityId?, roleId?, flowId?}]` for confirmed
non-mirrored additions. The resolver automatically checks only the consumer entry,
shared-conduct route and mirrored selected resource paths; it does not scan arbitrary
role configuration. `capabilityId` selects a task; `flowId` only scopes additions.
Specialists receive their bounded contract and confirmed prerequisites. A discovery
entry grants no dispatch or publication authority. Missing tools remain explicit.

For actor selection or configuration, resolve `entrypoint("roles")` and
read the role index's exact abstract/configuration references. Do not preload every
role. The chosen task names its acting role and conditional case; native dispatch
and configured project authority are checked separately. Dependency-owned actors
retain their authoritative resource owner just as skills do.

Resolve advertised schema/template directory entrypoints with `entrypoint(key)`.
`manifest().entrypointOwners` identifies each authoritative owner; inherited entries
retain their dependency owner even when a process supplies files under the same
directory prefix. `resource(path, owner)` is the equivalent explicit lookup.
An unqualified directory spanning several owners remains ambiguous.

Assistant entry uses the [contextual conduct API](process/contextual-conduct.md),
the default; `profile: 'legacy'` is an explicit opt-out. Consuming a package does not activate a role. Before every applicable
operation, resolve its semantic modules, then read applicable project additions.
Parent dispatch uses an explicit delegate interface; children load their own behavior.
