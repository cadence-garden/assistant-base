---
name: crud-comment
description: Called only by Publisher. Create, update, delete or verify one comment on an item or pull request from exact caller-accepted bytes, deduplicated by a hidden marker and proven by exact read-back; selected for any single comment publication.
---

# crud-comment


Card: [ticket.md](ticket.md)
Owner: Instance CRUD (`instance-crud`)
Invoked by: Publisher only, the sole writer; a card from any other caller returns `blocked` `route_through_publisher` and nothing is written.

The fast specialized path for the most frequent publication effect: one comment on a target item or pull request. It reuses the crud-instance contract and adds comment guards. It publishes the caller's accepted bytes unchanged; it never reformats or composes text. Pull request review comments (line comments) are out of scope.

## Metadata

| Setting | Value |
| --- | --- |
| Level | Skill (catalog, mechanical; specialization of crud-instance) |
| Compute | work class `mechanical` · model class `standard` · effort `low`; no automatic escalation |
| Owner | Instance CRUD (`instance-crud`) under Publisher |
| Execution | One comment per card |
| Retries | Caller limit 0–3, only after read-back proves absence or safe idempotency |
| Status | `planned` (runtime dispatch unverified) |

## Inputs and prerequisites

IN is the filled card ([ticket.md](ticket.md)): `target` item or pull request, `operation` (`create|update|delete|verify`), accepted `body` bytes with a separately trusted `expected_sha256`, `marker`, `guard` (expected body hash for `update`, marker absence for `create`, exact comment ID for `delete`), `authority`, `lease`, `limits`, return route. The body starts with the hidden marker line (`<!-- cadence:… -->` or a caller-declared namespace) and is at most 65,536 characters.

A missing required input returns `blocked` naming the fields; nothing is written. A longer body returns `blocked` (`body_too_long`, with its length) so the caller splits it into separately marked comments (marker suffix `:part-<n>`); never a truncated post.

## Procedure

1. **Validate** target, operation, body, digest, marker position and length, authority, lease and limits.
2. **Find existing.** Read the complete thread (all pages). A system comment is identified by its marker line, never by author alone (the system and a human may share the configured account). A comment without a marker is human. The comment carrying the same marker and authored by the configured account is the existing identity; an identical body is `already-matching`.
3. **Write once.** `create` only when the marker is absent; `update` only a marker-identified comment whose current body hash equals the guard; `delete` only the named marker-identified comment. Never edit or delete a human comment. `verify` is read-only.
4. **Read back** the saved comment and compare its body byte-exact (CRLF-normalised, one trailing newline ignored) with the accepted bytes; check links render as plain Markdown links (no backtick-wrapped URLs). `verify` re-reads by ID (or by marker), compares body hash, target and marker, and returns `verified`, `absent` or `drifted`. Deterministic helper: not yet provided (gap); the normalised SHA-256 must be computed exactly as described.
5. **Return** comment ID/URL, body hash and outcome.

```mermaid
flowchart TD
  A["Filled crud-comment card"] --> B{"Inputs valid; body within limit?"}
  B -->|No| X["blocked (fields or body_too_long)"]
  B -->|Yes| C["Read full thread; find marker"]
  C --> D{"Marker present?"}
  D -->|"Same body"| V["already-matching"]
  D -->|"Different body, hash guard matches"| U["Update once"]
  D -->|"Hash guard drifted"| X
  D -->|Absent| W["Create once"]
  U --> R["Read back exact bytes"]
  W --> R
  R --> Z["Return ID, URL, hash, outcome"]
  V --> Z
  X --> Z
```

## Effects and completion

OUT: `status` = `verified` | `already-matching` | `absent` | `drifted` | `blocked` | `failed` | `uncertain` (`absent` and `drifted` only for `verify`); `comment_id`, `url`; `body_sha256` of the saved body (equals the accepted digest); `attempts`, `tool`; `next_step`. The read-back is the evidence. `verified` covers this comment only, never the caller's acceptance.

## Owner handoffs

| Situation | Who |
| --- | --- |
| Binding lacks a comment mapping | Publisher → publisher-target-setup ([SKILL.md](../../publisher/publisher-target-setup/SKILL.md)), `publisher-binding-refresh-v1` |
| Labels, issue body or other resources | Same owner → crud-instance ([SKILL.md](../crud-instance/SKILL.md)), separate card per effect |
| Board fields | Same owner → crud-item-field ([SKILL.md](../crud-item-field/SKILL.md)) |
| Drift, missing authority, human comment in the way | The immediate caller |
| Several dependent writes | publication-execute |

The single write may use crud-instance's low-level comment operations.

## Recovery

An uncertain create is reconciled by re-reading the thread for the marker before any retry; an uncertain update by re-reading the comment and comparing its hash. Retry only when absence or idempotency is proven, within the caller's limit (0–3). An expired or foreign lease is never taken over.

## Caller presets

Callers own and fill their presets and declare their marker namespace; no same-owner preset is named for this Skill; Publisher's `publish-package-step-v1` fills this card for one package step of publication-execute.
