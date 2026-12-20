---
description: What runs side by side by default, who starts other agents, and what every spawned agent must be given
alwaysApply: true
---

# Parallel agents

Work runs in parallel at two levels. They have different owners.

| Level | Who decides | Example |
|-------|-------------|---------|
| **Top-level agents** (PO, Dev, QA) | **The user.** Do not start a second assistant in charge on your own initiative; a sub-chat that does part of your task and reports to you is a delegate | "Run PO and QA on this epic at the same time" |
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

## Work side by side

By law 4.4, independent work runs side by side by default. One after another
only: two writers of one place (lost updates, the most common failure); a step
that needs the result of another; a check and changes to what it checks (other
work goes on beside it); anything that disturbs a measurement; a person's decision
between the steps. Parallel **perspectives** on one artifact are fine, parallel
**edits** not.

**Means:** before heavy work, see what is free: processor, memory, disk, and the
limits of the services in use, the plan's usage limit too. Take less when the
computer gets slow.

**Cost:** side by side costs the same, except a start: a new delegate or chat reads
its rules once, cached only while used. A one-off part goes to an agent; a returning
area or work with long waits to a chat used again, preferably one already holding
the area, a new one only when it is full or off its subject. Do tiny work on the
spot; near a plan limit, start fewer.

**The person's choice** (all, less, or one after another) is kept by the Gardener
until the person changes it. **Side by side gives no new right:** a refused step is
not tried by a second branch, and questions for a person are asked once, together.

## The parent stays accountable

Fan-out delegates work, never responsibility. The spawning agent:

- Reconciles the branches before acting on them. Contradictions get resolved,
  not concatenated.
- Verifies each branch honoured the rules it was given; a branch that ignored
  them is redone, not patched over.
- **Reports that it ran in parallel** — what fanned out, and what came back
  empty or failed. A branch that returned nothing is a finding, not a silent
  gap.

When independent parts still run one after another, say why in one line. Do not
ask the user to adjudicate a judgement that belongs to the acting agent.

For an established role without an explicit compact interface, use only the
[documented compatibility route](../docs/process/role-compatibility.md):
deliberately load its complete selected role/task contract, preserve the selected
shared profile and all applicable contexts, and retain existing bounded dispatch
gates. Report its legacy role/task representation in parent context. Missing required inputs
or corrupt interfaces never justify fallback, and new definitions need an interface.
