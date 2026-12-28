---
description: Spend model, effort, and context according to the skill's declared compute class; keep mechanical work free of product and calling-role context
alwaysApply: true
---

# Compute budget

Every skill declares a **compute class** in its Metadata table. It fixes three
things at once: model tier, reasoning effort, and how much context loads before
work starts. Vocabulary and the class table:
[compute-classes.md](../docs/process/compute-classes.md).

| Class | Tier / effort | Loads |
|-------|---------------|-------|
| `mechanical` | `compact` / `low` | Bindings + target ids only |
| `drafting` | `standard` / `medium` | + template + source material |
| `judgment` | `advanced` / `high` | + role and product context (one-shot decisions) |
| `implementation` | `advanced` / `xhigh` | Plan + target-tree conventions + issue constraints (agentic building) |
| `adversarial` | `advanced` / `xhigh` | Artifact + AC + evidence, not the author's reasoning (agentic proving-wrong) |

## Rules

1. **Load to the class, not to the skill's habit.** A `Before you start` list is
   a maximum, not a checklist. Read what this run's decision actually rests on;
   skip what it does not. Loading everything "to be safe" is the single largest
   avoidable cost in a run.
2. **Never load product or calling-role context for `mechanical` work.** Load
   only applicable rules, the operational contract, bindings and exact inputs.
   Semantic decisions return to the caller.
3. **Round up when the class is ambiguous.** Underspending on `judgment`,
   `implementation`, or `adversarial` produces a wrong estimate, a half-built
   change, or a verification that passes a broken build — each costs more than
   the tokens saved.
   **`max` effort is never a class default.** It is a deliberate, per-task choice
   for a one-shot ungated decision that everything downstream inherits.
4. **Do not silently upgrade.** Running a `mechanical` phase at a higher tier
   because it "felt risky" defeats the declaration. Either re-declare the class
   in the skill (a real change, reviewed) or run it as declared.
5. **Phase-level classes need a subagent.** A skill's `model` applies for the
   whole turn. To run one phase cheaper or harder, delegate it to a subagent in
   the host's subagent directory with its own pinned `model` / `effort` / `maxTurns`. Pass
   it the resolved bindings and the rules it needs — a spawned agent starts
   empty ([parallel-agents](parallel-agents.md)).
6. **Report a downgrade you had to make.** If required context was unavailable
   and you ran below class, that is a finding for the run summary, not a silent
   compromise.

## Internal capabilities loaded by reference

Internal L3 skills that explicitly declare `execution: inherit-active-agent` are read
by canonical path and retain the active role's model/effort; their class guides the
operation and additional context. Record class and actual inherited settings, without
claiming a cheaper call occurred.

This retiering exception applies only to capabilities registered as internal by their
owning package, which have no native skill shims or discovery links. Public compute,
specialist selection, reviewer independence, scoped context and capability checks
remain binding. See [internal calls](../docs/process/compute-classes.md#internal-calls).

## Authoring

Edited skills declare `compute` in Metadata; public shims match it. Publisher
uses `execution: delegated-native-profile`: its registry overrides class defaults
with standard/low and no automatic escalation, subject to explicit consumer overrides.
Registered narrow capabilities inherit that active Publisher; no public shim or
second dispatch. A class nobody declared is named by the one who starts the
helper, in the order, by the kind of work (when in doubt the higher one). Without a
class no helper starts. See [compute](../agents/base-assistant/modules/compute.md).
