# Guarded document batches

The operative Publisher route is the existing
document-persist skill.
Its optional [`persistDocumentBatches`](../../scripts/lib/publisher-document-batches.cjs)
envelope uses kind `document-batch-persistence`, API version 1, the existing
site/caller/target/policyRef/leaseId fields, an initial expectedRevision, and batches
of `{id, beforeDigest, expectedDocument}`. Supply a separate trusted digest of the
entire assignment. The target names identity, destination, provider and account;
the caller names role and runId. Each beforeDigest fingerprints the complete
accepted preimage; each expectedDocument is the complete accepted result.
The semantic owner prepares and accepts this plan before actual Publisher dispatch.
Changed human content blocks the affected batch and returns for reconciliation.
An already exact result can be reused. Resume only with reconciled current state;
never reapply an earlier batch over a later completed result.

The dispatched Publisher supplies trusted `authorize`, `saveReceipt`, `translate`
and provider bindings. Authorization must verify actual dispatch and current lease,
not infer either from assignment strings. Translation rebuilds native requests from
the fresh read for the accepted complete result and does not change semantics.
The wrapper records write intent and outcome, preserves the immutable digest and
calls the lower-level helper below. Fixtures may exercise this path without real
dispatch only when explicitly reported as deterministic adapter tests.

Use [writeDocumentBatches](../../scripts/lib/document-write-batches.cjs) for
multi-batch document writes. Every batch reads the complete current affected
document, plans against that revision and rebuilds native positions. A trusted
provider driver must implement `read` and `compareAndApply`, with complete-document
read and atomic-revision-write capabilities. Its normalized document must include
all affected content, styles, links, chips, headings and relationships needed to
detect unintended changes. Never normalize away human edits to make comparison pass.

The planner returns `baseDigest`, native `requests`, and `expectedDocument`.
Authorization sees the exact fresh plan. The driver atomically rejects a stale
`expectedRevision`; an independently verified exclusive lock is acceptable only
if it protects that same read/compare/write interval. A capability string alone
does not prove provider enforcement. Never disable the guard or rebase an approved
payload silently. Read back the whole affected document after each batch. A lost
response is reconciled against exact current content without replaying the write.
An unresolved response remains uncertain; a deadline limits waiting, not a remote
server's ability to finish later. Reconcile before a new attempt.

The caller owns preservation of human edits and the semantics of each transform.
Persist stable logical identities independently of indices. `planRollover` uses a
confirmed configured provider size/unit/limit, proposes a continuation and preserves
the old reference. `verifyContinuation` checks source and continuation identities
and bidirectional history links. Neither function archives, deletes, renames or
creates a document; those effects need their own explicit scope and provider.

[Text annotations](../../scripts/lib/text-profile.cjs) accept a selected confirmed
profile, consumer lexicon and verified shareable reference map. They preserve
original text and skip existing links, chips and headings; ambiguous matches remain
gaps. Provider formatting must retain accessible text cues and selected templates.
Confirmed recurring correction rules apply only in their recorded document/profile
scope. An isolated reviewer edit never creates a global rule. Optional sentence
lines and label capitalization apply to supplied summary sentences only, not chat.

These are portable callback interfaces and local verification helpers. They supply
no cloud credentials, native controls, provider implementation or live acceptance.
