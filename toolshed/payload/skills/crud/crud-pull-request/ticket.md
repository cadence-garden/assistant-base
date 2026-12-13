# crud-pull-request · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `publisher.crud-pull-request.input.v1` / `publisher.crud-pull-request.output.v1`. Ask Instance CRUD to create (draft), update or read one pull request, or submit one hosted review under a reviewer identity distinct from the author, verified by read-back. Publisher fills this card from the caller's composed content; the composing Assistant never fills it. Definition only: dispatch bindings require verification before execution.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What should happen? | `create` (draft), `update`, `read` or `review.submit` of one pull request |
| Which pull request? | Repository, head, base and committed head revision for a new one; the existing pull request and its expected revision otherwise |
| What content? | Accepted title/body, or review event and review body, with its digest |
| Which source? | The source issue identity the pull request serves |
| What may be done, and by when? | Authority, lease, finite limits and the return route |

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
| `upstream_request_id` | yes | The composing caller's request, or `null` |
| `initiator` | yes | Publisher; for a manual request the receiving Assistant, with provenance |
| `recipient` | yes | Instance CRUD (`instance-crud`) |
| `target_skill` | yes | `{id: crud-pull-request, revision, contract_revision}` |
| `preset_ref` | yes | Caller-owned preset and revision, or `none` for a manual request |
| `operation_input` | yes | Skill fields below |
| `sources` | yes | Source issue and the composing caller |
| `authority` | yes | Caller authorization and approval fingerprint |
| `bounds` | yes | `{budget` (finite), `attempts` (cap 0–3 and used count), `runtime_binding`, `fallback_owner}` |
| `callback` | yes | Immediate return destination and correlation |

Skill-specific `operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `operation` | yes | `create`, `update`, `read` or `review.submit`; anything else returns `blocked: missing_action` |
| `repository`, `head`, `base`, `head_revision` | create | The committed head revision must equal the observed head |
| `pull_request`, `expected_revision` | update, read, review.submit | Existing pull request and its expected (head) revision |
| `title`, `body`, `body_sha256` | create, update | Exact accepted bytes and separately trusted digest |
| `draft` | create | Create always opens a draft |
| `source_issue` | create | The issue identity the pull request serves |
| `review_event`, `review_body`, `review_sha256` | review.submit | `COMMENT`, `APPROVE` or `REQUEST_CHANGES` and exact accepted bytes |
| `dedupe_key` | yes | Embedded as `<!-- cadence-dedupe:<key> -->` in the body or review body |
| `lease` | writes | Caller-granted write interval |
| `limits` | yes | Retry limit 0–3 and finite budget |

The reviewer identity is optional in the consuming plant's target binding: none → `not_configured`, nothing submitted, no gap; equal to the author → `blocked` with a binding gap, nothing submitted. Forbidden: merge, close, ready transition, approve as author, push or force-push.

## Callback (OUT)

Per Callback.

| Field | Meaning |
| --- | --- |
| `request_id` | Echo of the request |
| `outcome` | `created`, `updated`, `reviewed`, `already-matching`, `not_configured`, `partial`, `blocked`, `failed` or `uncertain` |
| `operation_output` | `number`, `url`, `head`, `base`, `head_revision`, `draft`; for a review: reviewer identity, event, state, body hash |
| `evidence` | `readback` body or review body hash after the settle read, `attempts`, `tool` used |
| `recovery` | `next_step`; `binding_gap` (missing mapping or reviewer equal to author); known and uncertain effects |

## Validation

- Required fields for the operation present; otherwise `blocked` naming the fields, nothing written, card returned unexecuted.
- Digest equals the accepted bytes before writing; observed head equals `head_revision` on create.
- A merged or closed attempt is never replaced; an existing marker match is returned instead of writing.
- Duplicate replies reuse the saved disposition; silence is never a disposition.

## Caller presets

Callers own and fill their presets; Publisher fills this card, and `publish-package-step-v1` applies to package steps once adopted by publication-execute.

</details>
