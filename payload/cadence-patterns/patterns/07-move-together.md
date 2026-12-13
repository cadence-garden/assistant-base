# 7. Linked elements move through stages together

**A Flow, the Skills it launches and the Assistants that own them pass each stage as one batch.**

## Problem

An element promoted alone looks ready but cannot work: a Flow marked ready launches a Skill whose owner is not, and the gap shows only when a run fails.

## Rule

- An element is ready only when everything that takes part in it is ready.
- In collaborative steps (e.g. refinement) every participant contributes a comment through the Publisher, even "nothing to add"; the summarizing agent checks that nobody is missing.

## Check

- **Pass:** A stage move lists every participant with its ready state; one participant that is not ready blocks the move; a collaborative step has a comment from every participant, even "nothing to add".
- **Fail:** An element is promoted while a participant is not ready, or a participant's silence is read as agreement.
- **Not applicable:** Adding a Skill to an owner's list does not move the owner through the stages again.
