# Reconciliation

Read for an existing or partially configured consumer workspace.

## Repeated `/plant` runs

An existing or partially configured consumer workspace is reconciled in place. Read its selected
deployment, confirmed answers, explicit disabled/not-applicable choices, requirements
registry and generation records before asking questions. Compare these with the
installed manifest and changed template requirements; inspect only affected sources.
Reuse an intact pinned dependency and preserve project choices and authored content.
A repeat run does not implicitly reinstall, upgrade or restart configuration.

Create only outputs for requested customizations, actual durable work or confirmed
bindings; never fill absent optional files with empty templates. Existing behavioral files are entirely project-owned;
apply only the proven same-source link relocation allowed by [project-layer](project-layer.md).
Do not refresh their metadata, body, revision stamps or append generated blocks.
Other edits require a separate user request. Ask only for missing or conflicting decisions. Preserve uncertain edits
and report them; continue independent repairs. Recheck affected access evidence when
missing, stale or its target changed. Report additions, updates, preserved content
and unresolved requirements. Distinguish unread/inaccessible sources from checked
absence using the [requirements record](../docs/instances/templates/requirements-registry.template.md);
failed reads never establish missing configuration. Preserve existing records when
proposing a migration; unknown old evidence stays unknown. A rerun with no changes leaves files and generation
timestamps unchanged. A narrowly scoped repair does not reconfigure other roles.

## Project-layer reconciliation

Read [project-layer](project-layer.md) for direct package resolution and ownership.
Resolve existing additions without writes. Use `renderHostAdapters({consumer, runtimes, capabilityIds, check})` only for
requested native discovery; legacy mirrored integration remains compatibility
work. For requested retirement, preview `planRetirement({consumer, candidates, legacyGenerators, historicalPackages,
normalizeGeneratedBlocks, cleanupEmptyDirectories})`
and apply only its fresh verified plan through `applyRetirement({consumer, plan})`.
Preserve original authored bytes, additions, disabled-role choices and confirmed
compute overrides. Keep the declared local dependency in a development consumer workspace.
Report stale sources, retired paths and unprovable links without rewriting or
deleting authored project files. Explicit owner-proven empty scaffolds may be
retired under the project-layer contract; bookkeeping is removed last only after
every recorded output is eligible, checked missing or proven normalized with
no unresolved routing or custom ledger metadata. Authored outside bytes stay intact
and continue as package-context additions. Otherwise preserve the inventory.
Ownership-ledger observations do not establish body freshness. A file with an edited header or block is still preserved in full.

## Multi-project workspaces

Resolve the affected project through [project context](../docs/process/project-context.md)
before repairs. Preserve other projects, global defaults, declined suggestions and
confirmed routes. A newly observed resource is a proposal until confirmed. Do not
automatically migrate the legacy selector or copy product context across projects.

Original artifact admission and opt-in generated-block normalization follow
[project-layer proof](project-layer.md#original-artifact-proof). Preserve every
authored outside byte and unresolved routing; do not substitute a source cache for
installed links or remove bookkeeping needed by retained consumers.

Existing project-layer inventory is included in default retirement preview even
without a self-output or provider output. Its shared canonical original-renderer
proof must account for the complete original records/header; unknown or edited
metadata remains untouched. Absent inventory is never fabricated.

Empty directory cleanup is a separate opt-in, derived only from proven retired
file ancestors. Follow the guarded [cleanup contract](project-layer.md#optional-empty-directory-cleanup);
unrelated empty directories, authored data and changed directory evidence remain.

Conduct section normalization is derived from complete selected provider bytes,
not caller spans. Preserve interleaved authored bytes and report unmatched section
gaps. Surviving work-plan references retain the existing plan independently of
resolution/inventory; never rewrite user links or recreate an empty plan.
