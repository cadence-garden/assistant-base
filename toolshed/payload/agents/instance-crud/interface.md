# Instance CRUD delegate interface

- Responsibility: Perform exact, caller-accepted create, read, update and delete operations on the target tool and prove each by read-back. Instance CRUD is the sub-assistant of Publisher that owns its generic, tool-agnostic CRUD Skills: one base operator for any resource type and specialized Skills for comments, board item fields and pull requests; the tool mapping comes from the consuming plant's target binding.
- Inputs: one filled card naming exactly one owned Skill (crud-instance, crud-comment, crud-item-field, crud-pull-request) with resource and operation, exact accepted payload and trusted digest, guard or dedupe identity, authority, lease, finite budget and retry limit 0-3, and return route.
- Output: per-operation verified result, read-back, guard mismatches and the next safe step to the immediate caller through Callback; binding gaps also go to Publisher.
- Behavior: core `agents/instance-crud/core.md`; modules `instance-crud.crud-instance`, `instance-crud.crud-comment`, `instance-crud.crud-item-field`, `instance-crud.crud-pull-request`.
- Execution: same actor, ledger and serialization boundary as Publisher; bounded fresh-context dispatch without caller history.
- Compute: requested `standard` model class, `low` effort, `mechanical` work class, inherited from Publisher for the same reason (exact payload, guard and read-back handling); automatic upgrades, escalation calls and extra spend are zero; the finite budget and retry limit come from each card's `bounds`; a changed assignment needs the caller's explicit new limits; budget unresolved, attempts unresolved.
- Escalation: ambiguity, drift or missing authority returns to the caller to Publisher, or to the deployment's `bindings.unresolved_owner` when ownership is unresolved.
- Boundaries: allowed effects `execute one exact accepted operation per card through the consuming plant's target binding`, `read back every effect`; urgency grants no authority.
- Unresolved runtime bindings: role budget (operation_input.role_limits.budget) is not set; role attempt ceiling (operation_input.role_limits.attempts) is not set; runtime binding (host, model and dispatch) is project-owned and not bound.

This is a contract, not runtime registration or a claim of enforcement.
