# First entry

Read for a new consumer workspace. Existing authored settings follow
[reconciliation](reconciliation.md).

1. Resolve the selected installed Plant composition from the explicit consumer
   root and verify its manifest/payload. Preserve an intentional pinned dependency.
2. Read [package context](project-layer.md) and [shared rules](shared-rules.md).
   Resolve package conduct and only the selected task/role context directly, then
   apply existing relevant consumer additions last.
3. Gather only requirements needed by the requested capability through
   [project fields](project-fields.md) and [role requirements](roles/index.md).
   Check authority and real tool access before effects. Missing optional local
   files are normal; do not generate placeholders to make a workspace look configured.
4. Persist actual requested customizations, work or confirmed bindings only when
   needed. First entry creates no wrapper tree, empty defaults, work plan, retro
   journals or configuration templates.
5. If explicitly requested, configure native host discovery/adapters through
   [runtime setup](runtime-setup.md), preserving the consumer's bootstrap and files.
   Native adapters are not prerequisites for direct package role execution.
6. Follow [verification](verification.md). Separate readable package context from
   actual dispatch/provider readiness. No first-entry publication or version change.

For explicitly requested native discovery, use
`renderHostAdapters({consumer, runtimes, capabilityIds, check})` from the selected
package API. Specify wanted runtimes and capabilities; `check: true` writes nothing.
It preserves authored existing adapters and does not create a mirrored behavior
tree or prove host adoption. Never run source-only
bootstrap inside an installed dependency.
