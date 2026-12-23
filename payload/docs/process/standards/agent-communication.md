# Agent communication standard · v1

Use one communication record under each work item (for example a Story) that enters
a run. The caller gives the next agent the information needed to act and defines what
a useful reply looks like. Keep decisions, errors and recoveries on the record so
another agent can resume from evidence.

Base standard: [Cadence issue standard](issue-standard.md) v1. Link the work item,
run, Flow and step. Use the same request ID across retries. Parallel branches receive
distinct request IDs and a shared parent run ID.

## Communication contract

1. An assistant talks to another assistant only with cards: a Request card, a filled
   Callback or a question card.
2. Work goes down as a Request card; when a reply is required, the Callback is attached.
3. The receiver returns the filled Callback.
4. A question goes up to the assistant that gave the work, as a Request card or question
   card carrying `sources_checked`.
5. An assistant asks only its parent, never the person, unless it is the top assistant,
   whose parent is the person.
6. The top assistant asks the person only for the closed list in
   `instructions/human-questions.md`: a decision that no recorded rule settles and that
   cannot be undone cheaply; a fact in no reachable source; an act only the person can
   do (a sign-in, a payment, a physical action); an irreversible or outside effect that
   no permission covers; a change to the protections. The task is a permission for
   exactly what it names: a task to publish one version permits that version, a task to
   prepare it does not permit publishing it. Everything else it decides, records and
   reports. It asks once, parks only the step that needs the answer and continues the
   rest. It answers a delegate's question itself.
7. When the project names a sole writer, only that session makes outward writes (pushes,
   pull requests, issues, releases, boards, registry publishes). Every other assistant sends
   it a Request card with the exact change, its target and its intent.
8. No assistant changes the hooks that govern it (their config, records and the host
   settings that register them). An assistant proposes such a change with the installing
   layer's command and asks the person the exact question it prints; the person approves it
   with one word in chat, or makes the change from their own terminal. Any waiver that turns
   a hook off or lets something through carries an expiry date and a reason.

A card is defined by the fields it carries, not its layout: a table or `Label: value` lines.
A Request card names sender and receiver (From → to, or Initiator and Receiver), the request
and whether a reply is required; a filled Callback has its Result or Outcome and no field whose
value is still the you-fill placeholder; a question card has the question and `sources_checked`.

A delegate's brief opens with the marker line `Cadence delegate: role=<role> parent=<id>`.
The package's hooks (`hooks/hooks.json`) enforce the contract in the host and redirect a
message that breaks it to the right card; they never drop the work.

## Request card

<details><summary>Request and reply template · v1</summary>

**Caller completes before dispatch**

| Field | Value to supply |
|---|---|
| From → to | Calling role, receiving role or skill, and return destination |
| Request | Specific question or action; input issues, references, scope |
| Reply required | Yes or no; if yes, specify required fields and acceptance criteria |
| Limit | Optional: the attempts, rounds of review, time or cost that the receiver may use. Without it: one attempt for each step, and at most 3 rounds of review and correction. A smaller limit of the project wins |
| Callback | See [Callback](#callback) |

**Receiver returns**

Request ID / outcome / requested values / evidence / uncertainties or error /
recommended next action. State who owns the next action. Report delivery separately
from acknowledgement so a retry can reconcile the same request.

**Caller records** the accepted reply, callback actually selected and result
reference. For parallel work list outstanding branches before closing.

</details>

## Callback

For each outcome, name the permitted next skill or action, its owner and inputs.
Include a route for an unexpected result. Load the callback before dispatch whenever a
reply is required, and put its fields and outcome routes in the request.

## Precedents

Append material events to the work item's communication record. A reusable case
identifies the initial condition, symptom, attempted action, human input, resolution
or open dependency, evidence and conditions under which another agent can reuse the
finding. Record elapsed time, model tokens, retries and human interventions when
attributable to this case. Unknown observations stay unknown. Link the precedent from
comparable future cases and verify its assumptions before applying it.
