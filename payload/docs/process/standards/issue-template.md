# Cadence issue — default template

Default body for the [Cadence issue standard](issue-standard.md). A project may
install it as a tracker issue template (for example under `.github/ISSUE_TEMPLATE/`)
and replace `{canonical standard reference}` with its own canonical copy of the
standard. An applicable project template takes priority through
[publication templates](../publication-templates.md).

```markdown
---
name: Cadence issue
about: Describe an outcome using the shared Cadence issue standard
---

<!-- State the purpose and who needs the result. -->

## Expected outcome

<!-- What should happen, and how can a reader verify it? For a Flow, include inputs, steps and outputs. -->

<details><summary>Agent instructions</summary>

Base standard: Cadence issue standard v1 ({canonical standard reference})

<!-- Add the type-specific standard, entity/step references, execution rules and exit conditions as applicable. -->

<!-- Assistant, Skill or Flow: keep its agent block here (a ```json agent-block fence the Author returns). It is the implementation source a re-author reads first; it states decisions portably, never a path on one machine. -->

<!-- Agent handoff: caller and recipient; input references; expected output and format; return destination; acceptance check. For parallel work, specify how the caller collects results and handles a missing branch. -->

</details>

<!-- Attach owned parts and specializations as native sub-issues. Link shared entities in the description. In comments, lead with the result or decision and evidence; put run metadata inside a collapsed details block. -->
```
