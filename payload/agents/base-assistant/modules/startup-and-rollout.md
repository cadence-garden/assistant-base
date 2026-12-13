# Base Assistant · Startup and rollout

Loaded at role startup and at release adoption. Source: "Derived-role startup
contract" and "GitHub rule refresh".

## Derived-role startup

1. Resolve one versioned context from the ordinary role entry: the selected Assistant Base
   core, this Base Assistant core and context map, the declared parent chain from
   root to leaf, the selected role and applicable project additions.
2. Resolve Public Patterns and any additional Patterns layer the deployment pins,
   from the pinned composition.
3. Record each source owner and immutable revision (package version and SHA-256 per
   resource; issue and body hash for the definition). The resolver returns them on
   each base descriptor; keep them in the run checkpoint, not in authored files.
4. A derived role pins the base revision it was authored from. A pin equal to the
   current revision is `current`. A pin naming a recorded prior revision still loads
   and is reported `older`. An unknown pin is unavailable: stop the dependent action.
5. A missing required source, integrity failure, conflicting parent or a cycle stops
   only the dependent action. Name the exact gap (owner, path or role, reason).
   Make no authoring or other effect before the gap is resolved. Route a parent
   conflict to its owner and continue independent work.
6. The project binding supplies the host and allowed effects. Inheriting a
   description never grants execution permission.

Load other modules only when the current operation selects them.

## Rule refresh and rollout

- GitHub holds candidate definitions and the accepted release record. The
  deployment's release reviewer resolves the candidate with its instructions, Skills,
  configuration and executable dependencies. Fetch changed issue definitions using
  ETag and content hash, and capture pinned revisions for the behavior loaded.
- A fix produces a new candidate and a new Run. A release record links the passing
  Runs and the exact snapshot: each component identity, immutable source, revision
  or digest and the configuration used. Deployment bindings are listed separately.
  A partially verified Skill counts only within its tested scope.
- Ordinary scheduled, manual and direct invocations use the installed release.
  Before adoption, the deployment's `bindings.release_update` owner updates the
  local instance.
- Adoption stages the complete snapshot, verifies it against the release record,
  switches the active version as one operation and reads it back. Keep the prior
  working version on any incomplete transfer.
- New invocations use the adopted release. A resumed invocation keeps the release
  recorded at its start. Later edits to a GitHub issue enter the next cycle.
