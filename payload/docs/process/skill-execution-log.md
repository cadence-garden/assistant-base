---
instance:
  id: skill-execution-log
  type: process
  parent: skills-architecture.md
---

# Skill execution log

> **Legacy notation:** this document predates the deployment contract. `plco-*` / `location/*` labels and lowercase status names shown here are historical notation — active bindings always come from the active deployment yaml (see [deployment-bindings](../../instructions/deployment-bindings.md)). Flow semantics remain valid.

> **Rule:** [instructions/skill-execution-log.md](../../instructions/skill-execution-log.md) (`alwaysApply`)\
> **Parent:** [skills-architecture.md](skills-architecture.md)

Structured **end-of-run log** appended to every agent chat reply after a skill or flow completes. Used for debugging, session memory, and future flow-contract tests.

## Goals

| Goal | How |
|------|-----|
| See which **skills** ran | `🔷 run` / `▶ run` nodes |
| See which **agents** were called | `👤 call` nodes |
| See what context agents received | `📎 context:` under every `call` |
| See step input vs effects | `📎 payload:` (in) + `📤 out:` (abstract mutations) |
| Scan quickly | Tier emojis + legend line |

---

## Skills vs agents

| | Skill | Agent |
|---|--------|--------|
| **What** | Orchestration recipe (`SKILL.md`) | Acting role (config + manifest + context) |
| **Log verb** | `run` | `call` |
| **Log line** | `▶ run discovery-po-backlog-item-classify` | `👤 call PO Assistant` |
| **Context line** | — | `📎 context:` **required** — what the parent skill passed in |

**L2 flow:** user/`global` → `run` flow → `call` orchestrator agent → agent `run`s L3 tasks → may `call` delegation modes.

**L3 task alone:** `call` acting agent → `run` one L3 skill.

---

## Anatomy

1. **Header** — entry skill id, scope, outcome  
2. **Call tree** — `run` / `call` hierarchy  
3. **Legend** — one line after the `text` fence  
4. **Footer** — artifacts, stopped, next  
5. **Agents load** — per-agent roll-up (see below)  

---

## Scope (header field)

| Scope | Meaning |
|-------|---------|
| `global` | User invoked L1 or L2 from chat |
| `{Agent}` | User invoked L3 directly; tree starts with `👤 call {Agent}` |

Delegation agents appear **inside the tree** as `👤 call Parent / Mode [delegation]`, not as header scope.

---

## Call tree notation

```
🌐 {scope-root}
└─ 🔷 run {flow-id} [L2]
   └─ 👤 call {Agent display}
      📎 context: {agent entry context}
      ├─ ▶ run {l3-id}
      │     📎 payload: {step input / summary}
      │     📤 out: {abstract effects}
      └─ 👤 call {Parent} / {Mode} [delegation]
         📎 context: {why delegation loaded + inherits}
         └─ ▶ run {l3-id}
               📎 payload: {short}
               📤 out: {short}
```

**Legend** (always print after the closing fence):

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

| Emoji | Meaning |
|-------|---------|
| 🌐 | Scope root |
| 🔷 | L2 flow (`run … [L2]`) |
| 👤 | Agent invoked (`call …`) |
| ▶ | L3 task (`run …`) |
| 📎 | `context:` (agent) or `payload:` (step in / read) |
| 📤 | `out:` — abstract effects (tracker, tags, artifacts) |

### Context, payload, out

| Line | Under | Role | Examples |
|------|--------|------|----------|
| `📎 context:` | `👤 call` | What the parent passed to the agent | `meeting=#{meeting_item} · manifest=po-assistant` |
| `📎 payload:` | `▶ run` | Input read or internal step summary | `ideas=5 → spike=3 · defer=1` |
| `📤 out:` | `▶ run` | **Abstract side effects** (omit if read-only) | `status ×2 changed · removed tag {approval_label}` |

**Out cheat sheet** (prefer verbs + counts, not full issue bodies):

| Pattern | Example |
|---------|---------|
| Status change | `status #{story_item}: in dev → open pr` |
| Multiple status | `changed issue status ×2` |
| Tags | `removed tag {approval_label} ×3` · `added tag {produced_label}` |
| Create | `created #{spike_1} #{spike_2} · {spike_type}` |
| Comment | `comment on #{meeting_item}` |
| Doc | `doc published · [Discovery] Meeting: Topics` |
| None | omit line or `📤 out: —` |

