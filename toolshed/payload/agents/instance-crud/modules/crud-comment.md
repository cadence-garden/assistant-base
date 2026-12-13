# Instance CRUD: One comment (crud-comment)

## Trigger and prerequisites

Operations: `crud-comment`, `publisher.comment.requested`.
The card is a complete crud-comment ticket ([card](../../../skills/crud/crud-comment/ticket.md)): target item, operation (create, update, delete, verify), exact body and digest, dedupe marker, guard, authority and limits.

## Behavior

Follow [crud-comment](../../../skills/crud/crud-comment/SKILL.md). Search for the dedupe marker before creating; update or delete only comments the marker identifies; never edit a human comment; read back the exact body.

## Result and recovery

Return created, written, already-matching, failed or uncertain with the comment identity and exact read-back.

## Checks

- Positive: a `publisher.comment.requested` card resolves this module and searches the dedupe marker before creating
- Exclusion: a comment without the marker (a human comment) is never updated or deleted
