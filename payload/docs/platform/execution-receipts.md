# Execution trace receipts

When the caller supplies a run identity and a trace receipt contract, an executing
agent returns bounded observations for that run. This passive contract does not
select a host, activate a role, write storage or grant tool/provider authority.
The caller chooses storage and delivery; missing transport remains a gap.

| Receipt | Contents |
|---|---|
| Work step | Stable step ID, short label, kind, actor, actual parent step, status and observed checkpoints |
| Execution context | Why the work was started, bounded supplied-input summary, observed result; unknown values remain null |
| Decision | Evidenced alternatives with stable IDs and short labels, chosen ID, brief deciding facts |
| Human input | Question, offered choices when known, observed response and respondent |
| Failure | Classified error, safe factual summary, evidence reference and next repair when known |
| Result | Artifact references, observed checks and supported runtime call receipts |

Use tool, agent, skill, check, handoff, decision and input kinds supplied by the
caller. Observe starts before execution and finishes after results when possible.
Keep missing timing, runtime, model, usage and cost unknown. A retrospective
snapshot is explicitly labelled; its capture timestamp is not the original
execution time. Never invent a start or alternatives to fill a trace.

Decision rationale is a concise factual explanation, not hidden reasoning,
transcripts or prompts. Exclude secrets and private payloads; preserve only the
necessary summaries and references. Do not include unexecuted options as work.

The assigned run lead allocates that run's event sequence and persists receipts.
Delegates return receipts rather than racing to write the parent's run. A delegate
explicitly assigned its own child run may own those child records and returns its
identity to the parent. Runtime usage is counted once, with actual parent/root
links; it is not copied into parent and child under unrelated call IDs.

The caller supplies the project-owned trace destination before dispatch. Agents
use its validated writer or return receipts to the lead; they do not modify a
viewer, copy viewer data or reconnect it. Display and live refresh belong to the
consumer integration, outside this passive contract.

Input provenance is explicit: user input, documentation, tool result, previous
step or agent assessment. Supply bounded evidence pointers and short summaries
for every new work step; mixed sources may coexist. Missing sources remain unknown
and must not be inferred from the author or rationale text. The consumer receipt
contract uses `execution.sources` entries with `kind`, `reference` and `summary`;
old receipts remain compatible without fictional provenance.

For concurrent work, retain actual parent-step ownership and each step's observed
start/finish checkpoints. Receipt arrival order does not establish execution
sequence. Overlapping sibling intervals are parallel; missing timing remains
unknown. A parent relationship means containment, not a guessed dependency.
