# Role configuration and context

Portable role behavior is owned by the selected Plant composition. Consumer
facts, customizations and confirmed operational bindings remain project-owned.
A role can execute from package context without a generated config, manifest,
instance tree or native profile.

## Resolve the acting role

Select the capability and its acting-role identity from discovery metadata. Use
`resolveRole({consumer, roleId, capabilityId, flowId})` with only applicable IDs;
use `resolveContext` for the task and `resolveConduct` for common behavior. Read
returned descriptors in order: package resources retain authoritative owner/path,
then applicable existing project additions load last. Resolve only the acting role
and the case needed by the selected task. Additional roles load when a documented
step delegates; reading a role does not dispatch it.

Optional authored `.cadence/roles/{id}/config.yaml`, role context/manifest files,
reference shelves and mirrored additions remain supported. Missing optional files
are normal. Do not substitute a template for an actual instance or generate empty
files on first entry. Consumer additions govern project decisions within their
scope; they do not silently override mandatory permissions, reviews or task gates.
Resolve conflicting instructions before effects.

## Configure only requested changes

Persist role customizations or confirmed bindings when the requested work needs
them. Use the selected schema/template as an authoring aid, not a mandatory default
output. Keep identity, product facts, decisions, constraints, external references,
output requirements and scoped delegation policy distinct. Not every role needs
every section. Resolve referenced deployment, tracker or documentation bindings
only for tasks that require them; no tracker or iteration is a universal role input.

Package examples under [role configuration](../../.cadence/roles/README.md) are not
consumer configuration. Preserve existing authored overrides and history; do not
copy portable role implementations into project files. Consumer configuration
paths resolve under the consumer root, never inside installed resources.

## Dispatch and native adapters

Follow documented delegation sites, role responsibilities and human gates.
Required runtime/tool capability and authority must be verified before effects.
Native discovery wrappers and role profiles are explicit host-integration opt-in;
an available authorized dispatch mechanism may consume resolved package context
directly. Never infer dispatch support or effective model/effort from a file.
Generate a native binding only when requested with confirmed host settings, and
preserve unowned files. A running session is not retiered by reading role context.

For new portable behavior, use the selected role-authoring contract. For a project
customization, keep only the actual additions in consumer-owned storage. Reference
[project layer](../../terraforming/project-layer.md),
[runtime setup](../../terraforming/runtime-setup.md) and
[role references](../../docs/process/role-references.md) for the relevant operation.
