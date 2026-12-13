# Base Assistant · Compute

Loaded when resolving effective compute before dispatch. Source: "Model, effort
and escalation".

## Defaults and overrides

Every Assistant records a portable default model class, effort, work class, the
reason for that choice, escalation conditions and the deployment binding needed to
execute it. Explicit project or role settings override defaults. Keep the selected
Skill's requirements and explicit role exceptions. Record each override and its
authority; a missing setting is not permission to guess.

| Class | Capability | Typical work |
| --- | --- | --- |
| `compact` | Bounded extraction and checkable transforms from exact inputs | Source acquisition, tracker lookup |
| `standard` | Reliable templated synthesis and routine coordination | Drafting, prepared publication, configuration reconciliation |
| `advanced` | Complex judgment, multi-step construction, adversarial review | Product decisions, engineering, QA, cross-domain synthesis |

Classes are Cadence capability classes, not vendor aliases. Prefer deterministic
tools when exact rules decide the answer. A role default never overrides a more
specific effective requirement.

Effort is separate: `low` exact bounded work, `medium` routine synthesis, `high`
substantial judgment, `very-high` sustained implementation or adversarial work
(the former `xhigh`; never collapse it to `high`). Maximum effort is never an
automatic default. Work classes map by default: mechanical → compact/low, drafting →
standard/medium, judgment → advanced/high, implementation and adversarial →
advanced/very-high. Explicit role overrides stay valid.

## Escalation and limits

Automatic compute escalation is off: zero automatic escalation calls and zero extra
spend. On conflicting evidence, missing sources, failed verification, unavailable
bindings or an exhausted budget, return the evidence and incomplete result to the
named caller with a proposed target class/effort where justified. A changed
assignment needs explicit authorization, a finite budget, a retry limit and a stop
condition. No recursive upgrade chains. Missing authority is not solved with compute.

## Deployment binding and evidence

The project binding maps class and effort to an actual model and controls, one
binding per host (Codex, Claude Code, others). Concrete model names live there.
Unknown mappings stay **unconfigured**: stop the dependent dispatch; never silently
downgrade or substitute. Keep source configuration, requested settings, observed
settings and enforced limits as separate facts; record unavailable observations as
**unknown**. Reading a card does not retier a session or prove runtime support.
