# Project fields and capability-scoped setup
Resolve existing project configuration and accessible evidence before asking for
missing choices. A successful read proves only that scoped read. Keep failed,
incomplete and denied reads distinct from verified absence; keep unchecked access
explicit. Never record credentials in configuration or evidence.

| Field | Required when | Verification |
|---|---|---|
| Project scope and owner | Every selected operation | Confirm intended workspace and authority |
| Process definition/policy | Process-dependent work | Resolve declared entry and relevant task contract |
| Implementation checkout/base | Code or change work | Read actual repository entry and conventions |
| Documentation/source scope | Selected capability reads documents | Verify exact source identity and bounded access |
| Output location | Durable results are produced | Confirm project-owned destination and write authority |
| Runtime bindings | Native discovery or delegate dispatch is used | Verify discovery and actual supported dispatch independently |
| Tracker account/repository | Tracker operations are selected | Verify intended account, target and selected permissions |
| Board fields/queue/type/state | Selected operation requires them | Read complete scoped metadata and map exact identities |
| Provider actions | Selected capability calls them | Resolve concrete bindings; unbound actions are unavailable |
| Iteration calendar | Declared process uses iterations | Resolve explicit dates/durations and field IDs |
| Estimation | Declared process uses estimates | Resolve unit, scale, eligibility and supported write capability |
| Human-review gate | Declared process uses a gate | Resolve trigger, removal authority and provider binding |
| Publication/change target | Selected output is published | Confirm exact destination, review policy, readback and authorization |

The [tracker schema](../schemas/tracker.schema.yaml) is conditional: event-driven
or tracker-free processes do not need sprint, milestone or taxonomy settings.
Examples are unresolved proposals, not project defaults. Selected roles add their
own bounded source, finite-limit, expected-revision and readiness requirements.

For backlog adapters use [project adapters](../docs/platform/project-adapters.md):
inspect metadata before content, propose mappings, apply authorized additive changes
and read back. Keep drivers, configuration and receipts in the consumer workspace.
On a multi-repository board choose and confirm one primary repository before content
analysis; partial reads do not prove absence. Other repositories remain untouched.

For optional views and iterations use [project views](../docs/platform/project-views.md).
Calendar definitions require explicit dates; a duration default does not authorize
provisioning. Grouping, readiness, queues and admission rules come from the selected
process. An event-driven process may explicitly use no iteration and no grouping.
Communication integrations are resolved only for requested communication work;
source access does not authorize sending or scheduling.
