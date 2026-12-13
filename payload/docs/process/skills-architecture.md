# Skill architecture
Skills declare bounded work; flows coordinate skills and specialists under a
conversational Gardener. A declaration is not activation or proof of native dispatch.

| Component | Responsibility |
|---|---|
| Gardener task map | Names/descriptions, ownership, prerequisites and selected entry paths |
| Public flow | Scope, ordering, delegated assignments, human gates and result verification |
| Internal capability | Exact inputs/effects/results under its caller's authority |
| Mechanical adapter | Provider/runtime translation without independent process decisions |

Read baseline, project context and the selected task's contracts only. During an
ordinary process operation keep authoring templates dormant; during authoring load
only applicable definition/schema/template contracts. Process packages declare their
own lifecycle vocabulary and role meanings. Reuse canonical implementations via
installed ownership-aware resource references; do not copy dependency libraries.
Follow [flow definition](flow-schema.md), [context authoring](context-efficient-authoring.md)
and [verification](flow-development.md) when changing a capability.
