# Base Assistant · Ask a question

Loaded when you have a question. Who gets it stands in
[Cards and callbacks](cards-and-callbacks.md). The command knows the way, keeps the record
and writes the messages; you bring the words.

`cadence-assistant-base question <operation> <file.json> --station <your address>`

Run it in the folder of the project. **Always name your station:** without it, another
chat's could be taken. Your address is the one other chats send to; never invent one.
Write each input as a file of its own in `.cadence/questions/`.

## Before your first question

`station` with `{"owner": "Writer", "address": "<yours>", "up": "<who started you>", "down": []}`.
`up` is `null` only for the top assistant. A chat you start later: name it in `down` by the
same call.

## Ask

Look yourself first. Then `ask`. The top assistant has nobody above it: it asks the person
by its own rules, without this call.

```json
{"requestId": "price-date", "correlationId": "order-7", "upstreamRequestId": "order-7",
 "question": "When does the price list change?", "kind": "fact",
 "item": "price-list", "area": "sales", "options": [], "recommendation": null,
 "holding": {"blockedStep": "write the page", "checkpointRef": "docs/page.md"},
 "sourcesChecked": [{"source": "handbook", "state": "read", "finding": "names no date"}],
 "redReason": null}
```

- One question in plain language, clear to someone who does not know your work.
- `kind`: a `decision` or `preference` has two or more `options`, each
  `{"option", "consequence"}`; a `fact` or `access` has none.
- `recommendation`: `{"answer", "reason", "reversible"}`, `null` only for a fact. Where there
  are options, `answer` is one of them word for word.
- `state` of a source: `read`, `absent`, `inaccessible` or `unread`.
- `redReason`: one word when only a person may decide. `merge`, `release`, `external` and
  `authority` can also be answered by a permission that a person has recorded; `protection`,
  `security`, `deletion`, `irreversible` and `money` never.

## After every call

1. Send each `send` in `messages` to its `to`, word for word. The command sends nothing.
2. Then look at `state`:

| State | What you do |
| --- | --- |
| `asked`, `passed-on`, `waiting`, `linked` | Go on with other work |
| `answered`, with `goesOn` | Take up the held step with that answer, once |
| `returned-not-mine` | Nobody could answer: keep the step held and report it |
| `needs-judgment`, `ask-person` | See [A question arrives](question-receive.md) |

When the answer arrives, load `question.receive`.

After an error nothing was saved: correct what it names and call again. Never write a
message by hand.

`cancel` takes back your own question: `requestId`, `reason`. `status`, without a file,
shows what is open; look there at the start of a session and before you end your work.

Chats of two projects have no common folder. There the
[question card](../../../cards/question-card.md) goes on.
