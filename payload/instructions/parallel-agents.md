---
description: Who decides to run agents in parallel, when fan-out is worth it, and what every spawned agent must be given
alwaysApply: true
---

# Parallel agents

Work runs in parallel at two levels. They have different owners.

| Level | Who decides | Example |
|-------|-------------|---------|
| **Top-level agents** (PO, Dev, QA) | **The user.** Do not start a second top-level agent on your own initiative | "Run PO and QA on this epic at the same time" |
| **Delegation modes** of one top-level agent | **That top-level agent**, as a judgement call | Dev fans out Implementation Planner across three independent stories |

Apply [execution boundaries](../docs/process/assistant-execution.md) before choosing
inline work or an isolated delegate. Inline work retains the active identity and
runtime. A separate delegate needs its own context and observed supported dispatch.
Never assume an abstract role switch creates a child or changes model/effort.

## Bounded context for every child

The parent loads the delegate interface, not its full behavior by default. Give
the child core, selected contextual modules, applicable project additions, resolved
bindings and exact task/authority/path/budget boundaries. The child reads its own
behavior. No full parent history and no `instructions/*.md` blanket load.

Verify the host's fresh-context/no-history setting; a document does not enforce it.
If isolation is unavailable, report that gap before isolated dispatch. Preserve
all relevant constraints and independent review requirements. Never silently retier
or simulate a missing delegate. Record requested and observed settings separately.

## When fan-out is worth it

Fan out when **all** hold:

- The units are genuinely independent — different issues, different files, no
  shared write target.
- No unit's output is another's input.
- Each unit is substantial enough to outweigh the setup and reconciliation cost.
- The work is read-heavy, or writes to disjoint targets.

Stay sequential when **any** holds:

- Two branches would write the same issue thread, field, or file. Concurrent
  writes to one target lose updates — this is the most common failure.
- Order carries meaning (an estimate that feeds a facilitation; a plan that
  feeds an implementation).
- A human gate sits between the steps.
- The batch is small enough that sequencing costs less than coordinating.
- The branches would duplicate each other rather than cover different ground.

Parallel **perspectives** on one artifact (Dev and QA reading the same story)
are fine — they read together and write separately. Parallel **edits** to one
artifact are not.

## The parent stays accountable

Fan-out delegates work, never responsibility. The spawning agent:

- Reconciles the branches before acting on them. Contradictions get resolved,
  not concatenated.
- Verifies each branch honoured the rules it was given; a branch that ignored
  them is redone, not patched over.
- **Reports that it ran in parallel** — what fanned out, and what came back
  empty or failed. A branch that returned nothing is a finding, not a silent
  gap.

When fan-out is declined, say so in one line and continue sequentially. Do not
ask the user to adjudicate a judgement that belongs to the acting agent.

For an established role without an explicit compact interface, use only the
[documented compatibility route](../docs/process/role-compatibility.md):
deliberately load its complete selected role/task contract, preserve the selected
shared profile and all applicable contexts, and retain existing bounded dispatch
gates. Report its legacy role/task representation in parent context. Missing required inputs
or corrupt interfaces never justify fallback, and new definitions need an interface.
