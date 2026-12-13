# crud-comment · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `crud-comment.input.v1` / `crud-comment.output.v1`. Ask Instance CRUD to create, update, delete or verify one comment from exact accepted bytes, deduplicated by marker, with exact read-back. Definition only: dispatch bindings require verification before execution.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What is needed, and why? | The comment to publish and why |
| What work does this concern? | The exact item or PR (linked) |
| What may be done? | Create or update this one comment (or delete the named own comment) |
| What answer is expected? | Comment URL and exact read-back, or the precise gap |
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
| `target_skill` | yes | `{id: crud-comment, revision, contract_revision}` |
| `preset_ref` | yes | Caller-owned preset and revision, or `none` for a manual request |
| `operation_input` | yes | Skill fields below |
| `sources` | yes | Source issue or run the comment belongs to |
| `authority` | yes | Caller authorization reference |
| `bounds` | yes | `{budget` (finite), `attempts` (cap 0–3 and used count), `runtime_binding`, `fallback_owner}` |
| `callback` | yes | Immediate return destination and correlation |

Skill-specific `operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `target` | yes | Item or pull request identity |
| `operation` | yes | `create`, `update`, `delete` or `verify` |
| `body` | create, update | Exact accepted bytes, starting with the marker line, at most 65,536 characters |
| `expected_sha256` | create, update, verify | Separately trusted digest of the body (CRLF-normalised, one trailing newline ignored) |
| `marker` | yes | Stable hidden marker line (`<!-- cadence:… -->` or a caller-declared namespace); it, not the author, identifies a system comment |
| `guard` | create, update, delete | Marker absence (create), expected current body hash (update), exact comment ID (delete) |
| `comment_id` | delete; optional for verify | Exact comment identity |
| `lease` | writes | Caller-granted write interval |
| `limits` | yes | Retry limit 0–3 and finite budget |

Human (marker-less) comments are never edited or deleted. Pull request review comments are out of scope.

## Callback (OUT)

Per Callback.

| Field | Meaning |
| --- | --- |
| `request_id` | Echo of the request |
| `outcome` | `verified`, `already-matching`, `absent`, `drifted`, `blocked`, `failed` or `uncertain` (`absent`/`drifted` only for `verify`) |
| `operation_output.comment_id`, `url` | Saved identity |
| `operation_output.body_sha256` | Hash of the saved body; equals the accepted digest |
| `evidence` | Read-back comparison, `attempts`, `tool` used |
| `recovery` | `next_step`; `body_too_long` with length when blocked by size; known and uncertain effects |

## Validation

- Required fields present; otherwise `blocked` naming the fields, nothing written, card returned unexecuted.
- The body's first line is the declared marker; the body length is at most 65,536 characters.
- The body digest equals `expected_sha256` before writing.
- Duplicate replies reuse the saved disposition; silence is never a disposition.

## Caller presets

Callers own and fill their presets and declare their marker namespace; no same-owner preset applies; Publisher's `publish-package-step-v1` for package steps.

</details>
