---
name: plant-debug
description: Run /plant while recording onboarding problems, unclear bindings and missing tools in an ignored friction log. Use when configuring a project to improve the onboarding workflow.
---

# /plant-debug — instrumented planting

## Metadata

| Field | Value |
|-------|-------|
| `status` | active |
| `owner_binding` | host |

Instrumented wrapper; target depends on consumer versus source checkout. This source declaration is not live availability.


**Compute:** `judgment`

In a consumer workspace, read its own `/plant` entry and execute that workflow. Resolve
[Terraforming](../../../TERRAFORMING.md) from the installed manifest and use the
same first-run, reconciliation and project-layer contract. Do not follow the
legacy source bootstrap from an installed payload. In a source checkout only,
[/plant](../plant/SKILL.md) remains the source entry. This wrapper adds the friction
protocol below, not a second configuration method.

## Friction protocol (applies to every phase)

1. **Init:** create a friction log in the consumer’s confirmed durable documentation
   location (default `docs/friction/plant-debug.md`, with its project Git/privacy policy). Header: date, operator, consumer workspace commit
   (`git rev-parse --short HEAD`), target project.
2. **Log, then continue.** A friction entry is never a reason to stop — note
   it and keep configuring. Only stop when genuinely blocked, and log that
   as `severity: blocker`.
3. **Record observable friction.** Record missing tools, ambiguous bindings and
   failed checks with evidence and the feasible next step. Do not record private
   conversation, credentials or internal reasoning.
4. **Entry format:**

   ```markdown
   ### F-{n} · {phase} · {category} · {severity}
   - **What happened:** one or two sentences
   - **Expected:** what a first-day engineer would have expected
   - **Suggested core fix:** file/skill/doc to change in Gardener setup or Plant contracts, and how
   ```

   Categories: `problem` · `tension` · `misunderstanding`
   · `missing-connection` · `missing-tool` · `doc-gap` · `schema-gap`
   Severity: `blocker` · `major` · `papercut`

---

## Handoff

Append counts by category and severity and the most useful generic improvements.
Keep concrete project observations and source evidence in the ignored log. Any
proposed core change must pass source admission before it is shared. Creating
tracker issues requires the user's authorization for those writes.

Context routing: plant-debug.
