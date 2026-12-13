# Agentic Retro

Every role follows the [shared rule](../../instructions/explicit-user-direction.md#agentic-retro).
Capture reusable improvements during the current conversation: no public entry
skill, extra assistant, scheduled ceremony or automatic upstream publication.
Sprint retrospectives retain their separate purpose.

## Route before recording

Apply explicit user direction within its scope; do not require a second approval.
Keep effective behavior in the relevant consumer instructions/configuration and
verify its load path. Do not put an operative correction only in the journal.
An invocation-only exception expires with that invocation and does not become a
permanent default. Recording never authorizes implementation beyond the request.

Only reusable improvements belong in these two journals:

| Destination | Owns |
|---|---|
| `agentic_retro.consumer_journal` | Consumer wrapper, installation, onboarding, discovery and project configuration experience |
| `agentic_retro.plant_journal` | Shared role, skill, flow, rule, schema and runtime behavior |
| Project instructions/configuration | Company facts, product choices, repository bindings, team preferences and invocation exceptions |

Project-only corrections do **not** produce entries in either journal. Apply them
in their scoped source; use the project's own history if needed. No third retro
journal is required. An unaccepted suggestion is not an applied correction.

Before appending, check all three conditions:

1. **Transferability:** would the recommendation still make sense in an unrelated
   project, company and technology stack?
2. **Mechanism:** identify a missing capability, invariant or configurable policy,
   with a concrete trigger and observable expected result. Replacing proper names
   with placeholders alone is insufficient; avoid vague advice such as “be better”.
3. **Separation:** remove project names, people, repository/issue identifiers,
   absolute paths, product requirements, logs and conversation excerpts. Keep local
   evidence in its existing project source, outside these journal entries.

For example, “use this repository's branch” stays project configuration; “resolve
base branch and checks from the selected implementation target” is a Plant
capability. “this team prefers short replies” stays project configuration; a shared
output-length policy becomes a proposal only when the user requests reusable scope.
Do not turn a local preference into a universal default. If no useful neutral
mechanism remains, do not append. Uncertain routing stays in the current handoff
until resolved, never guessed. Mixed improvements get separate, linked IDs only
when each has a distinct change; never duplicate the same narrative.

## Bindings and migration

Use `agentic_retro.consumer_journal` for the consumer onboarding journal.
Existing projects may retain the legacy `agentic_retro.seed_journal` binding and
its existing journal path. Resolve that as an alias only when the current binding
is absent; conflicting values require reconciliation. Preserve existing history
and authored paths rather than renaming them automatically.

Resolve existing `agentic_retro.plant_journal` and `agentic_retro.consumer_journal`
bindings only when an actual reusable correction requires recording. First entry
creates no journals or empty journal bindings. If a required recording destination
is absent, confirm distinct consumer-owned paths and create from the
[template](../instances/templates/agentic-retro.template.md) only with an actual
accepted record; installed Plant resources remain read-only. Never invent a test entry.

Preserve explicit bindings and existing history byte-for-byte. The legacy
`agentic_retro.journal` key is a fallback for Plant only, never for the consumer workspace. Keep that
file and binding on migration; confirm any needed explicit Plant binding to the same
path and a separate consumer binding only when actual recording needs them. Do not reclassify, shorten or move old entries
automatically. New entries follow this contract even when old ones do not.

Both journals must be trackable in consumer version control. Check applicable
ignore rules; fix only their exclusions. Never force-add private material or
commit/push automatically. Report untracked records when relevant. Updates must
preserve histories and consumer instructions. During ordinary work read current
instructions and only the journal tail needed for appending or retry checks;
full-history analysis happens only when requested.

## Compact record — mandatory

Use the template: one heading and exactly six bullets, **at most 120 words and
12 nonblank lines per entry**, including metadata. One idea per entry. No nested
lists, long sections, transcripts, execution logs or embedded evidence. Summarize
before writing; a link is not permission to include identifying project details.

- **Context:** affected role/flow, consumer workspace version/revision/dirty state and resolved
  installed Plant version. Use `unknown` for unavailable values; never guess.
- **Gap:** one neutral, observable failure or missing capability.
- **Change:** concrete reusable behavior and condition; configuration where needed.
- **Why:** one sentence explaining the outcome improved.
- **Status:** `proposed`, `implemented locally`, or `verified locally`, plus the
  actual verification and its limit. Local adoption never means released upstream.
- **Source:** minimal non-identifying request reference or “current user request”;
  optional related retro ID. No private tracker links or project-specific paths.

Heading: stable destination-prefixed ID, actual date/time with timezone, short
neutral title. Read versions from the current consumer workspace and actual installed package
metadata, not a latest-release guess. A consumer workspace without a declared version is
`unversioned`; include revision/dirty state when available. Unknown metadata
alone does not block recording.

## Append safely

### After-change checkpoint

After a requested change to a flow, role, rule, output or setup, perform this
routing/capture check before reporting the change complete. Return the actual
entry ID, a related existing ID for a duplicate, or a material no-entry reason
(for example, a consumer-only preference with no transferable mechanism).
Unwritten accepted records remain `recording pending`. An applied change is not
proof of capture. The optional pure helper
[`retroCheckpoint`](../../scripts/lib/retro-checkpoint.cjs) classifies the outcome;
it does not write a journal or supply missing authority. Apply this contract's
neutralization, six-field record and single-writer readback rules when recording.
Do not create empty journals, promote project preferences, or repeat an existing
entry simply to satisfy the checkpoint.

The acting agent owns routing and capture. No role is exempt from this decision;
restricted delegates return a compact candidate and its destination to the
coordinator, identifying persistence still pending. Pass only the common rule and
relevant scoped corrections, never the whole history or material that biases an
independent judgment. Capture grants no broader code, tracker or publishing rights.

Coordinate a single journal writer. Reread the latest tail before appending; an
identical existing entry is a no-op. A reversal or follow-up gets its own entry
referencing the prior ID, with only the new information. Repeated observations
without new actionable information do not create another entry. Preserve previous
bytes; reconcile partial writes before retrying. Do not rewrite old history or
create periodic recap entries. Archive/compact history only when explicitly asked.

Read back the appended record and verify its destination, abstraction, size and
truthful status. If the correction was applied but recording failed, report
`applied; recording pending`; retry recording without applying the correction a
second time. A proposal is never described as implemented or verified.
