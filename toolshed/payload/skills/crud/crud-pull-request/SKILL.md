---
name: crud-pull-request
description: Called only by Publisher. Create (as draft), update or read one pull request, or submit one hosted review on it under a reviewer identity distinct from the author, from an exact caller-accepted payload verified by read-back; selected for any single pull request write or review.
---

# crud-pull-request


Card: [ticket.md](ticket.md)
Owner: Instance CRUD (`instance-crud`)
Invoked by: Publisher only, the sole writer; a card from any other caller returns `blocked` `route_through_publisher` and nothing is written.

A specialization of crud-instance for the pull request resource. **It does only the write:** it never writes code, commits or pushes, never judges readiness or review content, and never closes, marks ready, approves as the author or force-pushes; it merges only as `change.merge` with the caller's recorded approval. The caller owns code, content, review verdict, readiness, the merge decision and continuation. Content-owning Assistants compose the content and hand it to Publisher, which fills this card. Identities and the tool mapping come from the consuming plant's target binding.

## Metadata

| Setting | Value |
| --- | --- |
| Level | Skill (catalog, mechanical; specialization of crud-instance) |
| Compute | work class `mechanical` · model class `standard` · effort `low`; no automatic escalation (no content or review judgment) |
| Owner | Instance CRUD (`instance-crud`) under Publisher |
| Execution | One pull request operation or one review per card; packages go through publication-execute |
| Retries | Caller limit 0–3, only after read-back proves absence or safe idempotency |
| Status | `planned` (runtime dispatch unverified; adoption by publication-execute for its pull request package steps pending) |

## Inputs and prerequisites

IN is the filled card ([ticket.md](ticket.md)): `operation` (`create|update|read|review.submit|change.merge`); for `change.merge` the `pull_request`, `expected_head_sha`, `method` and `approval_ref` (the caller's recorded approval; the approval's identity differs from the author); for create `repository`, `head`, `base`, committed `head_revision`, `title`, `body`, `body_sha256`, `draft`, `source_issue`; for update/read the `pull_request` and `expected_revision` (plus accepted title/body and digest for update); for `review.submit` the `pull_request`, expected head revision, `review_event` (`COMMENT|APPROVE|REQUEST_CHANGES`), `review_body`, `review_sha256`; always `dedupe_key`, `authority`, `lease`, `limits`, return route. Prerequisite: the consuming plant's target binding (author identity; optional reviewer identity).

A missing or conflicting required input returns `blocked` naming the fields; nothing is written. An operation outside the vocabulary (close, ready transition, push, branch change) returns `blocked: missing_action`. `change.merge` is refused (`blocked`) when the pull request is closed, merged, at another head, or its approval reference is missing.

## Procedure

1. **Validate** the card and the operation vocabulary.
2. **Resolve identities** from the binding: the author for create/update; for `review.submit` the reviewer identity. No reviewer identity → `not_configured` (optional, not a gap; nothing submitted; the caller keeps its own review route). A configured reviewer identity equal to the pull request author (read in step 3) → `blocked` with a binding gap.
3. **Read and guard.** Create: the body carries `<!-- cadence-dedupe:<key> -->`; read open and closed pull requests for the exact head/base and match the marker; reuse a matching open draft at the expected head revision as `already-matching`; never replace a merged or closed attempt; create only when absence is proven; the observed head must equal `head_revision`. Update: compare expected revision, head and current values; drift returns to the caller. Review: read the author, head revision and existing reviews of the reviewer identity; a review carrying the same marker is `already-matching`.
4. **Write once** through crud-instance's low-level operations: create as draft, update title/body, submit the review under the reviewer identity, or merge at the guarded head with the packaged method; read back `merged: true` at that head.
5. **Read back** after the binding's settle interval (about 8 s on the GitHub binding, as an example): number, URL, head/base, head revision, draft state and body hash (byte-exact, CRLF-normalised, one trailing newline ignored), or for a review its author identity, event, state and body hash. Deterministic helper: not yet provided (gap); compute the normalised SHA-256 exactly as described.
6. **Return** the result to the immediate caller.

```mermaid
flowchart TD
  A["Publisher fills crud-pull-request card"] --> B{"Inputs valid; operation in vocabulary?"}
  B -->|No| X["blocked (fields or missing_action)"]
  B -->|Yes| I{"Review: reviewer identity configured?"}
  I -->|None| N["not_configured"]
  I -->|"Equals author"| G["blocked: binding gap"]
  I -->|"Distinct, or not a review"| C{"Create: absent? Update/review: revision matches?"}
  C -->|Existing match| V["already-matching"]
  C -->|Drift| X
  C -->|Yes| D["Write once via crud-instance operations"]
  D --> F["Read back after settle"]
  F --> Z["Return to caller"]
  V --> Z
  X --> Z
  G --> Z
  N --> Z
```

## Effects and completion

OUT: `status` = `created` | `updated` | `reviewed` | `already-matching` | `not_configured` | `partial` | `blocked` | `failed` | `uncertain`; `number`, `url`, `head`, `base`, `head_revision`, `draft`; for a review its identity, event, state and body hash; `readback`; `binding_gap`; `attempts`, `tool`, `next_step`. `created`, `updated` and `reviewed` cover this write only, never the caller's acceptance, readiness or merge decision.

## Owner handoffs

| Situation | Who |
| --- | --- |
| Binding lacks a mapping, or reviewer identity equals author | Publisher → publisher-target-setup ([SKILL.md](../../publisher/publisher-target-setup/SKILL.md)), `publisher-binding-refresh-v1` |
| The single write | Same owner → crud-instance ([SKILL.md](../crud-instance/SKILL.md)) low-level operations |
| Comment on the pull request | Caller's separate card → crud-comment ([SKILL.md](../crud-comment/SKILL.md)) |
| Evidence upload, multi-step package | publication-execute |
| Drift, missing authority, close/ready decisions, the merge decision itself | The immediate caller |

## Recovery

An uncertain create is reconciled by re-reading open and closed pull requests for the head/base and marker; an uncertain review by re-reading the reviewer's reviews for the marker. Retry only when absence is proven, within the caller's limit (0–3). A merged or closed attempt is never replaced. An expired or foreign lease is never taken over.

## Caller presets

Callers own and fill their presets; Publisher fills this card for composed content, and the tools preset `publish-package-step-v1` applies once publication-execute adopts this Skill for its pull request steps.
