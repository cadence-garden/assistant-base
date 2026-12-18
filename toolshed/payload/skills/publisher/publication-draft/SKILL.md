---
name: publication-draft
description: Draft local publication text from a caller-supplied template and verified sources for the caller to accept or revise, with no external writes; selected only when a caller explicitly assigns a draft package to Publisher.
---

# Draft publication text


Card: [ticket.md](ticket.md)
Owner: Publisher (`publisher`)

Optional and only on explicit assignment: never an automatic stage of execution and never a user command. Callers that draft their own text do not use this Skill. A completed draft says nothing about publication or domain acceptance.

## Metadata

| Field | Value |
| --- | --- |
| level | L3 |
| compute | work class `drafting` · model class `standard` · effort `low`; no automatic escalation |
| owner | `publisher` |
| execution | `delegated-native-profile`, native profile `publisher-drafting` |
| status | `candidate` |
| execution_contexts | `prepared-publication`, `development-ship`, `source-design-stage` or another caller-declared context; context adds no authority |

## Inputs and prerequisites

IN (from the card): absolute `package_path` and separately trusted `expected_sha256`; package `mode: draft`, `profile: publisher-drafting`; `caller` (role, context, run, assignment) with empty `permitted_actions`; hashed template and source `payloads` under `artifact_root`; `draft {template_payload, source_payloads[], output_path (absolute, under artifact_root), acceptance_criteria[]}`; empty `operations`; return route and provenance. Package shape: [package.template.yaml](../publication-execute/templates/package.template.yaml); trust rules: [package contract](../publication-execute/references/package-contract.md).

A missing required field, a digest mismatch, any operation or permitted action, or an output path outside `artifact_root` returns `blocked` naming the fields; nothing is written.

## Procedure

1. **Validate.** Recompute the canonical digest and compare with `expected_sha256`; require draft mode and profile, hashed template and sources, absolute output path inside the ignored, untracked `artifact_root`, caller acceptance criteria, empty `operations` and `permitted_actions`. Deterministic helper: `validate-publication-package.py` from `payload/scripts/` in `@cadence-garden/assistant-base` (the tools' own package; resolve its root from `@cadence-garden/assistant-base/package.json`, because its `payload/` is not an exported module path): run `node <assistant-base root>/bin/cadence-assistant-base.cjs python <assistant-base root>/payload/scripts/validate-publication-package.py <package_path> --expected-sha256 <trusted digest>` (Python 3.11+ with PyYAML, resolved by Assistant Base; exit 127 means none is installed and returns `blocked` with the install steps it prints). Only exit 0 with `Valid draft publication package <id> (offline only)` continues; any other result returns `blocked` with the validator's message, and nothing is written. Publisher never replaces the validator with its own checks.
2. **Draft.** Read only the assigned template and sources. Produce the requested prose preserving source links, verified claims, required sections and explicit uncertainties. Do not infer product readiness, resolve design disputes, classify feedback, invent evidence or change audience and scope. Missing material becomes a precise gap, never a fabricated statement.
3. **Write locally** to the packaged `output_path` only.
4. **Check** each acceptance criterion against the draft and record the observation (met, unmet, not checkable); do not accept the draft.
5. **Return** the draft hash, template and source hashes, observations, unresolved inputs and the next step: the caller reviews, accepts and hashes the accepted bytes into a new execute-mode package for publication-execute.

```mermaid
flowchart TD
  A["Card: draft package + trusted digest"] --> B{"Draft mode, no operations, hashes and path valid?"}
  B -->|No| X["Blocked: name missing or invalid fields"]
  B -->|Yes| C["Read template and sources only"]
  C --> D["Draft prose; gaps stay explicit"]
  D --> E["Write local output path"]
  E --> F["Record acceptance-criteria observations"]
  F --> G["Return hash, observations, unresolved"]
  G --> H["Caller accepts or revises; new execute package"]
  X --> Z["Return to immediate caller"]
```

## Effects and completion

OUT (result shape: [result.template.yaml](../publication-execute/templates/result.template.yaml)): `status` `completed|partial|blocked`; `draft {path, sha256, template_sha256, source_hashes, acceptance_observations}` (local only); requested and actual model/effort (unknown stays unknown); `unresolved`; `next_step`. `completed` means the local draft exists for caller review. Evidence: the recomputed SHA-256 of the written file equals the returned `draft.sha256`.

No external effects: no provider calls, uploads, pushes, PR/comment/metadata updates or source changes.

## Owner handoffs

| Situation | Who / which Skill |
| --- | --- |
| Accepted text must be published | Caller → Publisher → [publication-execute](../publication-execute/SKILL.md) with a new execute package; never by this Skill |
| Missing or contradictory source material | The calling Assistant |
| Package was execute-mode or carries operations | Blocked; caller re-sends on the [publication-execute card](../publication-execute/ticket.md) |
| Unresolved ownership | the deployment's `bindings.unresolved_owner` (Base Assistant callbacks) |

## Recovery

A replayed card with the same request ID and an existing output file whose hash matches the earlier result reuses that result; a differing file is reported, not overwritten silently. A failed write leaves `partial` with the reason. No retry at a higher model class or effort.

## Caller presets

Callers own and fill presets; this Skill keeps only a reference. Same-owner entry from publication-execute uses `publish-route-draft-v1`, only on explicit caller assignment.
