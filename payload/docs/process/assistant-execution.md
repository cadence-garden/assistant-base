# Choose the execution boundary

Select the smallest supported mechanism that preserves the task's judgment,
authority, quality and independent-review requirements. This contract does not
launch agents, set a model or intercept tools.

| Mechanism | Use when | Required boundary |
|---|---|---|
| Deterministic code or a tool | Exact inputs and rules fully determine the result. | Validate inputs, permitted effects and observable output; return semantic ambiguity to the caller. |
| Inline assistant work | A small decision uses context already held by the owner and needs no independent role or model change. | Keep the current identity and actual runtime; reading a module is no retiering. |
| Isolated delegate | Substantial bounded work needs separate expertise, context, independent review or a different supported compute profile. | Load its interface in the parent; give the child a fresh bounded assignment and its own behavior resources. |

Do not spawn a model for deterministic bookkeeping merely to claim lower cost.
Do not reload a specialist's implementation in the parent merely to dispatch it.
An interface defines responsibility, required inputs, output/evidence, accepted
absence, authority, prerequisites and escalation. The child resolves behavior and
all applicable project constraints. A parent may inspect implementation for review;
that does not transfer execution ownership.

Before dispatch, declare requested model/tier and effort (or explicit inherited
selection), context sources, call/turn/token or time budget, retry limit, stop
conditions and escalation trigger/target/budget. Concrete values belong to the
confirmed project/runtime binding, never this portable contract. Preserve task
critical constraints even when they exceed a proposed context budget; report the
conflict. No automatic escalation beyond declared authority or budget.

Check the actual host's supported isolation, model/effort, permissions and transport.
Record requested settings separately from observed settings and enforcement.
Unsupported controls remain unavailable; a prompt cannot create a sandbox, change
models or guarantee a budget. Do not claim a cheaper model ran from configuration
alone. Use a clean context/no-history option when supported and supply only the
bounded handoff, core, selected modules and applicable project additions. If the
host cannot prevent full-history inheritance, stop isolated dispatch and report
that limitation to the owner; do not silently fall back to inherited history.
A refused start of a delegate or chat holds that start on every route: never ask another
assistant or chat to start it. Take only a route the refusal names, such as a proposal
the person starts; otherwise report the need to your parent, leave that part held and go
on with independent work, by agents and existing chats where that helps.

Every handoff preserves consumer root and allowed paths, task inputs, relevant
constraints, source/version, authority, checks, expected output, run identity and
known gaps. Return result, exact revision, evidence, partial effects and escalation.
The parent independently reconciles outputs and reviews the exact revision before
its next gate. Independent work runs side by side by default and dependent steps one after
another ([work side by side](../../instructions/parallel-agents.md)). A delegate
needs a real benefit over its own setup and reconciliation. An empty child result is
a gap. Keep actual child usage distinct and deduplicated under the recording contract.

For an established role without an explicit interface, see
[role compatibility](role-compatibility.md).
