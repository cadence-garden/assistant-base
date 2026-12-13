# publication-draft · Communication Ticket


Skill: [SKILL.md](SKILL.md)

Semantic pair `publication-draft.input.v1` / `publication-draft.output.v1`. Filled by any caller Assistant (of any installed plant) that explicitly assigns a draft, or by the receiving Assistant for a manual one-time request, and sent to Publisher. Local drafting only; no external writes. Definition only: executor and dispatch bindings need verification. Every filled card keeps a readable summary (text to draft and why, template and sources, local-only scope, expected draft and gaps, who accepts) above the structured fields.

## Request (IN)

Envelope per Request:

| Field | Required | Meaning |
| --- | --- | --- |
| `request_id` | yes | Stable; retries keep it |
| `upstream_request_id` | yes (or null) | Correlation to the caller's own request |
| `initiator` | yes | Kind `Flow\|Assistant`, reference, run/step, actual source issue; a Flow initiator is provenance only, and `callback.caller` must be an Assistant (otherwise `blocked`, `caller_not_assistant`) |
| `recipient` | yes | `publisher` (profile `publisher-drafting`) with a verified dispatch binding |
| `target_skill` | yes | `{id: publication-draft, revision, contract_revision}` |
| `preset_ref` | yes (or null for manual) | Caller-owned preset and revision |
| `operation_input` | yes | Fields below |
| `sources` | yes | Verified source facts and their provenance |
| `authority` | yes | Explicit draft assignment; grants no publication |
| `bounds` | yes | `{budget, attempts, runtime_binding, fallback_owner}`; finite |
| `callback` | yes | Immediate return destination, correlation, allowed continuation (caller acceptance) |
| `urgency` | no | 1–10 or unknown with source |

`operation_input`:

| Field | Required | Meaning |
| --- | --- | --- |
| `package_path` | yes | Absolute path under the ignored, untracked `artifact_root` |
| `expected_sha256` | yes | Trusted canonical digest, supplied on the card |
| `package.mode`, `package.profile` | yes | `draft`, `publisher-drafting` |
| `caller` | yes | `role`, `context`, `run_id`, `assignment_id`; `permitted_actions` empty |
| `payloads` | yes | Hashed template and source payloads under `artifact_root` |
| `draft.template_payload` | yes | Payload key of the template |
| `draft.source_payloads[]` | yes | Payload keys of verified sources |
| `draft.output_path` | yes | Absolute local path under `artifact_root` |
| `draft.acceptance_criteria[]` | yes | Caller-supplied criteria to observe |
| `operations` | yes | Must be empty |
| `provenance` | yes | Request origin; for a manual request, the user request |

## Callback (OUT)

Per Callback:

| Field | Meaning |
| --- | --- |
| `request_id` | Same as the request |
| `outcome` | `accepted` (status `completed`) · `partial` / `blocked` · `failed` / `unexpected` |
| `operation_output.status` | `completed\|partial\|blocked` |
| `operation_output.draft` | `path`, `sha256`, `template_sha256`, `source_hashes`, `acceptance_observations`; local only |
| `operation_output.runtime` | Requested and actual model/effort; unknown stays unknown |
| `evidence` | Recomputed hash of the written draft |
| `recovery` | `unresolved` gaps, `next_step` (caller acceptance, then a new execute package) |

A draft is never presented as published. Duplicate replies reuse the saved disposition; silence is never a disposition.

## Validation

A missing, unknown or invalid field, a digest mismatch, any operation or permitted action, or an output path outside `artifact_root` returns `blocked` naming the fields; nothing is written.

## Caller presets

Presets are caller-owned; their names live with the caller.