### Outcomes (header)

✅ completed · ⏹ stopped · ❌ failed

---

## Agents load (footer roll-up)

After **Artifacts / Stopped / Next**, add **`### Agents load`** — one block per agent that received a `👤 call` in the tree.

```markdown
### Agents load

**PO Assistant**
- called 1×
- ran 2 skills
- issues: 2 status updated
- docs: 1 drafted

**PO Assistant / Spike Producer** [delegation]
- called 1×
- ran 3 skills
- issues: 2 created
- docs: —

**Totals:** 2 agents · 5 skill runs · 2 issues created · 2 status updated · 1 doc
```

### Tally rules

| Stat | Count from tree |
|------|-----------------|
| **called** | Each `👤 call {Agent…}` for that display name |
| **ran skills** | Each `▶ run` under that agent's block (`×N` → N runs) |
| **issues** | Sum `📤 out:` — `created #…`, `status …`, `removed tag …`, `comment on #…` |
| **docs** | Sum `📤 out:` — `doc drafted`, `doc published`, release notes, etc. |

Use **abstract counts**, not full issue lists. Delegation modes get their **own** block (do not merge into parent). Omit unused lines or use `—`.

Skip **Agents load** only for trivial L3-only runs with a single skill and no mutations (optional one-liner totals OK).

---

## Examples

### L2 — discovery (global) — canonical shape

## Execution log

**Entry:** `utils-execution-log-demo` (`/test-execution-log`) · **Scope:** global · **Outcome:** ✅ completed

```text
🌐 global
└─ 🔷 run utils-execution-log-demo [L2]
   └─ 👤 call PO Assistant
      📎 context: @po-assistant · demo scenario=discovery · manifest loaded
      ├─ ▶ run discovery-po-meeting-assessment-create
      │     📎 payload: meeting=#DEMO-1 · docs=2 pages (simulated)
      │     📤 out: doc drafted · comment on #DEMO-1 (simulated)
      ├─ ▶ run discovery-po-backlog-item-classify
      │     📎 payload: ideas=3 → spike=2 · defer=1
      │     📤 out: changed issue status ×2 · removed tag {approval_label} (simulated)
      └─ 👤 call PO Assistant / Spike Producer [delegation]
         📎 context: inherits po-assistant · spike candidates=2 · spike config
         ├─ ▶ run discovery-spike-backlog-body-shape ×2
         │     📤 out: —
         └─ ▶ run discovery-spike-backlog-spike-create
               └─ ▶ run po-backlog-issue-create [delegated]
                     📎 payload: {spike_type} · {spike_scope} (simulated)
                     📤 out: created #DEMO-2 #DEMO-3 (simulated)
```

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

**Artifacts:** demo assessment doc · 2 spikes (not created)  
**Stopped:** —  
**Next:** `/discovery-meeting-notes-process` on real meeting input

### Agents load

**PO Assistant**
- called 1×
- ran 2 skills
- issues: 2 status updated (simulated)
- docs: 1 drafted (simulated)

**PO Assistant / Spike Producer** [delegation]
- called 1×
- ran 3 skills
- issues: 2 created (simulated)
- docs: —

**Totals:** 2 agents · 5 skill runs · 2 created · 2 status updated · 1 doc (simulated)

### L2 — discovery meeting notes (production flow)

## Execution log

**Entry:** `discovery-meeting-notes-process` (`/notes-to-spike`) · **Scope:** global · **Outcome:** ✅ completed

```text
🌐 global
└─ 🔷 run discovery-meeting-notes-process [L2]
   └─ 👤 call PO Assistant
      📎 context: meeting=#{meeting_item} · {meeting_inputs_scope} · po-assistant manifest
      ├─ ▶ run discovery-po-meeting-assessment-create
      │     📎 payload: docs=2 pages · comments=4
      │     📤 out: assessment doc published · comment on #{meeting_item}
      ├─ ▶ run discovery-po-backlog-item-classify
      │     📎 payload: ideas=5 → spike=3 · defer=1 · reject=1
      │     📤 out: changed issue status ×2 · removed tag {approval_label}
      └─ 👤 call PO Assistant / Spike Producer [delegation]
         📎 context: inherits po-assistant · classify output · spike-producer config
         ├─ ▶ run discovery-spike-backlog-body-shape ×3
         │     📤 out: —
         └─ ▶ run discovery-spike-backlog-spike-create
               └─ ▶ run po-backlog-issue-create [delegated]
                     📎 payload: {spike_type} · {spike_scope}
                     📤 out: created #{spike_1} #{spike_2} #{spike_3}
```

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

