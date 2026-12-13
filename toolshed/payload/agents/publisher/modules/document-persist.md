# Publisher: Persist one accepted document (document-persist)

## Trigger and prerequisites

Operations: `document-persist`, `publisher.document.persist.requested`.
The card is a complete document-persist ticket ([card](../../../skills/publisher/document-persist/ticket.md)) in context `document-persistence`: immutable accepted document with a separately trusted digest, stable destination and identity, expected revision, trusted account/binding, live write lease and confirmed adapter. Tree destinations also carry a verified parent and provenance.

## Behavior

Follow [document-persist](../../../skills/publisher/document-persist/SKILL.md). Check current identity, revision, authority, lease and account before the save; preserve the accepted bytes; never merge a drifted human document; reconcile a lost response by the same identity before a bounded retry. When the destination is an issue of a type with an installed `crud-issue-<type>` Skill, fill that Skill's card through Instance CRUD.

## Result and recovery

Return the saved reference and revision with read-back of identity, destination, content and revision, or the exact blocked/uncertain receipt. The caller keeps authorship, approval and continuation.

## Checks

- Positive: a `publisher.document.persist.requested` card resolves this module and the saved revision is read back byte-exact
- Exclusion: a drifted human document is never merged; the card returns `blocked` with the observed revision
