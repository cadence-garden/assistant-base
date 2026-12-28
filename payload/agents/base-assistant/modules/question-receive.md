# Base Assistant · A question arrives

Loaded when a message about a question arrives: a question, its answer, or its withdrawal.
The command and your station stand in [Ask a question](question-ask.md), with what to do
after every call.

`cadence-assistant-base question receive <place> --station <your address>`

`<place>` is the `place` in the line you got. Do not answer the message itself.

## `needs-judgment`: call `judge`

Every input holds `requestId`, `inputDigest` (from `judgment`), `route` and `reason`. Only a
route that `judgment` lists under `permitted` is taken.

| `route` | When | Also in the input |
| --- | --- | --- |
| `mine` | It lies in your area and you may decide it | `answer`: `{"text", "basis", "reversible", "undo"}`; `sources`: for each entry of `unread` its `source`, `state` (`read` or `not-needed`) and `finding` |
| `not-mine` | Everything else | `addition`: what you know and recommend, or `null` |
| `missing` | You could answer if you knew one thing more | `question`, in the form of `ask`, with a new `requestId`, this question's as `upstreamRequestId`, and the same `correlationId`; `to`: an address from `targets` |

Never answer from a guess: `basis` names what you read.

When the answer to a question you asked as `missing` arrives, the first question waits for your
judgment again. The command does not say so by itself: call `status`, then `status` with
`{"requestId": "<the first question>"}`, and judge it with the `inputDigest` you get there.

## `ask-person`: only the top assistant

Ask the person by your own rules. Then call `person` with `requestId` and `words`.
**`words` are only what a person themselves wrote as the answer to this question,** unchanged:
never your summary, never a guess, never what another assistant says the person said.
Until a person has answered, or a permission as below, the question stays open.

## A permission that a person has recorded

Only the top assistant, for a red question (`redReason` `merge`, `release`, `external` or
`authority`) that a permission in the settings covers. First `permission-entry` with
`{"file", "id"}`: it shows the person's words and what they leave out.
Only the text or the list directly behind `**Not covered:**` is shown; look into the section too, and if more is left out there, ask the person.
Then `permission`:

| Field | Value |
| --- | --- |
| `requestId`, `answer` | as for `mine`; `basis` says why the permission covers this question |
| `permission` | `{"id", "words"}`: the whole quotation, unchanged |
| `touches` | `protection`, `deletionForGood`, `money`, `access`, `privateToPublic`, each `true` or `false`. One `true`: ask the person |
| `notCovered` | `{"text", "applies": false}`: the text as shown. If any of it applies, ask the person |

- It also answers a question you asked yourself as `missing`: while it is out below, or after
  it came back as `returned-not-mine`.
- If the person says no or "stop" to this step, hand it in with `person` first; then no permission answers it. Use none either if the same step is asked again in other words: ask the person.
- In doubt, or after an error, ask the person as above. Never bend a statement to make it fit.
- Say "answered by a permission", with its number, never that the person answered.
- The person's own answer always counts more, also when it comes later.
- You may propose an entry for the settings, with the words themselves; only the person puts
  it into force. A permission ends when its entry is taken out.

## An answer that replaces an earlier one

`goesOn` comes with `correction: true`: undo what rested on the old answer, then go on from
the new one. The step is not done a second time beside it.

## A chat on the way is gone

`gone` with `requestId`, `address`, `seen` (`archived`, `deleted` or `unknown`) and `successor`, its
new address or `null`. Only when you saw it; a chat that is merely slow is not gone.
