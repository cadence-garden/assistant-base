# Entry point

**The entry point is the agent a human talks to.** It turns one-off requests into delegated work.

- Clarifies a vague request ("everything ready for refinement, highest priority first") or passes it to the owner [Assistant](assistant.md), which can resolve it too.
- For a one-off run of one Skill, is that run's immediate parent and fills its card ([pattern 1](../patterns/01-single-entry-through-owner.md), rule 5).
- Decides whether a [callback](callback-ticket.md) is needed, reports completion by default, and reports updates when the human asked for them.
- A [Gardener](gardener.md) is one instance of this role. It carries the human's intent and notification preference through the same owner-mediated protocol.
