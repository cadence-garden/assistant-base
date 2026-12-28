# Question escalation card

Public contract: Cadence Patterns 0.6.0
`cadence-patterns/templates/question-card.md` and `cadence-patterns/patterns/20-question-climbs-the-owner-chain.md`.
Validate with `cadence-assistant-base ticket-check <card.json> cards/question-card.md`.

<!-- ticket-check: no-paths -->

## Request · asker fills

| Field | Required | Contract |
| --- | --- | --- |
| request_id | yes | Stable question identity; unchanged on every hop |
| correlation_id | yes | The run's root request ID (as); unchanged on every hop |
| upstream_request_id | yes | The asker's own open request ID |
| origin | yes | role, issue, run, step, item, session reference, checkpoint_ref |
| question | yes | One question in plain language |
| kind | yes | decision, preference, fact or access |
| area | yes | Area the question belongs to |
| holding | yes | blocked_step, checkpoint_ref, wake_event, continues_meanwhile, optional answer_by (ISO 8601 time) |
| sources_checked | yes | Non-empty list of source, state (read, absent, inaccessible, unread), finding |
| options | when kind is decision or preference | Two or more options with consequences, optional hybrid; none for fact or access |
| preset | yes | Receiving owner, preset reference and revision |
| recommendation | yes | Recommended answer and reason, or `none` with the reason for a pure fact question |
| stub_if_unanswered | no | Stub the asker would use; defaults to none (the step stays held) |
| dedup_key | yes | sha256 of item, area and the question lowercased with whitespace collapsed; the deterministic candidate, and the receiving owner may also link by meaning |
| callback | no | Defaults to required: true, return_to the asker, continuation the blocked_step |
| urgency | no | 1 to 10 with source and reason; defaults to unknown |

## Reply · answering owner fills

| Field | Required | Contract |
| --- | --- | --- |
| outcome | yes | answered, forwarded-up, escalated-to-human or returned-unexecuted |
| chain | yes | Hop list, append-only |
| additions | when forwarded | Append-only per-level context |
| answer | when answered | decided_by, level, basis, authority_source, reversible, how_to_undo, answered_at, revision, supersedes |
| human_escalation | when escalated | item, mark, publisher_receipt, raised_at |
| answer_notes | when answered | Per hop on the way down: by, at, adopted, note |
| missing_fields | when returned-unexecuted | Exact missing or invalid field names |
| answer_history | when an answer was replaced | Earlier answers, unchanged |
| linked_askers | when deduplicated | request_id, return_to, checkpoint_ref, linked_at; linked_by_judgement and reason when linked by meaning |
| red_reason | when a red item | merge, release, security, irreversible, external, money or authority; answered only through human_escalation |
