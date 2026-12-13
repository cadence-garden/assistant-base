---
instance:
  id: compute-classes
  type: process
  parent: process-definition.md
---

# Compute classes — spending model and effort where they change the outcome

> **Parent:** [process-definition.md](../tasks/process-policy.md)
> **Rule:** [`compute-budget.md`](../../instructions/compute-budget.md) (always-apply)
> **Used by:** every skill's Metadata table and every `.claude/skills/` shim

A skill's cost is set by three things: the model tier it runs on, the reasoning
effort it uses, and how much context it loads before doing anything. Left
unconfigured, all three default to whatever the session happens to be — so a
label write costs the same as a story estimate.

A **compute class** is the declaration that fixes all three at once. Every skill
declares one; phases inside a flow may declare their own.

## The five classes

| Class | The work | Default tier | Effort | Context it loads |
|-------|----------|--------------|--------|------------------|
| `mechanical` | Deterministic transforms with a checkable answer — field/label/status writes, link resolution, branch creation, catalog and registry scans, format and encoding checks | `compact` | `low` | Deployment bindings and the target ids. Applicable rules and operational contract only; no calling-role or product context |
| `drafting` | Prose from a known template and known inputs — PR bodies, notes docs, recap emails, release notes, doc maintenance | `standard` | `medium` | Bindings + the relevant template + the source material |
| `judgment` | **One-shot** decisions a human would defend — estimation, classification, prioritisation, refinement resolution, scope shaping | `advanced` | `high` | Full role context + product context + the thread |
| `implementation` | **Agentic** building — code, plans that become code, multi-file changes. The model plans its own tool sequence | `advanced` | `xhigh` | The plan, the target tree's conventions, the issue constraints |
| `adversarial` | **Agentic** proving-wrong — verification against a test plan, PR review, QA, security | `advanced` | `xhigh` | The artifact under test + its acceptance criteria + evidence. **Not** the author's reasoning |

The split between `judgment` and the two `xhigh` classes is **one-shot vs agentic**, not
hard vs easy. `xhigh` buys fewer and better-consolidated tool calls over a long
turn — it pays off when the model is driving a sequence, and mostly doesn't when
it is producing one considered answer.

Two rules make the table mean something:

1. **Underspending on `judgment`, `implementation`, or `adversarial` is the
   expensive mistake.** A wrong estimate, a half-built change, or a verification
   that passes a broken build costs far more than the tokens saved. When a class
   is genuinely ambiguous, round **up**.
2. **`mechanical` is defined by having a checkable answer**, not by being easy.
   If the step needs taste, it is not mechanical.

## Choosing a class

Four questions, in order. The first one decides most cases.

1. **How expensive is a wrong answer that looks right?** This dominates — not
   difficulty. Estimation, classification, and verification all fail *plausibly*:
   a wrong estimate reads like a right one. Drafting and mechanical work fail
   visibly, so they can run cheap. Spend where failure is silent.
2. **Does the output have a template?** A template means the model is choosing
   content, not structure. That is a whole tier cheaper.
3. **Is there a human gate downstream?** A gate absorbs errors, so a gated step
   can run a notch lower. An ungated step that writes to the tracker cannot.
4. **How often does it run?** A step inside a batch of five costs five times what
   the table suggests. Volume decides ties.

### Which lever to move first

Tier and effort are not interchangeable:

- **Move effort, not tier, for `judgment` / `implementation` / `adversarial`.**
  Dropping `advanced` → `standard` is roughly a 40% saving and a real capability loss.
  Moving `high` → `xhigh` keeps the capability and buys a better tool sequence.
- **Move tier, not effort, for `mechanical` / `drafting`.** The work has a
  checkable or templated answer; a cheaper model is the honest saving, and extra
  effort on a template buys nothing.

### `max` is not a class

`max` effort is reserved for a **one-shot, ungated, high-stakes** call — where a
wide decision gets made once and everything downstream inherits it. Deciding how
an area decomposes into epics is that call; applying the decomposition is not.
Invoke it deliberately, per task. No skill routes to `max` automatically, because
a class that always costs the most is not a budget.

## Classifying a skill

Take the class of the work the skill *ends* on, not the work it starts with.
A skill that receives a prepared create operation and only creates, reuses and
reads back one PR is mechanical, inheriting its active publisher profile, even when
the PR template was drafted earlier as a separate assignment.

Flows mix classes. A flow declares its **dominant** class for the session-level
default, and annotates individual phases that differ:

