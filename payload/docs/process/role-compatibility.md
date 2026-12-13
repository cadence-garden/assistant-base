# Existing role compatibility

Loaded on `role.compatibility`: dispatching to an established role that has no
explicit interface. Part of [choose the execution boundary](assistant-execution.md).

This rollout does not migrate every established role. Before choosing compact
parent context, inspect its metadata for an explicit interface and any required
extension interfaces. For an established role lacking them, the caller may
explicitly choose the complete established role/task contract through resolveRole,
preserving the caller-selected shared profile and every applicable semantic context.
The role representation stays legacy; the shared baseline may remain contextual.
Then use the established bounded dispatch route. Report that this role still costs
legacy role/task context in its parent; do not describe it as a
compact interface or fabricate one. The child loads its own complete applicable
contracts from a bounded fresh handoff. No full parent history, silent retiering,
lost constraints or skipped review follows from compatibility.

This is a deliberate compatibility choice for an existing definition, not an
automatic fallback from resolveInterface errors and not completion of a newly
authored incomplete assistant. Unknown roles, integrity errors, missing required
resources/bindings and authority failures stay blocked. A malformed or corrupt
interface must be repaired; it must not trigger legacy fallback. Newly created
assistants follow role-create's complete core/map/modules/interface contract.
