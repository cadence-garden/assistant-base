# crud-item-field · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `crud-item-field.input.v1` / `crud-item-field.output.v1`. Ask Instance CRUD to set board fields of one item from exact values with guards and settle read-back. Definition only: dispatch bindings require verification before execution.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What is needed, and why? | Which fields change and why |
| What work does this concern? | The exact item (linked) and project |
| What may be done? | Only the named fields, within the stated authority |
| What answer is expected? | Per-field outcome and observed values |
| Who receives the answer? | The named immediate caller and its suspended checkpoint |

### Human-readable reply · receiver fills

| Question | Information to provide |
| --- | --- |
| What happened? | Result (including the explicit disposition), skipped work, block or failure in one clear sentence |
| What is ready? | Concrete outputs with descriptive evidence links; a plan or draft is not presented as done |
| What remains unresolved? | Missing information, withheld or blocked items and any partial effects |
| Who does what next? | Named owner and next action, distinguishing a recommendation from an action already taken |

Every filled request and reply keeps this readable summary visible above its collapsed agent block. Explain the useful result first; identifiers and machine fields alone do not satisfy the ticket. The summary and structured fields describe the same scope and outcome; conflicting versions block acceptance until reconciled.

<details><summary><strong>Agent contract</strong> (fields, validation and callback)</summary>

## Request (IN)

Envelope per Request; the receiver validates it before any effect.

| Field | Required | Meaning |
| --- | --- | --- |
| `request_id` | yes | Stable ID; retries keep it |
| `upstream_request_id` | yes | Parent request or `null` |
| `initiator` | yes | Kind `Assistant` and reference; for a manual request the receiving Assistant, with provenance |
| `recipient` | yes | Instance CRUD (`instance-crud`) |
| `target_skill` | yes | `{id: crud-item-field, revision, contract_revision}` |
| `preset_ref` | yes | Caller-owned preset and revision, or `none` for a manual request |
| `operation_input` | yes | Skill fields below |
| `sources` | yes | Source issue or run the change belongs to |
| `authority` | yes | Caller authorization reference |
| `bounds` | yes | `{budget` (finite), `attempts` (cap 0–3 and used count), `runtime_binding`, `fallback_owner}` |
| `callback` | yes | Immediate return destination and correlation |

Skill-specific `operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `item` | yes | Item identity |
| `project` | yes | Board identity |
| `fields` | yes | Map field name → exact value, at most the binding's `limits.max_field_mutations` mutations (1 when unset): option (resolved by option ID from the binding, name as cross-check), number (`0` is a value), text, or the full intended multi-select set; explicit `clear` only when intended |
| `transition_ref` | each field in `conventions.workflow_fields` | Saved role/type/from → to validation; caller-asserted until a canonical transition matrix exists |
| `guard` | yes | Expected current value per field |
| `authority.gated_fields` | gated fields | Explicit authority for every field in the binding's `conventions.gated_fields` |
| `lease` | yes | Caller-granted write interval |
| `limits` | yes | Retry limit 0–3 and finite budget |

Never creates a field or option, never clears without an explicit clear, never overwrites a field in `conventions.owner_set_fields` without a matching guard.

## Callback (OUT)

Per Callback.

| Field | Meaning |
| --- | --- |
| `request_id` | Echo of the request |
| `outcome` | Request level: `written`, `already-matching`, `partial`, `blocked`, `failed` or `uncertain` |
| `operation_output.fields[]` | Per field: `name`, `outcome` (`written`, `already-matching`, `skipped-absent`, `blocked`, `failed`, `uncertain`), `observed_value`, `reset_after_flip` |
| `evidence` | Settle read-back values, `attempts`, `tool` used |
| `recovery` | `next_step` (reconcile or caller decision); binding gap if any; known and uncertain effects |

## Validation

- Required fields present; otherwise `blocked` naming the fields, nothing written, card returned unexecuted.
- Every field and option exists in the binding; no more than `limits.max_field_mutations` mutations.
- Workflow fields carry `transition_ref`; gated fields carry explicit authority.
- Duplicate replies reuse the saved disposition; silence is never a disposition.

## Caller presets

Callers own and fill their presets; same-owner preset: `crud-issue-fields-v1`; Publisher's `publish-package-step-v1` for package steps.

</details>
