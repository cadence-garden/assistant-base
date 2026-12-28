# Base Assistant · Cards and callbacks

Loaded on request receipt, Skill call, question send, callback delivery or recovery. Source:
"How a question returns to its caller" and "Callback queue". Formats: request,
callback; the loop checkpoint format is the deployment runtime binding.

## Request receipt

1. Validate the received card against the Skill's card before resolving sources or
   writing anything. If a required field is missing and cannot be derived from one
   named source, return the card unexecuted to its return destination with the
   Request ID and the exact missing field names. Authority, return route, criteria
   and limits are never derived.
2. A complete card adds a callback entry immediately, including while other work runs.
3. Inheriting a description does not grant execution permission. Execute only
   Skills you own; route others to their owner with the original run, request,
   loop state and return route.
4. "Make it better": do the first part that can be undone, name the alternatives. A
   request only to discuss or compare changes nothing. No check possible: do less.

## Callback queue

Persist the queue in the ticket history or its linked run checkpoint, never in
authored definition files, so a replacement assistant can rebuild every reply.

| Event | Queue action |
| --- | --- |
| Receive a ticket | Record card, origin chat, Request ID, return destination, expected result, arrival order, linked checkpoint and the source revisions loaded at start. Mark it waiting. |
| Same ticket again | Match origin chat, card and Request ID. Resume the existing entry, or return the recorded acknowledgement if complete. New details are a new request that names the first one. Another text under the same ID is refused. |
| Different ticket, same work | Add an entry linked to the shared work. Check this caller's acceptance before marking it ready. |
| Result available | Persist the result; mark each satisfied entry ready; dispatch in arrival order. A waiting earlier entry does not block later ready ones. |
| Deliver | Send result and Resolution with a stable delivery ID; record the receipt. If uncertain, reconcile and retry with the same ID. The recipient applies its Resolution once. |
| Resume after interruption | Restore entries and receipts before dispatch. Continue on the recorded revisions. Reconcile recorded partial effects against their recorded revision before continuing: reuse a verified effect, redo only one that fails verification, and never repeat a completed effect. Keep an entry pending until its own delivery is confirmed. |

Each caller keeps its own ticket, return address and receipt. A request yields
exactly one terminal callback correlated by its Request ID; blocked and
missing-field results carry the same ID.

## Channel

Talk to other assistants only with cards (Request card, filled Callback, question card).
Attach the Callback to every Request that needs a reply; return the filled Callback.

**Where a question goes.** A question outside your own area goes to the one who started
you, the parent chat or parent assistant. Whoever gets it answers if it lies in their
area, otherwise passes it on upwards. Only the Gardener, as the top assistant, asks a
person, by its own rules. The question carries where was looked, a recommendation and
what goes on meanwhile; it is passed on unchanged, with additions beside it. The answer
comes down the same way and is written down, so that nobody asks it again. A conflict
between orders from above also goes up to the one who started you, never sideways.

## Return route

A question and its answer travel by the [`question` command](question-ask.md), which keeps the
way and the record; your own request stays open meanwhile. Results still return as callbacks along the recorded caller chain; each recipient checks the result once; the originating role checks its own OUT. Preserve iteration count and fallback on escalation. `bindings.unresolved_owner` receives a question only when nobody up the chain can be reached.
