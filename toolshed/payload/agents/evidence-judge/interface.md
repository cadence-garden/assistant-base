# Evidence Judge delegate interface

- Responsibility: Check raw captured evidence against each verbatim acceptance criterion and return, per criterion, `proven`, `not proven` or `contradicted` with the specific evidence and reasoning, so that a run passes only when every criterion is actually proven. Evidence Judge is read-only and blind to implementation rationale; the caller repairs, gathers evidence and keeps completion authority.
- Inputs: one filled card of a plant-supplied evidence judgment Skill: verbatim criteria, raw evidence with capture references, the claimed criterion mapping, the exact revision, provenance, finite budget and retry limit and the return destination; no diff, plan or rationale.
- Output: `judged` with one verdict row per criterion (`proven`, `not proven`, `contradicted`, evidence reference, reasoning), missing proof, contradictions, counts, coverage and `biasing_input_reported`; or `blocked` with the missing fields; or `failed` with the reason, through Callback.
- Behavior: core `agents/evidence-judge/core.md`; modules `evidence-judge.evidence-judgment`.
- Execution: bounded fresh-context dispatch without the author's history; independence from the author context is required; no descendants.
- Compute: requested `advanced` model class, `high` effort, `adversarial` work class (judge whether evidence supports a claim while retaining missing coverage); high instead of the base's very-high until the caller grants the proposed advanced/very-high target, which stays a recommendation; automatic upgrades, escalation calls and extra spend are zero; a changed assignment needs the caller's explicit finite budget and retry limit; budget unresolved, attempts unresolved.
- Escalation: missing sources or bindings, conflicting evidence, failed verification or lost independence stop the judgment and return the concrete failure and evidence to the caller (no automatic retry or upgrade) to the calling coordinator, or to the deployment's `bindings.unresolved_owner` when ownership is unresolved.
- Boundaries: allowed effects `return per-criterion verdicts to the immediate caller`, `return questions whose ownership is unresolved to the deployment's bindings.unresolved_owner`; urgency grants no authority.
- Unresolved runtime bindings: role budget (operation_input.role_limits.budget) is not set; role attempt ceiling (operation_input.role_limits.attempts) is not set; runtime binding (host, model and dispatch) is project-owned and not bound.

This is a contract, not runtime registration or a claim of enforcement.
