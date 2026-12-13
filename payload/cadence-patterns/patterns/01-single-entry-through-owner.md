# 1. Single entry through the owner

**Whoever wants a Skill to run — a recurring Flow, a human entry point, another Assistant — sends the request to the owner Assistant of that branch. The request travels down the tree; only the Skill's immediate parent fills its card.**

## Problem

With several kinds of callers (scheduled processes, one-off human requests, agents mid-plan), describing every path to every Skill explodes into special cases. Callers that reach into a Skill directly also have to know its card, its inputs and its neighbours.

## Rule

1. A caller only knows the **owner Assistant** of the branch (e.g. backlog refinement → the product-owner agent).
2. The owner and every level below **narrow the request** until it is concrete: specific items plus context.
3. The **immediate parent** of the Skill turns that into a filled card and runs the Skill.
4. Except as in rule 5, nothing outside the branch touches the Skill or its card.
5. **One-off runs.** When a human asks the [entry point](../concepts/entry-point.md) to run one Skill directly, the entry point is that run's immediate parent: it fills the Skill's card from the published template, attaches the inputs and sends card and inputs to the Skill's owner Assistant, which validates the card and runs the Skill. Any other caller that wants a Skill it does not own sends a request to the branch owner and fills no card.

This is the only home of the rule on who fills a card; other descriptions link here.

Callers differ only in what they bring:

| Caller | Brings |
|---|---|
| Flow | A ready selection made by its own filter and priority rules |
| Human entry point | Possibly a vague request ("all ready-for-refinement from priority X"); resolves it itself or lets the owner resolve it. For a one-off run of one Skill, a filled card (rule 5) |
| Assistant mid-plan | Concrete items and, usually, a callback request |

## Check

- **Pass:** A caller addresses the owner Assistant of the branch; the card that runs the Skill is filled by the Skill's immediate parent, or by the entry point for a one-off run (rule 5).
- **Fail:** A caller outside the branch fills, edits or runs another owner's Skill card, or an Assistant mid-plan fills a card for a Skill it does not own.
- **Not applicable:** A Skill the Assistant itself owns: it fills the card directly and sends no request to itself.

## Minimal example (no Cadence)

```
assistants/product-owner.md        # owner: lists its sub-assistants
assistants/refinement.md           # immediate parent of the skill
skills/refinement/SKILL.md         # the job
skills/refinement/card.md          # card template
```

A scheduled job asks `product-owner` to "refine these 5 issues". `product-owner` delegates to `refinement`, which fills `card.md` and runs the Skill.
