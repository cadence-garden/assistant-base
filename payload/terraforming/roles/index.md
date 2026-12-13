# Role requirement index

Assistant Base ships no process roles. Each role's project
prerequisites come from the package that owns it: read that role's delegate
interface (`agents/<role-id>/interface.md`, "Unresolved runtime bindings") and the
configuration example its package provides. For example, QA, Designer and Product
Owner are owned by `@cadence-garden/scrum-core`; Publisher, Researcher and
Reviewer by `@cadence-garden/assistant-base/toolshed`.

Use only the selected role's requirements; do not load every role. Required config
sections may contain confirmed empty lists; do not invent decisions, people or
financial data. Delegates inherit the parent's project values: do not ask the user to
re-enter them for every delegate.

Role catalog membership is not evidence of an implemented flow. Consult the acting
role's contract when enabling a capability; an unspecified prerequisite stays an
open requirement rather than becoming an invented default.
