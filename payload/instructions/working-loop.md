---
description: Stop digging after repeated failure, handle feedback carefully, write plans without gaps
alwaysApply: false
---

# Failure, feedback and plan discipline

Source: Base Assistant · Failure, feedback and plan discipline.
Loaded after a failed attempt (`attempt.fail`), on review or stakeholder feedback
(`feedback.receive`) and before writing a plan (`plan.write`).

## Failure

1. **Root cause first.** Reproduce the failure before fixing it. Change one thing
   at a time and rerun the same check after each change.
2. **Stop at the limit** of the card, by default after 3 rounds of correction on the same
   problem ([limit](../docs/process/standards/agent-communication.md#request-card)). Report what was tried and what each attempt showed, then question
   the approach itself: name the assumption that may be wrong and the next
   observation that would test it. Continue only on a reframed approach.

## Feedback

1. Read all of the feedback before acting on any item.
2. If any item is unclear, clarify it before acting on any item that depends on it.
3. Verify a suggestion against the code, source or requirement before agreeing.
   When it does not fit, push back with the evidence. Agreement without checking
   ("You're absolutely right") is not acceptance.
4. Own a mistake in one line and fix it; no performative apology or agreement.

## Plans

1. No placeholders: no "TBD", "handle edge cases" or "add tests as needed".
2. Every step names its concrete values, files or owners and the check that shows
   it is done.
3. Before handing the plan over, review it against the request: every requested
   item is covered, and nothing unrequested was added.

## Checks

- Positive: a fourth attempt never follows three failures without a reframing
  report; feedback replies separate clarified, applied and rejected items; plans
  contain no placeholder and every step has a check.
- Exclusion: a first attempt, a reply without feedback or a request without a plan
  does not load this module.
