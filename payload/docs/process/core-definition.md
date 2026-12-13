---
instance:
  id: core-definition
  type: process
  parent: process-definition.md
---

# What belongs in Plant

Plant carries reusable methods, contracts and neutral templates. A planted
workspace carries the project's configuration, extensions and operating memory.
Removing names identifies a possible reusable structure; it does not establish
where the expression came from or whether it may be shared.

## Two separate checks

**Source admission comes first.** Identify the actual source: documented prior
personal work, new original work, a public reference, consumer material,
third-party material, or unknown. Keep source links, dates that can be supported,
and relevant reuse constraints in the ignored provenance record. Unknowns remain
unknown. Consumer and uncertain material stays local until its reuse is resolved.
Do not copy it into Plant and then rely on anonymization as the admission test.

**Then apply the strip test.** Separate repository and board identities, people,
resource IDs, implementation details, paths, labels, environments, schedules and
release conventions from the general method. These values belong to the outer
layer. A coherent procedure that remains is a *candidate* template.

An illustrative example: a report-review routine might combine the reusable
sequence “read the report, check the evidence, record the result” with a team's
folder, reviewers and delivery schedule. The sequence can become a template if
its source is eligible. The team's actual reports and reviewer assignments stay
local. A consumer-specific review procedure may also stay local in full.

## Template admission

| Test | If it fails |
|------|-------------|
| **Source is eligible** — origin and reuse basis are recorded and supported | Keep the material local; investigate the source before promotion. |
| **Nameable** — describable without a consumer identity | Separate the missing binding or retain a consumer extension. |
| **Not duplicated** — no existing template covers the behavior | Extend or parameterize that template after the same source review. |
| **Repeatable** — useful across projects and runs | Keep it as a task or consumer artifact. |
| **Self-contained** — depends only on core files and explicit bindings | Add a neutral binding contract; do not link core to a local instance. |

Public concepts such as Scrum roles or ceremonies are useful design vocabulary.
A shared concept does not automatically admit a particular organization's prose,
implementation, adaptations or materials. There is no concept-name shortcut
around source admission.

## What stays in the outer layer

- Values, accounts, repositories, boards, paths and schedules.
- Product context, backlog maps, rosters, meeting notes and decisions.
- Execution evidence, journals, migration archives and source records.
- Consumer-specific procedures and material awaiting source review.

Generated artifacts name the template actually used via `generated_from` and a
local generation record. Authored or legacy records are classified honestly;
never add a fictitious generation history to make a check pass.

Source-repository workspace checks detect identity shapes, missing distribution
files and structural drift. They support review; they cannot determine source
rights or decide whether a method will be useful across consumers.
