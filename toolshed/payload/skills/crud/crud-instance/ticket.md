# crud-instance · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `crud-instance.input.v1` / `crud-instance.output.v1`. Ask Instance CRUD to perform one exact create/read/update/delete on any resource of the target tool and return verified read-back. Definition only: dispatch bindings require verification before execution.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What is needed, and why? | The exact change and its purpose |
| What work does this concern? | The exact resource (linked) and its container |
| What may be done? | One operation on that resource within the lease |
| What answer is expected? | Saved identity and read-back, or the precise gap |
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
| `initiator` | yes | Kind `Assistant` and reference; for a manual request the receiving Assistant, with the request recorded as provenance |
| `recipient` | yes | Instance CRUD (`instance-crud`) |
| `target_skill` | yes | `{id: crud-instance, revision, contract_revision}` |
| `preset_ref` | yes | Caller-owned preset and revision, or `none` for a manual request |
| `operation_input` | yes | Skill fields below |
| `sources` | yes | Source issue or run the change belongs to |
| `authority` | yes | Caller authorization reference |
| `bounds` | yes | `{budget` (finite), `attempts` (cap 0–3 and used count), `runtime_binding`, `fallback_owner}` |
| `callback` | yes | Immediate return destination and correlation |

Skill-specific `operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `resource` | yes | Resource type (issue, comment, label, assignee, milestone, relation, reaction, project item, branch reference …) |
| `operation` | yes | `create`, `read`, `update` or `delete` |
| `target` | yes | Exact resource identity and container, resolved through the consuming plant's target binding |
| `payload` | writes | Exact accepted bytes or values |
| `expected_sha256` | writes | Separately trusted digest of `payload` |
| `guard` | writes | Expected current state (body hash, value, status, `updated_at`) or verified absence for `create` |
| `dedupe_key` | writes | Stable key for the logical write, reused on retry |
| `authority.identity` | `delete` | Exact identity being removed (system-authored or explicitly authorized only) |
| `lease` | writes | Caller-granted write interval: owner, grant ID, target keys, expiry |
| `limits` | yes | Retry limit 0–3 and finite time/turn budget |

Issues are closed (with `state_reason`), not deleted. Labels are added/removed one by one; a label missing from the repository is a configuration gap, never created.

## Callback (OUT)

Per Callback.

| Field | Meaning |
| --- | --- |
| `request_id` | Echo of the request |
| `outcome` | `verified`, `already-matching`, `skipped-absent`, `partial`, `blocked`, `failed` or `uncertain` |
| `operation_output.resource_id`, `url` | Saved identity |
| `operation_output.readback` | Observed saved state (hash or values) compared with the payload |
| `operation_output.completed_steps` | For `partial`: the finished sub-steps |
| `evidence` | Read-back observation, `attempts`, `tool` actually used per the binding |
| `recovery` | `next_step` (reconcile, retry within limit, caller decision), binding gap if any, known and uncertain effects |

## Validation

- Every required field present and consistent; otherwise `blocked` naming the fields, nothing written, card returned unexecuted.
- The `payload` digest equals `expected_sha256` before writing.
- The lease is live and granted by the caller; account/target pairing is rechecked before the write.
- Duplicate replies reuse the saved disposition; silence is never a disposition.
- `verified` covers this write only, never the caller's acceptance.

## Caller presets

Callers own and fill their presets; same-owner presets: `crud-issue-write-v1`, `publisher-binding-save-v1`; Publisher's `publish-package-step-v1` for package steps.

</details>
