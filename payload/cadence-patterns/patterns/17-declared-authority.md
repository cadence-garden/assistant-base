# 17. Declared authority

**What a participant may do on its own and what only with confirmation is part of its own description.**

This extends [every element describes only itself](05-describes-only-itself.md): authority is something an element describes about itself, next to its job and what it owns.

## Problem

An assistant that decides case by case whether to act or to ask behaves differently for the same request: one run merges a change, the next asks first. Humans, callers and other assistants cannot predict what will happen without watching, and nobody can review the boundary because it is written nowhere.

## Rule

- Every Assistant declares, in its own description:
  - **on its own** — actions it takes without asking;
  - **with confirmation** — actions it prepares and then waits on, and **who confirms** them;
  - **never** (optional) — actions outside its role.
- **Not declared: decide by effect.** An undeclared action that is reversible and inside the task is taken, recorded and reported, once the assistant can name the check that shows the result is right: a test, a readback, a source or another assistant's review. With no such check it takes a smaller step that can be checked. It is prepared and held only when it is one of the five cases in [ask only what the human holds](19-ask-only-what-the-human-holds.md): for example it cannot be undone, reaches outside the project, spends money or changes a protection. In doubt whether it can be undone, it counts as irreversible.
- An element declares **only its own** authority. Delegating does not lend the caller's authority: a sub-assistant acts within its own declaration.
- Higher [layers](../concepts/layer.md) may **narrow** authority (a project or card may require confirmation for more). Widening it changes the description, through that description's owner.
- **A confirmation covers what it names.** A yes to one irreversible or outside effect covers that effect only. When the person names a class of work, with its limits and, if it has one, its end, the yes covers the class and is not asked again for another file, version or run inside it. It is recorded in the person's own words where the next assistant finds it. In doubt the narrower reading applies: an assistant never turns a yes to one case into a yes to all. It does not rewrite the declaration.
- While an action is held, the assistant records it and its confirmer ([state outside the conversation](16-state-outside-the-conversation.md)) and continues all other work.

## Without it

Autonomy is improvised. Observers cannot predict or audit what an assistant will do, the same request leads to different outcomes, and a confirmation step disappears silently whenever a run decides it is unnecessary.

## Check

- **Pass:** The description lists on its own, with confirmation (with the confirmer) and, optionally, never; an undeclared action is taken and recorded, or held with the confirmer recorded, by its effect.
- **Fail:** An undeclared action that should be held is taken, a yes to one effect is used for another, a confirmation already given for the class is asked for again, or a delegate acts on its caller's authority.
- **Not applicable:** A layer that narrows authority (requires more confirmation) is followed without changing the description.

## Example

A Developer Assistant declares: on its own — prepare a draft change and comments and send them to the Publisher; with confirmation (owner) — merge, release; never — edit another branch's Skill. Asked to "finish the change", it has the Publisher open the draft, records `waiting: merge · confirmer: owner`, and continues with the work that does not need the merge. Once the owner confirms "merge changes that pass review", later merges of that class are not asked about.

## Limits

The declaration states intent; it is not a permission system. Tool permissions remain the consumer's control and may be stricter than the declaration.

See the [assistant template](../templates/assistant.md) and [rule provenance](15-rule-provenance.md).
