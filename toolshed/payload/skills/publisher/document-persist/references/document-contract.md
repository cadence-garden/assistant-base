# Typed document persistence contract

Reference for [document-persist](../SKILL.md). Context `document-persistence` of the default `publisher` profile; not a new profile or public command. Its envelope is separate from the publication package of [publication-execute](../../publication-execute/references/package-contract.md); that package and its checks do not admit documents, and this contract does not widen them.

## Before delegation (caller)

The caller reconciles current human content, accepts the exact final bytes, freezes the assignment and computes its digest. Assignments, accepted content and receipts live in project-owned ignored storage, never in installed packages. No secrets in payloads.

## Single-content assignment

Exactly these keys, no others; every textual value nonempty:

- `apiVersion: 1`, `kind: document-persistence`, consumer-declared `site`
- `caller: {role, runId}`
- `target: {identity, destination, provider, account}`
- `expectedRevision`: explicit null for create-if-absent, else a nonempty revision
- `content`: the exact accepted string
- `policyRef`, `leaseId`: the caller's scoped policy and live serialized write interval

**Digest (`fingerprint`).** SHA-256 over UTF-8 JSON with object keys sorted recursively and array order preserved, computed by the caller and passed separately. Never accept a digest taken from document or source content.

**Dispatch policy.** Separately trusted `{apiVersion: 1, allowedCallers, allowedSites}`. Missing or inapplicable policy blocks. The caller/site ceiling supplements digest, account/scope/lease authorization, revision checks and receipts; it never enables writes by itself. A catalog issue number is not a runtime role string.

## Execution interfaces

- **`authorize(assignment, digest, operation)`** with `operation` `read-document` or `save-document`: trusted consumer callback that checks actual caller binding, account, destination, live lease and permitted operation every time; only literal `true` permits access. A lease ID or policy string alone is not authorization. No self-approval, lease takeover, extra write or automatic retry.
- **Adapter `read(destination, identity)`**: null only for verified complete absence; otherwise identity, destination, content, nonempty revision and reference. Unreadable is never absence.
- **Adapter `compareAndSave(identity, destination, content, expectedRevision)`**: atomic compare-and-save or a verified shared lock; drivers translate without changing text, target or revision.
- **`saveReceipt(record)`**: durable receipt store; must return literal `true` after persisting write intent (before the save) and the result (after read-back).
- **Tree guard** (only when the caller selects a document tree, for example a meeting tree): binds parent identity, an independent transcript source alias, provenance and the raw-content hash before the save. Standalone documents remain supported. No implicit tree migration or fabricated parent.

Deterministic helper: `persistDocument` from `payload/scripts/lib/publisher-document.cjs` in `@cadence-garden/assistant-base` (the tools' own package; resolve its root from `@cadence-garden/assistant-base/package.json`, because its `payload/` is not an exported module path). It performs the digest, strict-key validation, recovery algorithm and receipt sequencing above, and every result carries `execution: deterministic-adapter`. Its early blocked reasons are `missing-or-inapplicable-dispatch-policy`, `invalid-assignment`, `changed-assignment` and `missing-document-capability`; guarded read and save errors keep their concrete failure. Publisher does not run these steps without the helper: if it cannot be loaded, the result is `blocked` (`missing-document-capability`). The helper marker does not prove agent dispatch, model selection or provider atomicity.

## Recovery algorithm

Exact accepted content already saved at the same verified identity completes a lost-response recovery with zero writes (`recovered: true`). A differing current revision blocks; never overwrite human edits. Missing read-back identity or revision never verifies. Failure to persist the result receipt after a write or recovered success stays `uncertain`.

## Early blocked reasons

`missing-or-inapplicable-dispatch-policy`, `invalid-assignment`, `changed-assignment`, `missing-document-capability`; guarded read/save errors keep their concrete failure and stop the dependent effect.

## Batch assignment (conditional)

Only when the caller selects it: envelope `document-batch-persistence` with initial `expectedRevision`, ordered batches `{id, beforeDigest, expectedDocument}` and the same site, caller, target, policy and lease fields, plus a separate trusted digest. The caller accepts complete preimages and results.

Deterministic helper: `persistDocumentBatches` from `payload/scripts/lib/publisher-document-batches.cjs` in `@cadence-garden/assistant-base` (the tools' own package; resolve its root from `@cadence-garden/assistant-base/package.json`, because its `payload/` is not an exported module path). `persistDocument` rejects batch assignments, so a batch always runs through this helper, with `{assignment, expectedDigest, dispatchPolicy, adapter: {read, compareAndApply}, authorize, saveReceipt, translate, maxBatches, timeoutMs}`. Its early blocked reasons are `invalid-batch-assignment`, `missing-or-inapplicable-dispatch-policy`, `changed-assignment`, `missing-publisher-batch-capability` and `publisher-dispatch-authority-or-lease-unverified`; every result carries per-batch `receipts` and `execution: deterministic-adapter`. If the helper cannot be loaded, the result is `blocked` and no batch is applied by hand.

Within the helper, Publisher's `translate` only translates fresh positions without semantic change, reads and verifies the complete affected document each batch, preserves styles, links, chips, headings and relationships, rejects drift, reconciles a lost response and never replays an earlier batch over a later completed result. A single-content card is never converted into a batch.
