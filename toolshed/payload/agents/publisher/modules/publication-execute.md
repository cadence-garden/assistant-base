# Publisher: Execute an accepted publication package (publication-execute)

## Trigger and prerequisites

Operations: `publication-execute`, `publisher.publish.requested`, `pr-ready-for-review`.
The card is a complete publication-execute ticket ([card](../../../skills/publisher/publication-execute/ticket.md)): execute-mode package with its separately trusted digest, `caller.context` (`prepared-publication` default or `development-ship`), permitted actions with account/target pairing, resolved bindings, lease grant, readiness references, finite limits and callback. An unknown context returns a gap before any write.

## Behavior

Follow [publication-execute](../../../skills/publisher/publication-execute/SKILL.md). Check a publication request with the Assistant Base contract validator and return its errors to the requester; resolve the garden binding; render each medium at its marker in placement order, never at the end; a non-tracker binding runs its own operation and verifying read. Validate the package and every input hash, reconcile checkpoints with remote observations, then execute only declared actions in dependency order. Each single-resource step goes to Instance CRUD with that Skill's card (preset `publish-package-step-v1`); a `document-persistence` assignment routes to document-persist in this same role (preset `publish-route-document-v1`). Recheck guards and lease before every mutation; verify each effect by read-back; evidence uploads require an observed successful load. Marking a draft pull request ready for review runs only as the guarded `change.ready_for_review` action (`pr-ready-for-review`): exact pull request and expected head, refuse on a head mismatch, closed or merged pull request, `unchanged` without a write when already ready, read back `is_draft` false at the same head, no other field changes. Any other ready transition returns a missing-action result. Item create, update, status, close, reopen and links, board adds, label setup, reviews, merges and releases are package actions with their own guards. Append every verified write to the write trail; a missing or failed method starts `publisher-target-setup` (`learn`) inside the same run; the same card then continues under its request ID. `blocked` with a `learn_request` comes only when discovery ends without a method, or access, a reserved decision or a target that the run does not name is missing.

## Result and recovery

Return package digest, per-operation state, observed evidence, resolved outputs, guard mismatches write-trail entries and the next safe step to the immediate caller. A failed guard, upload or read-back leaves dependent work incomplete.

## Checks

- Positive: a `publisher.publish.requested` or `pr-ready-for-review` card resolves this module alone, every package action maps to exactly one executor (Instance CRUD Skill or the actions executed in Publisher), and every verified write appears in the write trail, and every medium lands at its marker
- Exclusion: a `publication-draft` or `source-read` card loads no publication-execute module, and `change.ready_for_review` is never routed to crud-pull-request
