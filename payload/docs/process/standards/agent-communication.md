# Agent communication standard · v1

Use one communication record under each work item (for example a Story) that enters
a run. The caller gives the next agent the information needed to act and defines what
a useful reply looks like. Keep decisions, errors and recoveries on the record so
another agent can resume from evidence.

Base standard: [Cadence issue standard](issue-standard.md) v1. Link the work item,
run, Flow and step. Use the same request ID across retries. Parallel branches receive
distinct request IDs and a shared parent run ID.

## Request card

<details><summary>Request and reply template · v1</summary>

**Caller completes before dispatch**

| Field | Value to supply |
|---|---|
| From → to | Calling role, receiving role or skill, and return destination |
| Request | Specific question or action; input issues, references, scope |
| Reply required | Yes or no; if yes, specify required fields and acceptance criteria |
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