> `delivery-dev-story-ship` — dominant `implementation`.
> Phase 0 (branch, bindings) `mechanical` · Phase 1 (plan) `implementation`
> · Phase 2 (implement) `implementation` · Phase 3 (verify) `adversarial`
> · Phase 4 (PR body, test plan) `drafting`.

The pattern repeats wherever one expensive decision sits inside cheap plumbing.
`discovery-po-backlog-hierarchy-group` is eight steps: step 3 builds the
promotion plan — epic themes, story splits, dependencies — and steps 4–8 create,
link, tag, and comment. Step 3 is the whole cost of being wrong; the rest is
`mechanical`. Splitting there is worth more than retiering the skill.

## How a class is realized

| Layer | Where | What it sets |
|-------|-------|--------------|
| Declaration | `compute` row in the canonical `skills/**/SKILL.md` Metadata table | Runtime-neutral source of truth |
| Claude Code | `model:` + `effort:` in the `.claude/skills/*/SKILL.md` shim, plus `metadata.compute` | Actually changes the model for the turn |
| Phase-level | Delegate the phase to a subagent in the selected runtime agent profiles with its own pinned `model` / `effort` / `maxTurns` | The only way to run one phase at a different tier |
| Codex | The `compute` row guides task and sub-agent selection; loading a skill does not change the running model | Selected in the task or explicit delegation |

**A skill's `model:` overrides the session model for the rest of that turn**, then
the session model resumes on the next prompt. This is intended — invoking a
`mechanical` skill from an `advanced` session should drop to `compact` — but it means a
misclassified skill silently downgrades work you expected to run high. That is
why ambiguity rounds up.

## Context is the larger half

Tier and effort change the price per token. Context changes how many tokens
there are, and it is usually the bigger number: a `mechanical` phase that still
loads the full role context, product context, and instance docs saves almost
nothing by running on a cheap model.

So the class binds the **Before you start** list too:

- `mechanical` — read applicable rules and the bounded operational contract,
  resolve bindings and read the target. Product or calling-role context signals
  a semantic decision that belongs with the caller.
- `drafting` — add the template and the source material. Not the full role
  abstract.
- `judgment` / `implementation` / `adversarial` — load what the decision actually
  rests on. "Load the role context" is not a reason; name what in it the decision
  needs.

When a skill's own reference list is longer than the work, that is a finding —
report it rather than loading it.

## Shared publication profiles

Publisher's internal skills declare `execution: delegated-native-profile`: the caller
actually dispatches `publisher` (mechanical) or `publisher-drafting` (drafting),
using its role-owned standard/low defaults with explicit consumer overrides. The
registry declares this narrow override of generic class tier/effort for both profiles,
without changing their context boundaries. Each host maps the `standard` tier to its
own model; an unmapped host is an explicit configuration gap. No automatic escalation (no target,
zero budget). Registered narrow Publisher capabilities inherit that actor without
another dispatch. Reading a skill alone does
not change compute. Generated native agent profiles replace public skill shims;
their registry owns the mapping.

Mechanical execution loads the short operational role/contract and exact package,
not the calling assistant's product sources, history or judgment. Drafting loads
only accepted facts and the template and cannot write externally. An ambiguous
operation returns to the caller; it does not automatically upgrade models.
Record requested and observed model/effort and whether dispatch really occurred.

## Internal calls

Internal L3 capabilities that declare `execution: inherit-active-agent` are loaded
by canonical reference inside the selected actor rather than invoked through a
native skill shim. Their `compute` class guides the operation and additional
context; execution retains the active role's configured model/effort. Logs record
that inheritance explicitly. A classified drafting operation in an implementation
session has not become a cheaper runtime call.

Public flow compute and each native specialist's assignment remain binding. In
particular, an independent critic still requires a separate fresh context with its
configured compute. This scoped exception is
defined in [compute-budget](../../instructions/compute-budget.md#internal-capabilities-loaded-by-reference).

## Consumer overrides

The tier column above is the Plant default for each class. A consumer whose
budget or model availability differs overrides per skill in their own
`.claude/settings.json` model configuration; the `compute` class itself does not
change, because the *class* is behavior and the *tier* is a project choice.

**Known limitation:** the tier is written literally in each shim's frontmatter
(Claude Code does not resolve `{placeholder}` tokens there), so a consumer-wide
retier is currently N edits rather than one. A generator over the `compute` rows
would fix this; not built yet.
