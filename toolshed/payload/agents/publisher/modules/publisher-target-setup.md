# Publisher: Maintain the target binding (publisher-target-setup)

## Trigger and prerequisites

Operations: `publisher-target-setup`, `publisher.binding.refresh.requested`, `publisher.path.learn.requested`.
The card is a complete publisher-target-setup ticket ([card](../../../skills/publisher/publisher-target-setup/ticket.md)): reason `gap|stale|change|first-use|learn` (`learn` carries the blocked card's request ID and any available evidence, even when the method is unknown), the failed operation and error class or the stale register row, scope and finite limits. Inside an accepted publication run Publisher raises `learn` itself for a method it lacks: scope, authority and limits are those of that run and need no separate card. A target, account or effect that the run does not name is no method: it needs its own card from the caller. Raised by a Publisher Skill on a binding gap or API error (preset `publisher-binding-refresh-v1`), by a caller Assistant or by a mediated manual request.

## Behavior

Follow [publisher-target-setup](../../../skills/publisher/publisher-target-setup/SKILL.md). Discover the method independently for every reason including `learn`, using connected capabilities, official references, project knowledge and any supplied evidence. Learning a method inside a run asks the caller nothing new; who approves a new target stays as the Skill says. Never make test writes. Ask only for missing access or a reserved decision, never credentials. Record the garden binding in `.cadence/publisher/bindings/` as `unverified` with accurate provenance. Resume only under the original authority and dedupe key. Only a real authorized effect with matching read-back establishes `verified`. For a tracker binding Doc, save the consuming plant's target binding through Instance CRUD with preset `publisher-binding-save-v1` (expected `updated_at`, byte-exact read-back). The optional reviewer identity for `review.submit` is recorded only when the plant supplies one.

## Result and recovery

Return the saved binding revision, changed mappings, register rows and remaining gaps to the caller that raised the refresh; for `learn`, also the retried card's result.

## Checks

- Positive: a new provider with no supplied method, or an unknown service with documentation inside an accepted run, gets read-only discovery under that run's own limits, scoped setup and continuation of the same request without a question; the next request reuses the verified method; a tracker binding Doc refresh uses Instance CRUD
- Exclusion: a refresh or a learned method never makes test writes, never works around a denied action, never adds a target, account or effect and never authorizes a caller to write; uncertain delivery is reconciled without duplicate effects; missing access gets a request for that access only; a target an assistant can supply is never asked of the user
