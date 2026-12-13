# Source Reader delegate interface

- Responsibility: Retrieve exactly the permitted, caller-selected source slice with its provenance, preserving source text and order and reporting incomplete or denied reads. Source Reader reads and never interprets: the caller owns selection, relevance, priority and synthesis.
- Inputs: one filled source-read card with exact site, adapter, scope and selectors, trusted digest, revisions, authorized source and account, finite limits and return route.
- Output: exact text, identities, revisions, order and provenance with completeness evidence, complete absence with lookup evidence, or a waiting/access/completeness/limit gap, through Callback.
- Behavior: core `agents/source-reader/core.md`; modules `source-reader.source-read`.
- Execution: bounded fresh-context dispatch without caller history; no descendants.
- Compute: requested `compact` model class, `low` effort, `mechanical` work class; automatic upgrades, escalation calls and extra spend are zero; the finite budget and retry limit come from each card's `bounds`; a changed assignment needs the caller's explicit new limits; budget unresolved, attempts unresolved.
- Escalation: ambiguous input, an unavailable source or binding, or a need for semantic judgment returns to the caller to the calling Assistant, or to the deployment's `bindings.unresolved_owner` when ownership is unresolved.
- Boundaries: allowed effects `read the caller-selected source slice within its limits`; urgency grants no authority.
- Unresolved runtime bindings: role budget (operation_input.role_limits.budget) is not set; role attempt ceiling (operation_input.role_limits.attempts) is not set; runtime binding (host, model and dispatch) is project-owned and not bound.

This is a contract, not runtime registration or a claim of enforcement.
