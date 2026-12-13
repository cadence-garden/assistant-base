# document-persist · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `document-persist.input.v1` / `document-persist.output.v1`. Filled by any caller Assistant (of any installed plant), or by the receiving Assistant for a manual one-time request, and sent to Publisher with context `document-persistence`. Definition only: executor and dispatch bindings need verification. Communication-envelope fields stay outside the strict assignment.

### Human-readable request · caller fills

| Question | Information to provide |
| --- | --- |
| What is needed, and why? | Which accepted document is saved and for which consumer-declared site |
| What work does this concern? | The exact document identity and destination (linked), its current revision or verified absence |
| What may be done? | One guarded save at that identity under the stated lease and limits; nothing else |
| What answer is expected? | Saved reference and revision with exact readback, or the blocked/uncertain receipt |
| Who receives the answer? | The named immediate caller and its checkpoint |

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

Envelope per Request:

| Field | Required | Meaning |
| --- | --- | --- |
| `request_id` | yes | Stable; retries keep it |
| `upstream_request_id` | yes (or null) | Correlation to the caller's own request |
| `initiator` | yes | Kind `Flow\|Assistant`, reference, run/step, actual source issue; a Flow initiator is provenance only, and `callback.caller` must be an Assistant (otherwise `blocked`, `caller_not_assistant`) |
| `recipient` | yes | `publisher` with a verified `document-persistence` dispatch binding |
| `target_skill` | yes | `{id: document-persist, revision, contract_revision}` |
| `preset_ref` | yes (or null for manual) | Caller-owned preset and revision |
| `operation_input` | yes | Fields below |
| `sources` | yes | Accepted source/content revisions (`provenance`) |
| `authority` | yes | Scoped write authority for this one save |
| `bounds` | yes | `{budget, attempts, runtime_binding, fallback_owner}`; finite |
| `callback` | yes | Immediate return destination (`return_destination`), correlation, allowed continuation |
| `urgency` | no | 1–10 or unknown with source |

`operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `assignment` | yes | Strict: exactly `apiVersion: 1`, `kind: document-persistence`, nonempty `site`, `caller {role, runId}`, `target {identity, destination, provider, account}`, explicit `expectedRevision` (null or nonempty), exact string `content`, nonempty `policyRef`, `leaseId`; no other keys |
| `expected_digest` | yes | Separate SHA-256 `fingerprint` over sorted keys, ordered arrays, UTF-8 JSON; never from document or source content |
| `dispatch_policy` | yes | Separately trusted `{apiVersion: 1, allowedCallers, allowedSites}` |
| `provenance` | yes | Accepted source/content revisions and accepted-content evidence; no secret-bearing links |
| `capabilities` | yes | Actual Publisher dispatch, reviewed adapter (`read`, `compareAndSave`), trusted `authorize`, durable `saveReceipt` destination, account/binding, live serialized lease, atomic revision guard; tree parent/source/hash guards if selected |
| `batch` | no | Only when selected: `document-batch-persistence` envelope with initial expected revision and ordered `{id, beforeDigest, expectedDocument}` plus the same site/caller/target/policy/lease (run by Assistant Base `persistDocumentBatches`) and a separate digest |

## Callback (OUT)

Per Callback:

| Field | Meaning |
| --- | --- |
| `request_id` | Same as the request |
| `outcome` | `accepted` (state `verified`) · `partial` / `blocked` · `failed` / `unexpected` (state `uncertain`) |
| `operation_output.state`, `.verified` | `verified` + `true`; or `blocked` / `uncertain` + `false` with `reason`, `detail` |
| `operation_output.reference`, `.revision`, `.assignmentDigest` | Actual saved values |
| `operation_output.execution` | Always `deterministic-adapter`: the result of Assistant Base `persistDocument`. Any other marker, or a result the helper did not produce, is not accepted |
| `operation_output.identity`, `.destination`, `.draft` | When present; early failure may omit them (absence preserved) |
| `operation_output.recovered` | `true` only for observed exact-content recovery without a write |
| `evidence` | Exact read-back of saved bytes and revision; durable write-intent and result receipts with digest, site, target |
| `recovery` | Failed/uncertain receipts, last verified checkpoint, next safe owner and action; runtime/model usage unknown unless observed |

Duplicate deliveries reconcile with receipts and current remote state; an exact verified save is reused without a write; differing human revisions stop for caller reconciliation. Silence is never a disposition.

## Validation

A missing, unknown or invalid field, an extra assignment key, a digest mismatch, or a missing or inapplicable policy returns `blocked` naming the fields; nothing is read or written. If the deterministic helper cannot run, the card returns `blocked` (`missing-document-capability`); it is never executed by the agent instead. A single-content card is never converted into a batch.

## Caller presets

Presets are caller-owned; their names live with the caller.

</details>
