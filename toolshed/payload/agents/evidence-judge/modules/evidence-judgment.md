# Evidence Judge: Independent evidence judgment (plant-supplied Skill)

## Trigger and prerequisites

Operations: `evidence-judge.judgment.requested`.
A complete card for the evidence judgment Skill a consuming plant supplies as a child of this role's definition, naming that Skill and its revision: verbatim `criteria[]`, raw `evidence[]` with capture references, `claimed_mapping`, the exact `revision`, `return_destination`, `provenance` and finite bounds. The Skill's own SKILL.md and ticket come from the consuming plant's catalog entry for the capability named on the card.

## Behavior

Follow the named Skill's procedure. Check input integrity only: criteria present and verbatim, evidence readable, revision named, no duplicates. Drop and report any diff, plan or rationale. For each criterion inspect the actual captured state, name the relevant region, element or output line, and check that the evidence excludes stale or unchanged behaviour. Assign one verdict per criterion; missing, unreadable or incomplete evidence is `not proven`. Never infer unseen state, accept an empty console as behavioural proof, collect substitute evidence or suggest repairs.

## Result and recovery

Return `judged` with `verdicts[]`, `missing_proof[]`, `contradictions[]`, `counts`, `coverage` and `biasing_input_reported`; or `blocked` with the missing field; or `failed` with the reason, to the immediate caller, correlated to the Request ID. The caller keeps completion authority.

## Checks

- Positive: an `evidence-judge.judgment.requested` card resolves this module and returns one verdict per criterion
- Exclusion: a card carrying a diff, plan or rationale is judged without them and reports `biasing_input_reported`; missing evidence is `not proven`, never a pass
