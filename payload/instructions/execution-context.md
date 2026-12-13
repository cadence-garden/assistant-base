---
description: Route named invocation contexts through small catalogs without inventing dispatch
alwaysApply: true
---

# Scoped context routing

For a skill invocation or explicit named flow/context, resolve its exact canonical
ID through the owning package task-discovery map. Read only its
skill/context dossier and relevant role catalog; do not load the full machine
manifest, relationship inventory or every role. Use `resolveContext({consumer, capabilityId, roleId, flowId})` from the selected
Plant composition, supplying only applicable IDs. Read package descriptors first
and existing applicable consumer additions last; missing optional wrappers are normal.

Separate work-item type, activity, named execution context and runtime discovery.
An object such as `bug` alone cannot choose report, refinement or recheck. Unknown
IDs, conflicting aliases and missing role/activity choices remain explicit gaps
before dependent dispatch. Preserve invocation parameters and confirmed context IDs.

A catalog relationship is source evidence, not a new call or live execution proof.
Follow the canonical step's prerequisites, ordering and human gates. Consuming a
Dev/QA artifact does not summon those roles. Planned entries do not become active;
Design profiles retain existing behavior. Load conditional rules only on their
stated trigger, while retaining truly universal rules from the active entrypoint.

For an explicit agent/flow test or inherited `execution_mode: test` envelope,
apply the shared test contract
before dependent work. Preserve business IDs; missing child mode or unknown
context blocks the test. A test flag does not establish native tool denial.
