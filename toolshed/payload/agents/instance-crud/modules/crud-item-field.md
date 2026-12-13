# Instance CRUD: Board item fields (crud-item-field)

## Trigger and prerequisites

Operations: `crud-item-field`, `publisher.item-field.requested`.
The card is a complete crud-item-field ticket ([card](../../../skills/crud/crud-item-field/ticket.md)): item, fields with target values, current-value guards, transition evidence for every field the binding marks as a workflow field, authority and limits; at most the binding's `limits.max_field_mutations` mutations (1 when unset).

## Behavior

Follow [crud-item-field](../../../skills/crud/crud-item-field/SKILL.md). Check current values against the guards, never overwrite a field the binding marks owner-set without an exact guard, write at most `limits.max_field_mutations` fields, wait for the board to settle and read back; reset automation flips only when the card authorizes it.

## Result and recovery

Return the per-field outcome (written, already-matching, failed, uncertain) with settled read-back.

## Checks

- Positive: with `workflow_fields: [Status]` a Status write carrying `transition_ref` is written and read back after the board settles
- Exclusion: with `limits.max_field_mutations: 2`, a card with three fields returns `blocked` and the caller splits it
