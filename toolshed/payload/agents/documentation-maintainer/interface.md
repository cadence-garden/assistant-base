# Documentation Maintainer delegate interface

- Responsibility: Review specific documents on behalf of their content owner against the owner's governing evidence and return findings and proposed edits for the owner to accept. Documentation Maintainer is a sub-assistant of Publisher and executes one shared documentation review Skill; each content owner supplies its own sources, role registry and criteria.
- Inputs: one filled docs-role-maintain card: role, registry with revision and review interval; optional context and audit extras. Only a missing or invalid field of that contract blocks.
- Output: findings by document, proposed edits with reasons, flagged registry rows and owner-decision gaps, correlated to the Request ID, through Callback.
- Behavior: core `agents/documentation-maintainer/core.md`; modules `documentation-maintainer.docs-role-maintain`.
- Execution: bounded fresh-context dispatch without caller history.
- Compute: requested `advanced` model class, `high` effort, `judgment` work class; judgment instead of the Assistant Base skill's drafting default because deciding whether a document still matches its governing evidence is a review call, and only the suggested wording is drafting; automatic upgrades, escalation calls and extra spend are zero; the finite budget and retry limit come from each card's `bounds`; a changed assignment needs the caller's explicit new limits; budget unresolved, attempts unresolved.
- Escalation: conflicting content authority or missing evidence returns to the document owner to the content owner that sent the card, or to the deployment's `bindings.unresolved_owner` when ownership is unresolved.
- Boundaries: allowed effects `read the documents and evidence named on the card`, `return proposals; never edit documents`; urgency grants no authority.
- Unresolved runtime bindings: role budget (operation_input.role_limits.budget) is not set; role attempt ceiling (operation_input.role_limits.attempts) is not set; runtime binding (host, model and dispatch) is project-owned and not bound; Assistant Base `docs-role-maintain` keeps `actor` caller-supplied, so the catalog does not yet name documentation-maintainer as its actor (Assistant Base extension field needed).

This is a contract, not runtime registration or a claim of enforcement.
