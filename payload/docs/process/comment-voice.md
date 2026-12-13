---
instance:
  id: comment-voice
  type: process
  parent: ../tasks/process-policy.md
---

# Comment voice — scan-first shape for every tracker comment

> **Parent:** [process policy](../tasks/process-policy.md)
> **Used by:** the selected process contribution template, spike-refinement templates, and any role skill that posts tracker comments or proposal quotes

Agent comments stand in for what a teammate would say in a live meeting. The point is not to
fill a template — it is to leave behind a thread a human can scan in seconds and act on.
This guide is role-agnostic: Dev, QA, and PO comments all follow it; the per-flow templates
define only the headings and required fields on top.

Template selection follows [publication templates](publication-templates.md), including ordinary comments. The scan-first shape does not waive a template or its required content.

## The scan-first shape

Every tracker comment and every proposal quote has the same shape:

1. **Bottom line first.** Open with one sentence that says the answer, finding, decision or
   ask. A reader who stops there still knows what matters and what, if anything, they must do.
2. **Two to four bold section labels**, each followed by short bullets. Pick labels that carry
   meaning for this comment (for example **What changes**, **Risks**, **Open questions**,
   **Next step**). One idea per bullet; keep bullets to a line or two.
3. **A small source line last** — the evidence, links or revisions the comment rests on, kept
   short and visually quiet.

Never post one dense paragraph. A comment with only a bottom line and nothing to add needs no
sections; a comment with more than four groups is usually two comments or needs merging.

```markdown
Ready for Delivery once the export permission question is answered.

**What changes**
- Admins get an Export button on the Reports page.
- The export reuses the existing CSV writer.

**Open questions**
- Can non-admin managers export? — answer: @{handle}

<sub>Sources: #123 acceptance criteria · reports/export.ts@a1b2c3d</sub>
```

## Name people by their tracker tag

Text others read names a person only by their tracker tag (`@handle`). Each question is
addressed to the person who must answer, by the handle looked up for them in the tracker — the
requester included. Never print a role beside or instead of a person (no role name as the
answerer, no `@handle (QA)`). A role may appear only in internal routing fields, such as the closed Agent
details block. When the handle cannot be looked up, say so as a gap instead of naming a role.

## Formatting maps to Markdown

The approved text is exactly what appears. When a comment is drafted in a document or another
editor, map its formatting to the destination's Markdown when posting: bold labels stay bold,
bullets stay list items, links stay links. Do not restyle, reflow or add content between
approval and posting. Required markers and the closed Agent details block keep the placement
the selected template prescribes; the source line sits above the details block.

## Natural voice inside the shape (the pattern, not a script)

The shape is fixed; the wording is not. Do **not** reuse the same bottom-line phrase every time
— vary the wording, and drop a habit when it adds nothing.

| Habit | What it means | How it varies |
|-------|---------------|---------------|
| **Own your read** | The bottom line says what *you* took from the item | Interpret the gap in plain words — not a restatement of the issue title |
| **Show your work** | If you checked code or an existing screen, say so in a bullet or the source line | Say *where* you looked only when it matters; no forced code tour |
| **Blend perspectives** | User-visible change, implementation, and risk can share one section | Mention reuse of an existing screen in the bullet about what the user clicks |
| **Right-size** | The number of sections and bullets follows complexity | Small wiring story → bottom line and one short section |

| Avoid | Why |
|-------|-----|
| One dense paragraph | The reader cannot scan it |
| A prescribed bottom-line phrase on every comment | Reads like a bot |
| Padding a simple item to fill every section | Adds length, not signal |
| Angle-bracket placeholders left in a posted comment | Robotic |
| The same fact in three separate sections | Redundant |

## Conditional sections — inclusion is a decision

Per-flow templates list sections as `Section | When to include` tables, not as mandatory
scaffolding. Treat every optional section as a decision: include it when it carries signal,
merge it into a neighbor when there is only one point to make, omit it when it would be empty.
On a simple item, **Dependencies** can be one bullet or absent, and **Risks** can sit inside the
technical section when there is only one watch-out. Where a flow template prescribes headings,
keep them, open with the bottom line and use short bullets beneath them.

## Multi-perspective principle

Readers arrive from different angles — PO cares what ships on screen, Dev cares how to build
it, QA cares how to prove it. One comment can serve all three when the perspectives blend
instead of repeating each other. On vague UI items, look at the repo (or an existing
admin/user pair) and describe reuse and parity in plain language rather than guessing.

## Worked example — annotated

This neutral scaffold shows how the bottom line, evidence, the proposed change and a relevant
risk fit together. Fill it from the selected story and observed implementation, and omit
sections that add no information.

```markdown
## Refinement — Dev

{One sentence: the verdict on this item and the main thing the reader must know.}

**Visual & behavior**
- {Observed behavior, then the requested user-visible change.}

**Technical approach**
- {Implementation direction supported by inspection, including reuse where appropriate.}
- {A material uncertainty and the check needed to resolve it, if one exists.}

<sub>Sources: {story and revision} · {inspected files or screens}</sub>
```

Include an estimate only when declared by the selected process, with its unit. The risk can
sit beside the implementation choice it affects. Add separate **Risks** or **Dependencies**
sections when they carry distinct information; do not fill them by inventing project facts.
The completed comment should explain this request.

## Patterns, not scripts

| Failure | Why it fails |
|---------|--------------|
| A wall of prose | Hides the bottom line; nobody scans it |
| Mandatory catchphrases | The reader learns to skip them |
| Identical openings across issues | Signals template-filling, erodes trust in the content |
| Sections included only because this file lists them | Inclusion is a decision; empty scaffolding hides the real signal |
| Copying another role's content instead of blending with it | Duplication, not perspective |
