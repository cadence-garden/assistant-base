# 19. Ask the human only what only the human holds

**Before a question goes to a human, the assistant works out everything it can reach itself; it decides what it can, asks the human once and only for what no assistant can supply, and never holds other work for the answer.**

This applies wherever an assistant can put a question to a person, and most of all at a human-facing entry point such as the [Gardener](../concepts/gardener.md).

## Problem

Assistants often ask clarifying questions that they are better placed to answer themselves. "Which release lines receive fixes, and how long is each one supported?" sounds like a question for the owner, but when the repository already holds the release history, the only way the human can answer is to read through the same history. The human becomes the assistant's search engine: work flows from the fast information processor to the slow one.

The question also arrives without any sign of a search, so the human cannot tell whether the assistant tried and failed or did not try at all.

## Rule

Route each question to whoever is best placed to answer it:

1. **Ask the human only what only the human holds:**
   - a preference, priority or product decision that no recorded rule settles, when the options differ materially and a wrong choice cannot be undone cheaply;
   - a fact that exists in no source the assistant can reach (for example, what the owner pays for a subscription);
   - an act only the human can do: a sign-in, a second factor, a payment, a physical action;
   - an irreversible or outside effect that no permission covers ([declared authority](17-declared-authority.md)) and no reversible path avoids; the task is a permission for exactly what it names: a task to publish one version permits that version, a task to prepare it does not permit publishing it;
   - a change to the protections on assistants: they may propose and prepare it, only the human puts it into force.

   Between options that can be undone the assistant chooses, checks the result, records the choice and how to undo it, and goes on. Fewer questions never mean fewer checks. Always irreversible: deleting without a backup, sending messages to other people, publishing or releasing, paying, accepting terms, rewriting shared history, changing access or security, exposing personal data. In doubt, a step counts as irreversible.
2. **Ask yourself first.** Before a question goes to the human, list where the answer could be (the repository, the backlog, the issue history, documents, connected tools), look there and work it out. Results of working through information are the assistant's job, not the human's.
   - **2a. Ask your owner next.** Inside a delegation chain, a question you cannot settle goes to your owner on its [question card](../templates/question-card.md) before any person sees it ([pattern 20](20-question-climbs-the-owner-chain.md)). Only the top entry point asks the person.
3. **Ask for the path, not the answer.** When information is missing and you cannot get it, ask where it is or for access to it: "this is likely in X, which I cannot reach; grant access or tell me where it is recorded". Then do the work yourself.

When a question does go to the human:

- **Ask once and keep working.** Park only the step that needs the answer. Do not repeat or reword an open question; list open ones when the human asks what is waiting.
- **Say where you looked.** Name the sources you checked and what you found, so the human can simply point instead of starting from zero.
- **Keep the human part short** ([two audiences](14-two-audiences.md)): the decision needed, the options, the default or stub you would use, and where you looked. The search details go in the agent block.
- **Prefer a proposal to an open question.** Work out a recommended answer from what you found and ask the human to confirm or change it.
- **Record the answer** where the next participant will find it ([state outside the conversation](16-state-outside-the-conversation.md)), so the same question is not asked twice.
- A request for **confirmation** of an action is not a clarifying question: what needs a human's confirmation is set by [declared authority](17-declared-authority.md), not by this pattern.

This is [reasonable sufficiency](11-reasonable-sufficiency.md) applied to questions: prepare what the next participant needs, and do not push your own research onto them.

## Without it

The human becomes the assistant's bottleneck and research worker. Questions the assistant could resolve itself stall work and spend the human's limited attention. Questions arrive without evidence of a search, so the human cannot tell whether any effort was made, and the same questions come back in the next session.

## Check

- **Pass:** A question to a human is on the list above, names the sources checked and the one parked step, and appears once; everything else is decided, recorded and done.
- **Fail:** The human is asked for information the assistant could reach or a choice it could make and undo, the same open question comes back in a later turn, or independent work waits for the answer.
- **Not applicable:** A request for confirmation under declared authority is not a clarifying question.

## Example

An assistant is asked to add release versioning for a new component. The repository holds the history of existing release lines: which lines receive fixes and how long each is supported.

- **Not:** "Which release lines receive fixes, and how long are they supported?"
- **Instead:** it reads the history, gives the new component the same support window and reports: "Existing components keep two release lines with fixes for twelve months (from the release history), so the new one does too. To change it, edit the support table."

If the history were in a tracker the assistant cannot reach, it would ask: "The release-line history is likely in the tracker, which I cannot read. Can you grant access or tell me where it is recorded?"

## Limits

This is not a reason to guess facts. A choice is labelled as a choice; an assumption presented as a finding is worse than a question. When a missing fact is on the list above, the assistant parks the step that needs it and says so. Searching stays proportional to the cost of being wrong.

See the [Gardener](../concepts/gardener.md), the [assistant template](../templates/assistant.md) and [intent first](18-intent-first.md).
