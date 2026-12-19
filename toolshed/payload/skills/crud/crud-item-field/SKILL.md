---
name: crud-item-field
description: Called only by Publisher. Set one or more board fields of one item from exact caller-accepted values with current-value guards and settle read-back; selected for any board field write.
---

# crud-item-field


Card: [ticket.md](ticket.md)
Owner: Instance CRUD (`instance-crud`)
Invoked by: Publisher only, the sole writer; a card from any other caller returns `blocked` `route_through_publisher` and nothing is written.

The fast specialized path for board writes. It reuses the crud-instance contract and adds field guards, transition evidence for workflow fields and a settle read-back. The caller decides every value and validates every transition; this Skill only writes and verifies. An issue's open/closed state is never a substitute for a board Status.

## Metadata

| Setting | Value |
| --- | --- |
| Level | Skill (catalog, mechanical; specialization of crud-instance) |
| Compute | work class `mechanical` · model class `standard` · effort `low`; no automatic escalation |
| Owner | Instance CRUD (`instance-crud`) under Publisher |
| Execution | One item per card; at most the binding's `limits.max_field_mutations` field mutations per request (1 when unset) |
| Retries | Caller limit 0–3, only after read-back proves absence or safe idempotency |
| Status | `planned` (runtime dispatch unverified) |

## Inputs and prerequisites

IN is the filled card ([ticket.md](ticket.md)): `item`, `project`, `fields` (field → exact value), `transition_ref` for every field the binding lists in `conventions.workflow_fields`, `guard` (expected current value per field), `authority` (explicit for every field in `conventions.gated_fields`), `lease`, `limits`, return route. Prerequisites: the consuming plant's target binding (field and option IDs, settle interval, `conventions.workflow_fields`, `conventions.gated_fields`, `conventions.owner_set_fields`, `limits.max_field_mutations`).

A missing required input, an unknown field or option, or a gated field without explicit authority returns `blocked` naming the fields; nothing is written. More field mutations than `limits.max_field_mutations` returns `blocked`; the caller splits the request.

## Procedure

1. **Validate** item, field map, `transition_ref` (role, item type, from → to, holds) for each workflow field, authority, lease and limits. Never create a field or option. `transition_ref` is caller-asserted until a canonical transition matrix exists (known limit).
2. **Resolve** field and option identities by option ID from the target binding (the name is only a cross-check). If the item is not on the project, adding it is a crud-instance operation.
3. **Guard.** Read current values. Each workflow field must equal the validated `from`; other fields must equal their declared current values. A field already at the target value is `already-matching`. Never overwrite a field in `conventions.owner_set_fields` unless the guard names that exact current value. Never clear a value unless the payload names that exact clear; `0` is a value, not a clear. A multi-select write carries the full intended set and its guard compares the full current set. An optional field confirmed absent from the project is `skipped-absent`.
4. **Write** one bound mutation per field, at most `limits.max_field_mutations` per request (1 when unset), then re-read.
5. **Read back** after the binding's settle interval (automation can flip fields); a flipped value is reset once to the accepted value and reported as `reset_after_flip`.
6. **Return** per-field outcome and observed values.

```mermaid
flowchart TD
  A["Filled crud-item-field card"] --> B{"Fields, options, authority, transition evidence valid?"}
  B -->|No| X["blocked with field names"]
  B -->|Yes| C["Resolve IDs from binding; read current values"]
  C --> D{"Guards match?"}
  D -->|Drift| X
  D -->|Equal| V["already-matching"]
  D -->|Yes| E["Write fields (max per binding limit)"]
  E --> F["Settle read; reset one automation flip"]
  F --> Z["Return per-field outcome"]
  V --> Z
  X --> Z
```

## Effects and completion

OUT per field: `name`, `outcome` = `written` | `already-matching` | `skipped-absent` | `blocked` | `failed` | `uncertain`, `observed_value` after the settle read, `reset_after_flip`; plus `attempts`, `tool`, `next_step`. The request outcome is `partial` when some fields are written and others are not. The settle read-back is the evidence; it covers these writes only, never the caller's workflow acceptance.

## Owner handoffs

| Situation | Who |
| --- | --- |
| Binding lacks a field or option mapping | Publisher → publisher-target-setup ([SKILL.md](../../publisher/publisher-target-setup/SKILL.md)), `publisher-binding-refresh-v1` |
| Item not on the project; labels; body | Same owner → crud-instance ([SKILL.md](../crud-instance/SKILL.md)) before step 4 |
| Drift, invalid transition, missing authority | The immediate caller |
| More mutations than the binding limit, or dependent writes | The caller splits, or publication-execute |

## Recovery

An uncertain field write is reconciled by re-reading the field before any retry; retry only when the value is proven unchanged and within the caller's limit (0–3). A second automation flip after the one reset returns `uncertain` to the caller. An expired or foreign lease is never taken over.

## Caller presets

Callers own and fill their presets; same-owner preset named by the owner: `crud-issue-fields-v1` (the fields the binding names for an item created by a plant-supplied `crud-issue-<type>` Skill); Publisher's `publish-package-step-v1` fills this card for one package step of publication-execute.
