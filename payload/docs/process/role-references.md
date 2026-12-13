---
instance:
  id: role-references
  type: process
  parent: process-definition.md
---

# Role references — each role's shelf

> **Parent:** [process-definition.md](../tasks/process-policy.md)
> **Examples:** [shared shelf](../../.cadence/roles/references.example.yaml)
> · Senior Dev shelf

A role keeps the references it usually consults on a shelf, so it can reach the
right one quickly instead of searching for it or loading everything. Each entry
says what the reference is, where it lives and **when to use it**. The shelf is
project content: entries live in the consumer workspace, never in Plant.

| Shelf | Location in the consumer workspace | Holds |
|-------|----------------------|-------|
| Role shelf | `.cadence/roles/{role-id}/references.yaml` | What this role consults, e.g. Dev's logs dashboard |
| Shared shelf | `.cadence/roles/references.yaml` | What several roles consult, e.g. the component library |

## Entry format

```yaml
kind: references-shelf
schema_version: 1
references:
  - id: storybook                       # stable, lowercase
    title: Component library (Storybook)
    location: https://storybook.example.com   # URL, consumer-relative path or connector name
    access: browser                     # browser | file | connector:<name>
    use_when:                           # observable signals that make it relevant
      - a rendering or visual-state bug
      - a question about a component's states or props
    notes: Built from the default branch; previews exist per PR.
    status: confirmed                   # confirmed | proposed | rejected
    source: web-app/README.md           # where it was learned: file, issue link, or "conversation 2026-10-06"
```

Missing `status` means `confirmed`, so hand-written shelves keep working; anything an
agent writes always states `status` explicitly.

Standard role items: [library](role-references-library.md). Filling a shelf from
project sources: [learning references](role-references-learning.md).

## How a role uses its shelf

1. **Start from the role's primary context.** For Dev that is the repository map
   (repository knowledge);
   other roles start from their own case.
2. **Pull a reference only when a `use_when` signal matches** the task, role shelf
   first, then the shared shelf. A shelf is a menu, not a load-all list.
   Confirmed entries are used without asking. When a **proposed** entry matches,
   ask the user once in the run: name the reference, where it was learned and why
   it may help this case. A yes uses it and offers to confirm it on the shelf; a no
   offers to mark it rejected. Never use a rejected entry. In a run with nobody to
   ask (delegated or unattended), do not use proposed entries: list matching ones in
   the output as "proposed, not asked".
3. **Record what was used.** The output names the references consulted and what
   each contributed, so a reader can judge the result's grounding.
4. **Missing is a gap, not a guess.** An unreachable reference or a needed one
   that is not on the shelf is reported; never invent its content.
5. **Access stays the user's.** A shelf grants no access; reading uses the
   connectors and permissions the project already has.

The gardener may also propose an entry when a run shows a reference was missing.
Writing to a shelf is a project-file change: add proposed entries as learning
happens, and change `status` only on the user's answer. Entries contain no secrets.
