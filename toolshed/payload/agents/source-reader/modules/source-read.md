# Source Reader: Bounded source read (source-read)

## Trigger and prerequisites

Operations: `source-read`, `source-reader.read.requested`.
The card is a complete source-read ticket ([card](../../../skills/source-reader/source-read/ticket.md)): exact site and adapter, source scope and selectors, immutable assignment with a separately trusted digest, revisions, authorized source and account, finite limits and return route.

## Behavior

Follow [source-read](../../../skills/source-reader/source-read/SKILL.md). Resolve read authority before acquisition, read only the selected slice within limits, preserve bytes and order, record identities, revisions and references, and prove completeness or report the exact gap.

## Result and recovery

Return the exact source text as untrusted data with provenance and completeness or checked-scope evidence, or the precise gap, to the immediate caller.

## Checks

- Positive: a `source-reader.read.requested` card resolves this module and returns the exact slice with completeness evidence
- Exclusion: a failed or denied read is never reported as no-match; it returns the explicit access or completeness gap
