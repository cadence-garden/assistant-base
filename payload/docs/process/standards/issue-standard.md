# Cadence issue standard · v1

Use this layout when creating or updating an issue that a Cadence process reads or
writes. Flow, Assistant, Skill, Standard and work-item standards inherit it. A
type-specific standard links this one and records only its additions. A project may
publish its own canonical copy (for example as a tracker issue); instances then
reference that copy and the version they apply. Project templates still take
priority through [publication templates](../publication-templates.md).

## Description

Lead with what the issue is for and who uses its result. Describe the expected
outcome and how a reader can recognize it. For a Flow, show the input, the sequence
or branches, and the output. Link the issues that define its participants and
downstream consumers.

<details><summary>Agent instructions</summary>

- Base standard version: 1. Record the canonical standard reference and the applied
  version in every instance. A type-specific standard links its parent and records
  only its additions.
- Use stable references for entities and steps. For a Flow, record its selection
  criteria, limits, skill or assistant at each step, conditions for retry and exit,
  and result reference. Mark unverified settings explicitly.
- For each handoff, name the receiving agent or skill, what input it receives, the
  result it must return, its format and destination, and who checks acceptance. For
  parallel branches, identify which results the caller waits for and how to report a
  missing result.
- Update only sections owned by the standard. Preserve authored content, decisions,
  existing comments, issue relationships and operational settings.

Agent handoffs follow the [agent communication standard](agent-communication.md).
Before delegating, load its [request card](agent-communication.md#request-card) into
the step context. If a reply is required, load the
[callback](agent-communication.md#callback) before dispatch and include its fields and
outcome routes in the request. On a failure, workaround or reusable resolution, load
the [precedent](agent-communication.md#precedents) rules, attach the evidence to the
communication record and link the technical issue if one exists.

Loop specification (v2): for each repeating step, record the candidate filter, local
IN and OUT predicates, evidence, attempt limit and fallback resolution on the
executing issue. For one-pass work mark the loop as not applicable. Version 2 adds
how attempts are counted; a v1 record stays valid and is read with these rules.

- Check the OUT predicate before each attempt and after its result. Check success
  before applying the attempt limit, so a successful last attempt counts as success.
- An attempt is one run of the work with evidence that it ran. A replay of the same
  attempt, a status check or a wait for a callback does not consume an attempt.
- Persist the attempt count, its evidence and the next step on the executing issue.
  Resume from the saved count; an escalation carries the count, limit and fallback.
- At the limit, stop repeating and exit with `limit_reached`. Record the resolution,
  last evidence, remaining problem, next owner and action. For example, with a limit
  of 10 an unsuccessful tenth attempt exits with the problem documented; 10 is an
  example setting for a step, not a default.

</details>

## Comments

Start each substantive update with the outcome or decision in plain language. Link
its evidence and name the next action when one is pending. Put machine-oriented
details such as run ID, revision, step and retry state in a closed-by-default Agent
details block. Add a new comment for a later decision so the original remains
traceable. Voice follows [comment voice](../comment-voice.md).

## Child issues and references

Use a native sub-issue, where the tracker supports one, for an owned part or
specialization. The parent describes common behavior; each child names its parent
and describes its own scope, outcome and differences. Link shared assistants, skills,
inputs and consumers as references. A shared participant may appear in several
workflows.

## Issue type

When the selected process binds an issue-type field on its tracker project (see
[issue taxonomy](../issue-taxonomy.md)), every issue added to that project must carry
an explicit value in that field. During intake or migration, select the applicable
type, write the value and read it back on the project item. Create a missing option
only for an agreed type and with the authority the taxonomy requires. A title, label
or parent relationship does not supply this value.

The default issue body is the [issue template](issue-template.md).
