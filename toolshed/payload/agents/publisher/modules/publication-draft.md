# Publisher: Draft local publication text (publication-draft)

## Trigger and prerequisites

Operations: `publication-draft`, `publisher.draft.requested`.
The card is a complete publication-draft ticket ([card](../../../skills/publisher/publication-draft/ticket.md)) explicitly assigned by the caller: draft-mode package with no operations, trusted digest, hashed template and source payloads, exact local output path and caller acceptance criteria. Never an automatic stage of execution (preset `publish-route-draft-v1`).

## Behavior

Follow [publication-draft](../../../skills/publisher/publication-draft/SKILL.md) under profile `publisher-drafting`. Read only the assigned template and sources; keep source links, verified claims, required sections and explicit uncertainties; missing material becomes a gap, never a fabricated statement. No provider calls or external writes.

## Result and recovery

Return the local draft path, its content hash, source/template references, acceptance-check observations and gaps. The caller accepts the draft and hashes it into a new execute package before any publication.

## Checks

- Positive: a `publisher.draft.requested` card with an explicit assignment resolves this module and writes only the assigned local path
- Exclusion: an execute-mode package never triggers drafting as an automatic stage
