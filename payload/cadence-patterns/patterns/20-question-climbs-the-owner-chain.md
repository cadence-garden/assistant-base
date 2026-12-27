# 20. A question climbs the owner chain

**A question an assistant cannot settle goes to its owner, the one who started it, one hop at a time; the answer returns down the same chain to the asker, which resumes the step it held.**

## Problem

An assistant deep in a delegation tree meets a question. If it asks a person directly, the owners above it, who often hold the answer or the authority to decide, never see it, and the person is asked something an assistant could have settled. If it answers the question itself in another owner's area, it acts outside its role. If the answer is given somewhere the asker does not watch, the asker never resumes.

## Rule

- The asker fills its owner's [question card](../templates/question-card.md): the question, what it holds, where it looked ([pattern 19](19-ask-only-what-the-human-holds.md)), options and its recommendation. The callback is on by default.
- **One hop at a time.** The card goes to the asker's owner. That holds for a question about another area too: it climbs until it reaches an owner in whose area it lies, or the top. Nobody sends it sideways, and nobody works in another owner's area.
- **Answer or add, never both skipped.** The receiving owner answers when the decision is inside its area and [declared authority](17-declared-authority.md). Otherwise it appends its own context (append-only, attributed) and passes the card one hop further.
- **Down the same chain.** The answer, with who decided, the level (green, yellow or red, as on the question card), the basis and how to undo it, returns through every hop it came up. Each hop adopts it, or decides on its basis inside its own authority, and adds a note; the asker resumes its held step once. A provisional yellow answer, allowed only when the recommended option is reversible, may later be replaced by a person; the replacing answer travels the same chain, and the asker applies it through the recorded undo without resuming a second time.
- **A person only at the top.** Only the top entry point asks a person, and only for what no owner could settle.
- **No silent waiting.** While the card is open, every hop names the owner it waits on and the wake event, and continues independent work.
- **One question, one card.** When the same question reaches one owner from several askers, that owner links them to its open card; the answer goes back to all of them.

## Without it

People are asked what an owner could answer; owners act in each other's areas; answers land where the asker never looks and held work never resumes.

## Check

- **Pass:** Each question that left its asker has one card whose chain shows one owner per hop; the answer, with who decided, level, basis and undo, travelled back through the same hops; the asker, and every asker linked to the same card, resumed its held step once and applied any replacing answer through its undo.
- **Fail:** A question reached a person while an owner on the chain held the answer or the authority; an owner answered inside another owner's area; the answer did not return to the asker; a hop waited without naming the owner it waits on and the wake event; a question reached the person as yellow while its recommended option was not reversible; the same open question reached one owner on two cards.
- **Not applicable:** A question the asker settles itself from reachable sources.

## Example

A refinement helper cannot tell whether a story needs an accessibility check. The Product Owner started it, so the helper fills the Product Owner's question card: where it looked, two options, its recommendation. Product scope is the Product Owner's area, so it decides inside its product authority, records "decided: include the check · level green · basis: the product's accessibility goal · undo: remove the criterion", and the answer returns to the helper, which resumes. Had the question been about the release date, the Product Owner would have added its context and passed the card to its owner, and only the top entry point would have asked the person.

See [nested delegation](09-nested-delegation.md), [callbacks](03-callback-as-continuation.md) and [declared authority](17-declared-authority.md).
