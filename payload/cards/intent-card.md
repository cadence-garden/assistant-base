# Intent card

Source: Agent Communication · Request standard · Change: Intent fields (v2)
(request card v2 of Request); public contract:
Cadence Patterns 0.6.0 `cadence-patterns/templates/intent-card.md` with its internal companion
`design-notes/templates/intent-card.md` (0.5.1). Validate with
`cadence-assistant-base ticket-check <card.json> cards/intent-card.md`.

A request that starts from a person's words carries this card. The receiver may
replace the how when it breaks, never the intent, and records
`changed: <what> · reason: intent`. A hop may narrow the authority envelope, never
widen it (checked across hops by relay code, not here). `unknown` is valid for
every field except `objective`. The fidelity report is filled by the entry point
on every Intent card and checked there; receivers do not require it.

<!-- ticket-check: no-paths -->

## Request · caller fills

| Field | Required | Contract |
| --- | --- | --- |
| request_id | yes | Request ID (inherited request-card identity) |
| from | yes | Requester (inherited request-card identity) |
| to | yes | Receiver (inherited request-card identity) |
| objective | yes | The request's `intent`: why, the state of the world the requester wants, in one sentence; never `unknown` |
| expected_outcome | yes | What the requester will accept as done |
| authority_envelope | yes | Allowed decisions and actions, each with its source (quote, recorded task ID or standing rule), `not granted` items and the decision level line (the recorded preference, overridden only for this request by quoting the owner's words) |
| original_reference | yes | Pointer to the retained raw turn and the SHA-256 of its UTF-8 text; the raw turn is never forwarded |
| constraints_verbatim | no | The requester's explicit restrictions, quoted in their original language; never paraphrased |
| scope | no | Scope items, each traceable to a fidelity-report row |
| non_goals | no | What the request excludes |
| priority | no | Urgency 1 to 10 with source and reason |
| feedback | no | How and when the requester wants progress |
| verification_required | no | Checks the requester requires before done |
| ambiguities | no | Open points, each with the source to check first; listed, not resolved by the caller |
| escalate_when | no | Conditions that send the request back to the requester |
| related_cards | no | Linked cards (question cards, earlier requests) |
| next_consumer | no | Who receives the result after the receiver |
| fidelity_report | no | Each clause of the raw request mapped to a field or dropped with a reason; filled by the entry point |

## Reply · receiver fills

| Field | Contract |
| --- | --- |
| Correlation | `request_id` and outcome per Callback |
| Changed how | `changed: <what> · reason: intent`, when the how was replaced |