**Artifacts:** assessment doc · 3 spikes  
**Stopped:** —  
**Next:** MG3 — manually approve spikes

### Agents load

**PO Assistant**
- called 1×
- ran 2 skills
- issues: 2 status updated · removed tag {approval_label}
- docs: 1 published

**PO Assistant / Spike Producer** [delegation]
- called 1×
- ran 4 skills
- issues: 3 created
- docs: —

**Totals:** 2 agents · 6 skill runs · 3 created · 2 status updated · 1 doc

### L2 — stopped early

## Execution log

**Entry:** `discovery-meeting-notes-process` · **Scope:** global · **Outcome:** ⏹ stopped

```text
🌐 global
└─ 🔷 run discovery-meeting-notes-process [L2]
   └─ 👤 call PO Assistant
      📎 context: filter=meeting notes · status=needs refinement
      └─ ▶ run discovery-po-meeting-assessment-create
            📎 payload: stopped: No new meeting notes
            📤 out: —
```

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

**Artifacts:** —  
**Stopped:** zero Meeting Inputs matched  
**Next:** add meeting notes task

### L2 — delivery ship

## Execution log

**Entry:** `delivery-dev-story-ship` · **Scope:** global · **Outcome:** ✅ completed

```text
🌐 global
└─ 🔷 run delivery-dev-story-ship [L2]
   └─ 👤 call Senior Dev
      📎 context: @senior-dev · story=#{story_item} · status=in dev
      📎 context: internal plan + complete QA-derived Test Plan
      ├─ ▶ run delivery-dev-story-implement
      │     📎 payload: files=4 · tests=pass
      │     📤 out: scoped working-tree changes; not committed
      ├─ ▶ run delivery-dev-pr-verify
      │     📤 out: precommit browser evidence and independent judgment
      └─ 👤 call Publisher
         📎 context: development-ship · immutable accepted package + trusted digest
         └─ ▶ run publication-execute
            ├─ ▶ run delivery-dev-pr-open
            │     📤 out: verified draft PR identity/body/revision
            └─ ▶ run delivery-dev-pr-verification-publish
                  📤 out: supplied images and complete Test Plan readback
      📤 out: Senior Dev verifies linkage and status; Publisher posts the separately accepted handoff
```

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

**Artifacts:** PR #{change}\
**Stopped:** —  
**Next:** merge → `ready for qa`

### L2 — PR review (delegation)

## Execution log

**Entry:** `delivery-dev-pr-review` · **Scope:** global · **Outcome:** ✅ completed

```text
🌐 global
└─ 🔷 run delivery-dev-pr-review [L2]
   └─ 👤 call Senior Dev
      📎 context: @senior-dev · pr=#{change} · reviewer session (not author)
      └─ 👤 call Senior Dev / Technical Reviewer [delegation]
         📎 context: inherits senior-dev · must_not_be_author ✓
         ├─ ▶ run delivery-reviewer-pr-review
         │     📤 out: review comment on PR #{change}
         └─ ▶ run delivery-reviewer-pr-approve
               📎 payload: verdict=approve
               📤 out: approve comment · no story status change
```

`🌐 scope · 🔷 skill · 👤 agent · ▶ run · 📎 context/payload · 📤 out`

**Artifacts:** PR review comment  
**Stopped:** —  
**Next:** human merge

---

## Checklist for skill authors

| Layer | Log |
|-------|-----|
| L2 | `run` flow → `call` orchestrator → `context` → agent `run`s L3 with `payload` + `out` |
| L3 only | `call` agent → `context` → `run` skill with `payload` + `out` |
| Delegation | nested `call Parent / Mode` with `context: inherits …` |
| L4 | fold into parent L3 `out` line |
| Read-only step | omit `out` or `📤 out: —` |
| End of log | **`### Agents load`** roll-up per agent + optional Totals |

---

## Related

- [skill-naming.md](skill-naming.md)  
- [agent-skill-catalog.md](../tasks/process-policy.md)  
- [declared process](../tasks/process-policy.md)  
- **Try it:** `/test-execution-log` — utils-execution-log-demo
