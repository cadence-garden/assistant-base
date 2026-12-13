# Flow verification and maturity

## Verification and maturity

Catalog and routing changes use the shared testing strategy:
independent scenario expectations document intended behavior, while the UI presents
it. Reuse those expectations for static checks and bounded test-mode traces; do
not maintain manually synchronized, competing definitions. Test-mode observations
and full business execution are distinct evidence layers. A green graph or a
synthetic trace does not establish successful agent execution.

Each required acceptance criterion records pass, fail, blocked or not-run,
evidence location, verification method and conditions. File existence and active
skill metadata are not behavior tests. Deterministic checks prove structural
properties; browser checks prove inspected UI behavior; live runs prove only
their recorded deployment conditions. Independent verification receives the
artifact, criteria and raw evidence without the author's rationale.

Tests must detect unwanted drift using expectations derived independently from
the agreed contract. Change an expectation only for an authorized behavior change
or a demonstrated test defect, and record the reason in the verification evidence.
Do not generate expected snapshots from changed data or adjust assertions merely
to match an implementation.

Store one authoritative maturity assessment in the selected project/process registry;
projections and exports must agree with it. Preserve these meanings:

| Maturity | Required basis |
|---|---|
| Draft | At least an initial or abstract idea of potential agent work exists. A concrete task or agent design is not required; complete joint refinement and agreement are still ahead. |
| Proposal | Every applicable flow point has been jointly reviewed and agreed with the user; the structured schema, technical documentation and acceptance criteria define a complete scope ready for implementation, which has not started. The specification names a registered public entry skill for starting the flow. |
| Partially implemented | Some required behavior exists; list the remaining implementation or required verification gaps. |
| Implemented | Complete agreed scope exists and every required verification criterion passed. |
| Stable | Implemented, repeatedly used, tested, corrected where necessary and explicitly accepted as established. |
| Not assessed | A process step is present, but no agent-related idea has been recorded for it yet. Keep it visible for exploration; even an abstract potential use is enough to enter Draft. |

Transitions follow evidence, not a mandatory sequence. Completed joint refinement
can move Draft to Proposal when every applicable point has been reviewed, material
behavioral questions are resolved, the agreed specification is persisted, and
its `entrySkill` names a public skill in the canonical catalog with an existing
source definition. A missing name, an unknown skill or an internal helper does
not satisfy this entry requirement. The name designates the flow's public entry;
it does not certify implementation of the target or enable a consumer runtime.
Detailed text or an active discussion alone does not satisfy this gate. Record
the agreed version and agreement evidence; existing conversational agreement is
sufficient without a separate approval ritual. Refinement does not establish
implementation or Stable acceptance. Assess the current target revision only.
Earlier implementations remain useful experience and reusable source material;
they do not automatically assign Partially implemented or Implemented to a new
revision. Review and adopt an earlier implementation only when that flow is
selected in the agreed walkthrough; do not preemptively credit reuse across
the rest of the registry. Current-revision flow candidates remain Draft while joint refinement
is incomplete. Process contexts without an agent-flow idea stay Not assessed,
rather than inventing a flow or its readiness. This label is not a conclusion
that an agent is needed: an existing human activity or conventional pipeline
may remain sufficient. Unknown progress is a separate question from whether
an agent-flow idea exists. When an earlier implementation fully meets the agreed
current target, adopt it, run the required verification and move directly to
Implemented; rebuilding working behavior or passing through every intermediate
state is unnecessary. Partial verified reuse may establish Partially implemented
for that target. Retain the source and acceptance evidence for what was reused.
Changed requirements or contrary evidence trigger scoped reassessment. Record the specification version, source baseline, criterion
results, evidence references and assessment explanation when implementing an
assessment; extend the shared data shape if needed, without creating a second
status source. Do not retrofit unsupported evidence into existing badges.

Required checks depend on the change: inventory and source resolution; registry
tests; workspace boundary/link/manifest checks; discovery and runtime generator
tests; relevant flow tests. After model/UI changes, inspect both map and registry
in the browser, links restoring context and selected action, and exported data.
Refresh affected asset fingerprints under the app's existing contract.
