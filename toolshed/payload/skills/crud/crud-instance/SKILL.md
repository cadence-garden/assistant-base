---
name: crud-instance
description: Called only by Publisher. Base operator that performs one exact caller-accepted create, read, update or delete on any resource of the target tool and proves it by read-back; selected for any write that no aligned specialized CRUD Skill covers.
---

# crud-instance


Card: [ticket.md](ticket.md)
Owner: Instance CRUD (`instance-crud`)
Invoked by: Publisher only, the sole writer; a card from any other caller returns `blocked` `route_through_publisher` and nothing is written.

Create, read, update or delete one resource (issue, comment, reaction, label, assignee, milestone, parent/sub-issue or dependency link, project item, branch reference) from one exact caller-accepted change. Generic and tool-agnostic: the card names the resource and operation; the consuming plant's target binding maps them to the connected tool. This Skill executes whatever reaches it directly and never routes a card back to a specialized Skill; specialized Skills may reuse its contract and low-level operations.

## Metadata

| Setting | Value |
| --- | --- |
| Level | Skill (catalog, mechanical) |
| Compute | work class `mechanical` · model class `standard` · effort `low`; no automatic escalation |
| Owner | Instance CRUD (`instance-crud`) under Publisher |
| Execution | One resource operation per card; packages with dependencies go to publication-execute |
| Retries | Caller limit 0–3, only after read-back proves absence or safe idempotency |
| Status | `planned` (runtime dispatch unverified) |

## Inputs and prerequisites

IN is the filled card ([ticket.md](ticket.md)): `resource`, `operation` (`create|read|update|delete`), exact `target` and container, accepted `payload` with a separately trusted `expected_sha256` (none for `read`), `guard`, `dedupe_key`, `authority` (exact identity for `delete`), caller-granted `lease`, finite `limits`, return route. Prerequisite: the consuming plant's target binding, supplied at installation.

A missing or conflicting required input returns `blocked` naming the fields; nothing is written. An incomplete card is returned unexecuted with the reason.

## Procedure

1. **Validate** resource, operation, target, digest, guard, authority, lease and limits. Resolve the abstract operation through the target binding; an unmapped operation returns a precise binding gap, never an improvised command.
2. **Read** the current state of the exact target (all pages). For `create`, prove absence by the dedupe key; an existing match is `already-matching`.
3. **Guard.** Compare with the declared guard (body hash, field value, status, `updated_at`). Drift returns to the caller; a value already equal to the payload is a verified no-op.
4. **Write once.** Re-read the lease, recheck account/target pairing, perform one bound mutation. Labels are added or removed one by one, never by replacing the full set; a label missing from the repository is a configuration gap and is never created; a remove+add transition whose second step fails is `partial`. Close/reopen carries `state_reason`. Issues are closed, not deleted. `delete` only for the exact identity in `authority` and only for system-authored or explicitly authorized resources; never remove human content.
5. **Read back** the saved state and compare with the payload: bodies by exact bytes (CRLF-normalised, one trailing newline ignored), fields by value. Deterministic helper: not yet provided (gap); compute the SHA-256 of the normalised body and compare it with `expected_sha256`.
6. **Return** the result to the immediate caller.

```mermaid
flowchart TD
  A["Filled crud-instance card"] --> B{"Inputs valid; operation mapped in binding?"}
  B -->|No| X["blocked / binding gap"]
  B -->|Yes| C["Read current state; dedupe"]
  C --> D{"Guard matches?"}
  D -->|Drift| X
  D -->|Already equal| V["already-matching"]
  D -->|Yes| E["One bound mutation"]
  E --> F{"Read-back equals payload?"}
  F -->|Yes| OK["verified"]
  F -->|Unknown| G["Reconcile by read-back; bounded retry or uncertain"]
  OK --> Z["Return to caller"]
  V --> Z
  G --> Z
  X --> Z
```

Abstract operation map (the binding names the tool call; GitHub REST/GraphQL are examples): issue create/get/children/parent/update/close-reopen; comment add/list/update/delete-own; label add/remove; assignee and milestone set/remove; relation link/unlink, re-parent with explicit replace; reaction add/remove-own; project item add/list (fields go to crud-item-field); label ensure (create a missing repository label); release create and read (pre-release or full, for an exact version tag); branch push of an existing commit, never force. Pull request merge runs only through crud-pull-request; pull request close is not offered.

## Effects and completion

OUT per operation: `status` = `verified` | `already-matching` | `skipped-absent` | `partial` (names completed sub-steps) | `blocked` | `failed` | `uncertain`; saved `resource_id`/`url`; `readback` compared with the payload; `attempts`; `tool` actually used; `next_step`. Evidence is the read-back, not the write response. `verified` covers this write only, never the caller's domain acceptance.

## Owner handoffs

| Situation | Who |
| --- | --- |
| Binding lacks a mapping | Publisher → publisher-target-setup ([SKILL.md](../../publisher/publisher-target-setup/SKILL.md)), preset `publisher-binding-refresh-v1`; the gap also returns to the caller |
| Drift, missing authority, ambiguity | The immediate caller |
| Multi-operation package with dependencies | publication-execute |
| Unresolved ownership | Publisher, then the deployment's `bindings.unresolved_owner` (Base Assistant callbacks) |

This Skill never hands a card on to crud-comment, crud-item-field, crud-pull-request or a plant-supplied `crud-issue-<type>`; choosing one is the caller's decision. Those Skills may call this one for their single low-level write.

## Recovery

An uncertain write is reconciled by re-reading the target and the dedupe key before any retry; retry only when absence or idempotency is proven and within the caller's limit (0–3). A local checkpoint is history, not evidence of remote state. An expired or foreign lease is never taken over. Failed and uncertain attempts stay in the result; an ambiguous response never becomes completion.

## Caller presets

Callers own and fill their presets; same-owner presets named by the owner: `crud-issue-write-v1` (issue write and parent link prepared by a `crud-issue-<type>` Skill) and `publisher-binding-save-v1` (Publisher saves the consuming plant's target binding Doc); Publisher's `publish-package-step-v1` fills this card for one package step of publication-execute.
