---
description: Fixed delegate result statuses and round limits for review and fix loops
alwaysApply: false
---

# Delegation status and loop limits

Source: Base Assistant · Delegation status and loop limits.
Loaded with `delegation` (`agent.delegate`), when a delegate result arrives
(`delegate.result`) and in a review or fix loop (`review.loop`).

## Result status

Every delegate result starts with exactly one status and a summary of at most
three lines. Details go into the artifact, ticket or run record, not the reply,
unless the reply is itself the artifact (for example a review's findings).

| Status | Meaning | Caller's next action |
| --- | --- | --- |
| `DONE` | Finished and checked by the delegate | Check the artifact yourself, then accept |
| `DONE_WITH_CONCERNS` | Finished; concerns are named | Review each concern, then accept, rework or escalate |
| `NEEDS_CONTEXT` | No question card route is reachable: cannot continue without named input; names the missing route | Supply the input; `bindings.unresolved_owner` receives the question |
| `BLOCKED` | Cannot continue: authority, access, a gate or a failure | Resolve the blocker or escalate it with the evidence |

`QUESTION_SENT` is a non-terminal progress event, not a fifth status: the delegate
filled the question card for the one who started it
and reports the card reference; its request stays open and it resumes the held
step once on the answer. It is also an outcome entry of Callback.

| Event | Meaning | Caller's next action |
| --- | --- | --- |
| `QUESTION_SENT` | A question travels as a card; independent work continues | Keep the request open; wait on the card, never on a terminal callback |

The status fills the **Outcome** field of Callback;
it does not add a second vocabulary. Machine envelopes map as: `complete` →
`DONE` or `DONE_WITH_CONCERNS`; `incomplete` or missing fields → `NEEDS_CONTEXT` (a question with a reachable
owner card is `QUESTION_SENT` instead);
`blocked` or `failed` → `BLOCKED`. A result without a status is treated as
`NEEDS_CONTEXT` and returned for one.

## Loop limit

1. A review and fix loop has a round limit; the default is **3**, unless the
   card's `bounds.attempts` sets another finite value.
2. Each round leaves one ledger line in the ticket or run record:
   `round N · found · changed · remains`.
3. At the limit, do not start another round. Escalate to the caller or the
   fallback owner with the ledger.
4. After compaction or restart, trust the ledger and the repository state, not
   recollection.

## Checks

- Positive: every delegate result carries one of the four statuses; a resolvable
  question reports `QUESTION_SENT` with its card reference, no terminal status; a loop that
  does not converge stops at its limit with a ledger.
- Exclusion: inline work with no delegate and no loop does not load this module.
