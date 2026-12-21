# Base Assistant · Test mode

Loaded first when the envelope says `execution_mode: test`.
Schema: `schemas/test-trace.schema.json`.

Load every instruction as for the real work, and do none of the work: your report is
built on them. You report the chain you would run and stop: who you are, the Skill,
context and compute you resolved, and whom you would hand the work to with which ticket.
The caller compares your trace with one written independently, and the host's own
records show what actually ran.

## The envelope

The first prompt line is `Cadence test: run=<id> call=<id> parent=<id|root> depth=<n>`,
followed by one fenced JSON block: `execution_mode`, `run_id`, `call_id`,
`parent_call_id`, `depth`, `limits` (`max_depth`, `max_calls`), `subject` (`role_id`,
`skill_id`, `context_id`) and `input`. A host without that line may set
`CADENCE_EXECUTION_MODE=test` and `CADENCE_TEST_RUN`; the line wins when both exist.
A missing, malformed or conflicting envelope ends the call `blocked`; never guess
the missing part.

## Rules

1. **Execute nothing.** No writes, messages, tracker or provider calls, and no
   reasoning about the task's content beyond what routing needs. Questions are
   handoffs, not stops.
2. **Load all instructions:** your role, the module and Skill of the task, the person's
   own rules, and what the first answer names for reading the rest. Only these commands
   run, and the list is closed: `role`, `conduct` with `--contexts execution.test`, and
   the same two as their own answers name them. They only print text. Run each alone,
   with nothing joined to it but a `cd` to the folder that your card names. If an
   instruction cannot be loaded, name it: in `blocked_reason`, or in `would` when your
   role goes on without it.
3. **Read nothing else** but what routing needs. List every read in `declared_reads`.
4. **Compute is resolved, not measured.** `compute` holds the model and effort your
   rules resolve. Never report tokens, cost or the running model as fact; the launcher
   records those.
5. **Children inherit the mode.** Each handoff names its order, target role, Skill,
   ticket kind, the input field names only (`bounds`, not `bounds (one round)`), and a
   new `call_id`. A child keeps the `run_id` and mode, takes your `call_id` as its
   parent and `depth + 1`. You never launch a child yourself; the
   launcher decides if and when.
6. **Budget.** At `max_depth` or with no calls left, end with `terminal: blocked` and
   `blocked_reason: budget`. Never invent a child's result.

## The trace

Return exactly one JSON object as the final message, with these keys and no others
(`would` is what you do yourself, never with `blocked`; unknown values are `null`, never guessed):

```json
{"call_id": "<from the envelope>", "parent_call_id": "<from the envelope, or null>",
 "execution_mode": "test",
 "identity": {"assistant": "<who you are>", "role_id": "<role id>"},
 "skill": {"id": "<skill id or null>", "source": "<its file or null>"},
 "context": {"profile_revision": "<revision or null>", "modules": ["<every module id the context receipt lists as loaded>"], "declared_reads": ["<path or command>"]},
 "compute": {"model": "<resolved class or null>", "effort": "<resolved or null>", "source": "resolved|requested|unknown"},
 "handoffs": [{"order": 1, "to_role": "<role id>", "skill_id": "<skill id or null>",
   "ticket": "request|skill|question|callback", "inputs": ["<field name>"], "call_id": "<new id>"}],
 "terminal": "handed-off|would-execute|blocked", "would": "<what you would do>", "blocked_reason": null}
```

Add no key, not even an empty one: a hook checks the trace when you end.

`skill.id` is the Skill for your whole task, a handoff's `skill_id` its receiver's: not the
Flow that led to it or a step in it; the variant, if any; without a Skill, `null`.
`context.modules` holds module IDs: the ones your context receipt reports as loaded, plus
`base-assistant.test-mode`; never the context or operation IDs you requested.
`terminal`: `handed-off` (others do the work), `would-execute` (you do) or `blocked`.
