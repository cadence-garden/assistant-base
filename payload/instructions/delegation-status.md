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
| `NEEDS_CONTEXT` | Only when nobody up the chain can be reached: cannot continue without named input; names the missing route | Supply the input; `bindings.unresolved_owner` receives the question |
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
`DONE` or `DONE_WITH_CONCERNS`; `incomplete` → `QUESTION_SENT`, or `NEEDS_CONTEXT` when nobody up the chain can be reached;
`blocked` or `failed` → `BLOCKED`. A card with missing fields is returned
unexecuted with their names; that is no status. For a result without a status, ask for
one and give it none yourself.

The unit `inbox` closes a request with words of its own. Neither side changes its words:

| `outcome` of `inbox` | Status here |
| --- | --- |
| `done` | `DONE`; with entries in `uncertainties`, `DONE_WITH_CONCERNS` |
| `partial` | `BLOCKED`, with what is finished and what is missing; never `DONE` |
| `blocked` | `BLOCKED`; `NEEDS_CONTEXT` when only an input is missing and nobody up the chain can be reached |
| `limit` | `BLOCKED`, naming the limit and the tries |
| `returned` | none: the card came back unexecuted, with the names of the missing fields |

## Loop limit

1. A review and fix loop has a round limit: the default under `Limit` on the
   [Request card](../docs/process/standards/agent-communication.md#request-card), unless
   the card's `bounds.attempts` sets another finite value.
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
