# Documentation Maintainer: Documentation review (docs-role-maintain)

## Trigger and prerequisites

Operations: `docs-role-maintain`, `documentation.review.requested`.
The card is a complete docs-role-maintain contract ([contract](../../../docs/toolshed/docs-role-maintain-contract.md)): role, registry with revision and review interval; optional context and audit extras. Only a missing or invalid contract field blocks.

## Behavior

Execute the Assistant Base capability `docs-role-maintain` (implemented in `@cadence-garden/assistant-base`), which this package extends with this module and the contract. Compare each document with its governing evidence: path resolves, content complete and current, registry rows true; run the role's declared audit extras; draft suggested wording for every needed change without applying it. A missing registry returns `blocked`; never scan the repository instead.

## Result and recovery

Return findings by document, proposed edits with reasons, flagged registry rows and gaps that need the owner's decision to the content owner through Callback.

## Checks

- Positive: a card with only role, registry and review interval resolves this module and returns proposals without editing any document
- Exclusion: a card missing `registry` returns `blocked` without scanning the repository
