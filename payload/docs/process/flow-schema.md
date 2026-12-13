# Flow definition contract
A process owns its event/queue triggers, states, roles, decisions and completion
criteria. Declare a stable flow ID, public entry, exact input/output shape, scoped
prerequisites, permitted effects, required human gates, failure handling and re-entry.
An event-driven flow can use a single trigger without phases or an iteration calendar.

Each decision records who owns it and its evidence; each edge names the accepted
result or explicit event that admits it. Keep activity, work-item type, lifecycle
state and native discovery distinct. Unknown inputs do not silently choose a branch.
Compensation/retry must preserve prior outcomes and exact identities. Refer to
[process policy](../tasks/process-policy.md) for process semantics and
[verification](flow-development.md) for independent acceptance evidence.
