---
name: document-persist
description: Save one exact caller-accepted document at its configured identity with a revision guard, durable receipts and verified read-back; selected when a caller hands Publisher an accepted document (context document-persistence).
status: active
---

# Persist an accepted document


Card: [ticket.md](ticket.md)
Owner: Publisher (`publisher`)

Only the guarded save of the one delivered document. It never synthesizes, reconciles human edits, accepts content, selects documents, merges semantically, acts on issues beyond the configured save, or continues the caller's work. What a `site` means is defined by the caller that owns its preset.

## Metadata

| Field | Value |
| --- | --- |
| level | L3 |
| compute | work class `mechanical` · model class `standard` · effort `low`; zero automatic retries, escalation calls and spend |
| owner | `publisher` |
| execution | `inherit-active-agent` inside the dispatched Publisher (reached directly or via publication-execute routing); no second dispatch |
| status | `active` |
| execution_contexts | `document-persistence` |

## Inputs and prerequisites

IN (from the card): strict `assignment` (`apiVersion`, `kind`, `site`, `caller`, `target`, `expectedRevision`, `content`, `policyRef`, `leaseId`); separate `expected_digest`; separately trusted `dispatch_policy`; `provenance`; `capabilities` (scoped write authority, actual Publisher dispatch, reviewed adapter, trusted `authorize`, durable `saveReceipt`, account/binding, live lease, atomic revision guard, tree guards if selected); `return_destination`; `bounds`; optional `batch`. Exact rules: [references/document-contract.md](references/document-contract.md).

Missing identity, authority, exact bytes, revision, digest, policy, dispatch or binding returns `blocked` with the field names; nothing is read or written. Strings inside the assignment never self-authorize.

## Procedure

0. **Leak check.** Before any read or write, run the [egress leak check](../publication-execute/SKILL.md#egress-leak-check-mandatory) on this card's assignment, unchanged, as a JSON file. Only `clear` continues, and its receipt goes into the write-trail entry. Any other result returns `blocked` with that result unchanged.
1. **Validate.** Check the exact Skill revision and correlated card; the trusted policy (caller and site allowed); strict assignment keys; recompute the digest and compare; actual dispatch and executable bindings. Deterministic helper: `persistDocument` from `payload/scripts/lib/publisher-document.cjs` in `@cadence-garden/assistant-base` (the tools' own package; resolve its root from `@cadence-garden/assistant-base/package.json`, because its `payload/` is not an exported module path). Call it with `{assignment, expectedDigest, dispatchPolicy, adapter, authorize, saveReceipt}`; it performs the validation, guarded read, recovery, save, read-back and receipts of steps 1–5 and returns `execution: deterministic-adapter`. Publisher supplies the reviewed adapter and the trusted `authorize` and `saveReceipt`, and never performs these checks by hand. If the helper cannot be loaded, return `blocked` (`missing-document-capability`). A selected `batch` (`kind: document-batch-persistence`) runs instead through `persistDocumentBatches` from `payload/scripts/lib/publisher-document-batches.cjs` in the same package, called with `{assignment, expectedDigest, dispatchPolicy, adapter, authorize, saveReceipt, translate, maxBatches, timeoutMs}`. The adapter provides `read` and `compareAndApply`, and `translate` maps fresh positions without changing meaning. The helper verifies dispatch, checks each batch's preimage digest, applies batches in order with guarded saves and read-back, and returns per-batch `receipts` with `execution: deterministic-adapter`. If it cannot be loaded, return `blocked` (`missing-publisher-batch-capability`); Publisher never runs the batch steps by hand.
2. **Guarded read.** `authorize(read-document)` must return literal true; read the exact account/destination/identity under the live lease; apply tree guards when selected. Incomplete identity, revision or read-back blocks; unreadable is never absence.
3. **Recover or check revision.** Exact accepted content already at that identity → recover its reference and revision with zero writes. Otherwise the current revision must equal `expectedRevision` (null = verified absence); drift returns to the caller.
4. **Save.** `authorize(save-document)`; `saveReceipt` of write intent returns literal true before mutation; compare-and-save the immutable content under atomic revision enforcement or a verified shared lock. If the destination is an issue whose type has an installed `crud-issue-<type>` specialization, that Skill performs the write through its card.
5. **Read back** identity, destination, complete exact content, revision and reference (tree guards when selected); persist the result receipt.
6. **Return** OUT to the immediate caller.

```mermaid
flowchart TD
  A["Card: assignment + digest + policy"] --> L{"Egress leak check clear?"}
  L -->|No| X
  L -->|Yes| B{"Policy, keys, digest, dispatch, bindings valid?"}
  B -->|No| X["Blocked: name the gap"]
  B -->|binding gap| T["Same owner: publisher-target-setup"]
  B -->|Yes| D["Authorize; read exact identity"]
  D --> E{"Exact accepted content already saved?"}
  E -->|Yes| R["Recover reference/revision; zero writes"]
  E -->|No| F{"Revision matches expectedRevision?"}
  F -->|No| X
  F -->|Yes| G["Reauthorize; durable intent; compare and save"]
  G --> H{"Exact read-back and durable result?"}
  H -->|No / lost response| U["Uncertain: keep receipt"]
  H -->|Yes| V["Verified"]
  R --> I{"Result receipt durable?"}
  I -->|No| U
  I -->|Yes| V
  V --> Z["Callback to immediate caller"]
  X --> Z
  U --> Z
  T --> Z
```

## Effects and completion

OUT verified: `state: verified`, `verified: true`, actual `reference`, `revision`, `assignmentDigest`, `execution: deterministic-adapter`, plus `identity`, `destination`, accepted `draft`; `recovered: true` only for observed exact-content recovery without a write. OUT blocked/uncertain: `state: blocked|uncertain`, `verified: false`, precise `reason`, available identity/destination/draft/digest/reference/revision and `detail`; early validation failure may carry only state, verified, reason, execution — never invent absent fields. Receipts: durable write-intent and result receipts with digest, site and target; failed/uncertain receipts and the last verified checkpoint are kept.

Evidence is the exact read-back of saved bytes and revision. Saved bytes do not establish product approval, whole-flow success or issue-status completion.

## Owner handoffs

| Situation | Who / which Skill |
| --- | --- |
| Destination is an issue with an installed type specialization | Instance CRUD → the consuming plant's `crud-issue-<type>` capability (resolved through the installed catalog) with its card |
| Missing or stale binding | Same owner → [publisher-target-setup](../publisher-target-setup/SKILL.md) |
| Revision drift, changed content, missing authority | The calling Assistant (semantic reconciliation) |
| Arrived as a publication package | Re-send on this card; [publication-execute](../publication-execute/SKILL.md) only routes the context |
| Unresolved ownership | the deployment's `bindings.unresolved_owner` (Base Assistant callbacks) |

## Recovery

On a duplicate card or lost response, read the same identity before re-entry: reuse exactly saved content, otherwise stop on conflict. Never repeat an uncertain write to recreate a response, never take over a lease, never retry automatically. A changed assignment needs new explicit scope and bounds and keeps prior evidence.

## Caller presets

Callers own and fill presets; this Skill keeps only a reference. Same-owner entries: `publish-route-document-v1` (from publication-execute); on a binding gap Publisher uses `publisher-binding-refresh-v1`.
