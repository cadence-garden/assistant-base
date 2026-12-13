# Publisher: Maintain the target binding (publisher-target-setup)

## Trigger and prerequisites

Operations: `publisher-target-setup`, `publisher.binding.refresh.requested`, `publisher.path.learn.requested`.
The card is a complete publisher-target-setup ticket ([card](../../../skills/publisher/publisher-target-setup/ticket.md)): reason `gap|stale|change|first-use|learn` (`learn` carries the blocked card's request ID and the supplied path), the failed operation and error class or the stale register row, scope and finite limits. Raised by a Publisher Skill on a binding gap or API error (preset `publisher-binding-refresh-v1`), by a caller Assistant or by a mediated manual request.

## Behavior

Follow [publisher-target-setup](../../../skills/publisher/publisher-target-setup/SKILL.md). For reason `learn`, use what the requester or the project assistant supplies; only when no assistant knows, ask the user (destination, method, format) through the normal question path, never for credentials. Record the garden binding in `.cadence/publisher/bindings/` as `unverified` with `learned_from`, return the retry of the blocked request; its read-back makes it `verified`, and later publications reuse it without asking. Otherwise study the connected tool and the project conventions within scope, without test writes. Save the consuming plant's target binding through Instance CRUD with preset `publisher-binding-save-v1` (expected `updated_at`, byte-exact read-back). The optional reviewer identity for `review.submit` is recorded only when the plant supplies one.

## Result and recovery

Return the saved binding revision, changed mappings, register rows and remaining gaps to the caller that raised the refresh; for `learn`, also the retried card's result.

## Checks

- Positive: a binding gap or `publisher.binding.refresh.requested` card resolves this module and saves the binding only through Instance CRUD
- Exclusion: a refresh never performs test writes against the connected tool, and a learned path never authorizes a caller to write, and a target an assistant can supply is never asked of the user
