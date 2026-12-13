# Instance CRUD: One pull request (crud-pull-request)

## Trigger and prerequisites

Operations: `crud-pull-request`, `publisher.pull-request.requested`.
The card is a complete crud-pull-request ticket ([card](../../../skills/crud/crud-pull-request/ticket.md)): repository, operation (create as draft, update, read, review.submit), exact accepted fields and digest, guards, authority and limits.

## Behavior

Follow [crud-pull-request](../../../skills/crud/crud-pull-request/SKILL.md). Create (draft), update or read one pull request, or submit one hosted review. `review.submit` uses the optional reviewer identity from the consuming plant's target binding: none configured returns `not_configured`; an identity equal to the author returns `blocked` with a binding gap. Never merge, close, force-push or approve as the author.

## Result and recovery

Return the pull request or review identity with read-back, or not_configured, blocked or the guard mismatch.

## Checks

- Positive: a `review.submit` card with a bound reviewer distinct from the author is accepted
- Exclusion: `review.submit` where reviewer equals author returns `blocked`, and a ready-for-review transition is refused
