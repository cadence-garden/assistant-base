# Instance CRUD: Universal CRUD (crud-instance)

## Trigger and prerequisites

Operations: `crud-instance`, `publisher.crud.requested`.
The card is a complete crud-instance ticket ([card](../../../skills/crud/crud-instance/ticket.md)): resource type and operation, exact accepted payload with trusted digest, guard (expected revision or current values) or dedupe identity, authority, lease, finite limits and return route.

## Behavior

Follow [crud-instance](../../../skills/crud/crud-instance/SKILL.md). Map the resource and operation through the consuming plant's target binding, check guards, execute once, read back. Serves any resource type, including issue writes for types without an aligned `crud-issue-<type>` Skill (then board fields through crud-item-field). An unmapped operation returns a binding gap.

## Result and recovery

Return the per-operation outcome, saved identity and read-back, or the guard mismatch or binding gap, to the immediate caller.

## Checks

- Positive: a `publisher.crud.requested` card for a resource with no specialized Skill resolves this module and executes once with read-back
- Exclusion: crud-instance never routes a card back to another Skill; an unmapped operation returns a binding gap
